# 0016. Testing strategy

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

In an event-driven system, most defects sit at boundaries: SQL, serialisation, message handling, duplicate or out-of-order delivery, retries, and contracts between services. Tests need to target those risks while staying fast enough to run on every PR.

## Decision

### Layers

| Layer | Scope | How |
|---|---|---|
| **Unit** | Domain logic **and** the application layer: command/event handlers, use cases, saga orchestrator | Vitest. I/O goes through **our own ports**, swapped for **in-memory fakes** (`InMemoryOrderRepository`, `FakeClock`, `RecordingPublisher`, `InMemoryPaymentProvider`). |
| **Service** | One app through its real edges: HTTP in, queue in, database, outbox, events and commands out. Also tests every adapter. | Real Postgres / DynamoDB Local / ElasticMQ via **Testcontainers**. HTTP via Fastify `app.inject()`. Other services are faked from their OpenAPI (MSW). Stripe uses the in-memory provider. |
| **Contract** | Producers and consumers can't silently break each other | Schema-based checks (below) |
| **Infra** | Constructs and stacks produce what we expect | CDK `assertions` on `cdk-constructs`; **cdk-nag** on every stack. No snapshot tests. |
| **Frontend** | `web` components and flows | Vitest + Testing Library. MSW handlers typed from `api-client`. |
| **E2E** | Business journeys across the deployed system | API-level journey tests, plus 1–2 Playwright smoke tests |

### Fakes vs mocks

- **Never mock third-party clients** (`pg`/Drizzle, AWS SDK, Stripe SDK). A mock only proves we called the library the way we *believe* it works.
- **Adapters** wrapping those clients are kept thin and tested against real infrastructure in service tests.
- **Every port has a shared contract suite** (e.g. `orderRepositoryContract(makeRepo)`) that runs against both the in-memory fake and the real adapter, so fakes can't drift from real behaviour.
- `vi.mock` is a last resort and never used for our own modules.

### Event-driven helpers (`@shop/testing`)

| Helper | Purpose |
|---|---|
| `deliverTwice(message)` | Every consumer test asserts that a duplicate has no additional effect |
| `deliverShuffled(messages)` | Handlers tolerate out-of-order arrival |
| `expectPublished(type, matcher)` / `expectCommandSent(queue, matcher)` | Read the outbox or queue, validated against `contracts` |
| `eventually(assertion, { timeout })` | Async assertions; `sleep()` is not allowed in tests |
| `failNext(dependency)` | Simulates a crash between commit and ack, to prove that outbox and redelivery recover |

### Contracts (no Pact)

- **Events and commands:**
  - Producers validate everything they publish against `contracts`.
  - Consumers use fixtures generated from the same schemas.
  - CI diffs each JSON Schema against `main` and **fails on a breaking change without a version bump**.
- **HTTP:**
  - Fastify validates responses against each route's schema.
  - CI runs **oasdiff** on each app's committed `openapi.json` and fails on breaking changes to a published version.

### E2E journeys

They run after each deploy to dev, and locally against `pnpm dev` (the same suite, configured by base URL):

1. Happy path: placed → reserved → authorised → confirmed → captured
2. Card declined (Stripe test card) → stock released → cancelled
3. Out of stock → cancelled, no payment created
4. Abandoned checkout → reservation expires → cancelled

API-level tests confirm payments server-side with Stripe test payment methods. A single Playwright test covers the real Payment Element flow.

### Conventions

- **Unit tests sit next to the code** (`src/saga.test.ts`). **Service tests go in the project's `tests/` folder**, because they cover the whole app rather than one file.
- **Unit test names start with "should"**: `it('should reject an expired reservation')`.
- **Isolation by unique IDs, not cleanup.** One container set per Vitest run; every test creates its own data with fresh IDs, which keeps tests safe to run in parallel.
- **Test data factories live in each app.** `@shop/testing` holds only generic helpers.
- **Coverage is reported, not enforced.**
- **Flaky tests** are quarantined (skipped with a linked issue) within a day, never retried until they pass.
- **Later:** load tests (k6) and mutation testing (Stryker on domain code).

## Consequences

- Most behaviour is covered by fast unit tests. Service tests focus on real edges and wiring.
- Delivering duplicates and out-of-order messages is the default in every consumer test, not an afterthought.
- Contract safety comes from CI diffs instead of a broker. This relies on all producers and consumers living in this monorepo.
- Testcontainers requires Docker in CI and locally (already required by [0015](0015-tooling-and-bootstrap.md)).

## Alternatives considered

- **Mock-heavy unit tests of adapters.** Fast, but they test our assumptions about libraries rather than real behaviour.
- **Pact (consumer-driven contracts).** More precise, but needs a broker and more ceremony. Revisit if a consumer outside this repo appears.
- **Full UI-driven E2E.** Highest fidelity, but slow and brittle. A single smoke test is enough.
- **Coverage thresholds.** Encourage tests written to hit the number rather than catch bugs.
