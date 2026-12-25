# 0003. Monorepo layout: apps vs packages

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Many services need consistent tooling, shared contracts and common runtime plumbing. They must stay independently deployable and must not couple through shared domain code.

## Decision

We will use a **pnpm workspaces + Turborepo** monorepo.

- **If it deploys, it's an app** (`apps/`).
- **If two or more apps use it and it doesn't deploy, it's a package** (`packages/`).
- **If it only supports local development and nothing imports it, it's a tool** (`tools/`).
- Workspace packages are scoped **`@shop/*`**.

```
apps/      web  api  orders  inventory  payments  catalog  notifications
packages/  contracts  messaging  auth  service-kit  env  observability  db  testing
           api-client  cdk-constructs  tsconfig  vitest-config
tools/     scripts  local-bus  generators (see 0015)
infra/     global CDK app (see 0011)
docker/    setup files for the local containers
adrs/
biome.json
compose.yaml
```

### Packages

| Package | Responsibility |
|---|---|
| `contracts` | Zod schemas for every event and command (versioned); exports TS types and JSON Schema. The only thing services share about each other. HTTP APIs are shared via OpenAPI instead ([0014](0014-synchronous-api-style.md)). |
| `messaging` | Subscriptions format ([0015](0015-tooling-and-bootstrap.md)), queue names, event envelope, EventBridge publisher, SQS consumer runtime (long-poll, batching, visibility extension, DLQ, graceful shutdown), idempotency guard, Postgres outbox and relay |
| `auth` | JWT verification (`jose` + Cognito JWKS), typed `Principal`, Fastify plugin, scope/role guards |
| `service-kit` | Opinionated Fastify bootstrap: health/readiness, error mapping, graceful shutdown, request context; wires in `env`, `observability` and `auth` |
| `env` | Zod-validated environment loading (fail fast) and SSM/Secrets Manager resolution |
| `observability` | Pino logger, OpenTelemetry setup, correlation/causation ID propagation across HTTP and events |
| `db` | Drizzle client factory, migration runner, pooling, transaction helper. No schemas: each service defines its own. |
| `testing` | Testcontainers fixtures, event fakes/assertions, factories |
| `api-client` | Typed client for `api`, generated from its OpenAPI; used by `web` |
| `cdk-constructs` | `FargateService`, `EventConsumer`, `ServiceDatabase`, `HttpRoute`, `ServiceConnectEndpoint`, `MigrationTask` |
| `tsconfig` | Presets: `base`, `node`, `react`, `cdk`. Apps extend `@shop/tsconfig/<preset>.json`. |
| `vitest-config` | Shared Vitest config |

Lint and format config is **not** a package: it's a root `biome.json`, with nested configs only where an app needs an override ([0015](0015-tooling-and-bootstrap.md)).

**Internal packages are source-only.** They export TypeScript directly and are never built on their own; each app compiles them in as part of its bundle.

### Dependency rules (enforced by tooling, e.g. dependency-cruiser)

- Apps may depend on packages.
- Packages never depend on apps.
- Apps never import each other.
- Domain models never live in packages.
- Internal packages are referenced with `workspace:*` and are not versioned or published.

## Consequences

- One place to change tooling; Turborepo builds and tests only what's affected.
- Consistency comes from `service-kit` and `cdk-constructs` instead of copy-paste.
- Risk: packages becoming a dumping ground. Mitigated by the dependency rules and by refusing a generic `common`/`shared` package.

## Alternatives considered

- **Polyrepo.** Stronger isolation, but heavy overhead for one person and painful contract changes.
- **Nx.** More built in, more opinionated; Turborepo is enough here.
