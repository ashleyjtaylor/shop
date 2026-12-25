# 0015. Tooling, bootstrap and local development

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Every contributor (and CI) needs the same toolchain, a one-command path from clone to a running system, and a local environment that behaves like AWS closely enough that routing and auth bugs show up before deploy.

## Decision

### Toolchain

| Concern | Decision |
|---|---|
| Node | **24 LTS**, ESM only. Pinned in `.nvmrc` and `engines.node`, and enforced by `engineStrict: true` in `pnpm-workspace.yaml`. CI reads `.nvmrc` via `setup-node`. |
| pnpm | Pinned with `packageManager` in the root `package.json`. CI installs it with `pnpm/action-setup`. |
| CLIs (AWS, Stripe, gh) | Installed via Homebrew. Not pinned; `pnpm check:env` checks minimum versions. |
| TypeScript | Strict, `module: nodenext`. Presets come from `@shop/tsconfig` (`base`, `node`, `react`, `cdk`). |
| Lint and format | **Biome only**, from a root `biome.json` (nested configs for overrides). `pnpm lint` checks the whole repo and `pnpm format` fixes it. Strings use single quotes, and there are no semicolons. Markdown is excluded, because Biome's Markdown formatter can change its meaning. No ESLint or Prettier. |
| Type checks | `tsc --noEmit` per project in CI. Biome's `noFloatingPromises` is enabled. It's still in Biome's experimental "nursery" group, so Biome is pinned to an exact version. It doesn't catch everything typescript-eslint would, so `packages/messaging` must explicitly await every handler. |
| Tests | **Vitest**, with shared config from `@shop/vitest-config` |
| Dependency versions | **pnpm catalogs**: one version of CDK, Zod, Fastify, Drizzle, etc. for the whole workspace |
| Dependency updates | **Renovate**, with grouped updates and catalog-aware |
| Git hooks | **lefthook**: Biome on staged files, quick typecheck of affected projects, commit message check, branch name check on push |
| Commits | **Conventional Commits with the ticket number**, on every commit and PR title (below). PRs are squash-merged using the PR title. |
| Branch protection | `main`: PR required, status checks must pass, linear history |

### Code spacing

- Leave a blank line after a group of `const`s, after an `if` or loop, and before a `return`.
- Consecutive `const`s stay together, and a block doesn't start or end with a blank line.

Biome has no rule for this, so it's checked in review.

### Commit messages

Format: `<type>[(scope)][!]: SHOP-<issue>: <description>`, for example `feat: SHOP-1746: initial auth setup`.

- `SHOP-<issue>` is the GitHub issue number: `SHOP-1746` is issue `#1746`.
- **commitlint** checks every commit locally through a lefthook `commit-msg` hook, and CI checks the PR title with the same rules. The PR title becomes the commit on `main`.
- **Exceptions:** Renovate PRs need no ticket number but still follow Conventional Commits. So do the first commits, made before any issues exist.

### Building

- **Internal packages are source-only** ([0003](0003-monorepo-apps-vs-packages.md)): no build step, no project references.
- **Apps are bundled** into a single file with tsdown/esbuild for their Docker images ([0004](0004-compute-ecs-fargate.md)).
- **Turborepo** caches typecheck, test and bundle tasks per app. Linting runs once for the whole repo, because Biome is fast enough not to need caching.
  - The `transit` task in `turbo.json` runs nothing. Internal packages have no build step, so it is what makes a change in a package invalidate the cached results of every app that uses it.

### Scripts (`tools/scripts`, written in TypeScript)

| Command | Purpose |
|---|---|
| `pnpm check:env` | Read-only checks, safe to re-run (list below). Every failure prints the command that fixes it. |
| `pnpm bootstrap` | First run: install, create each app's `.env` from `.env.example`, start Docker Compose, run migrations, seed data |
| `pnpm dev` | Docker Compose + `local-bus` + all apps in watch mode (filterable), plus `stripe listen` |
| `pnpm aws:bootstrap` | One-time per account: `cdk bootstrap` in `eu-west-1` (`us-east-1` later, for the custom-domain certificate), and deploy the `shop-account` stack (GitHub OIDC provider and deploy roles, budget alarm, alerts topic) |
| `pnpm env:sleep` / `env:wake` / `env:down` | Environment lifecycle ([0012](0012-single-aws-account-and-cost.md)) |
| `pnpm gen app` / `gen package` | `turbo gen` templates (`tools/generators`) for a service, worker or package, wired with `service-kit`, `env`, Dockerfile, CDK stacks and tests |

**`pnpm check:env` checks:**
- Node and pnpm match their pins.
- Docker is running, with Compose v2.
- AWS CLI v2 is installed, the SSO session is valid (`sts get-caller-identity`) and the region is `eu-west-1`.
- `CDKToolkit` stack exists, i.e. CDK has been bootstrapped.
- Stripe CLI is installed and logged in; `gh` is authenticated.
- Every app's `.env` passes its `@shop/env` Zod schema.
- Required local ports are free.

### Local environment (Docker Compose)

| AWS / external | Local stand-in |
|---|---|
| RDS Postgres | `postgres:17`, with an init script that creates one database and role per service, mirroring [0008](0008-data-ownership-and-storage.md) |
| DynamoDB | `dynamodb-local` |
| SQS | **ElasticMQ** |
| EventBridge | **`tools/local-bus`** (below) |
| Cognito | **mock-oauth2-server**: a real OIDC authorization-code flow and JWKS |
| Stripe | Real test mode, with `stripe listen` forwarding webhooks |

- `docker compose up --detach --wait` starts the containers. `docker compose down --volumes` stops them and deletes all local data.
- Postgres and DynamoDB data survives a restart. ElasticMQ queues don't.
- Ports are only reachable from your own machine: Postgres 5432, DynamoDB 8000, ElasticMQ 9324, `local-bus` 4010.

### `tools/local-bus`

A small dev-only process that **pretends to be EventBridge**.

- It implements EventBridge's `PutEvents` HTTP API. Apps use the real AWS SDK client, with only the `endpoint` changed, so app code is identical locally and in AWS.
- It loads every app's `src/subscriptions.ts` and forwards each event to the ElasticMQ queues subscribed to it, in the same envelope EventBridge uses.
- It creates every app's queues and DLQs in ElasticMQ when it starts. If ElasticMQ restarts, restart `local-bus` too.
- It listens on `http://127.0.0.1:4010`, and its bus is called `shop-local`. It rejects events sent to any other bus, or with no bus name, because AWS would send those to a bus none of our rules listen to.
- If it can't deliver an event, `PutEvents` reports that entry as failed, so the publisher can retry. In AWS, EventBridge accepts the event and retries by itself.
- Commands bypass it and go straight to ElasticMQ, just as they go straight to SQS in AWS.
- **Limitations:**
  - Rules match on `source` + `detail-type` only. That's also the only matching we allow in AWS.
  - No local archive or replay.
  - No EventBridge-level delivery retries. SQS redelivery and DLQs still behave normally.

### One definition of subscriptions

Each app declares its subscriptions in `src/subscriptions.ts`: the event types it consumes, and the commands it accepts.

```ts
import { defineSubscriptions } from '@shop/messaging/subscriptions'

export default defineSubscriptions({
  app: 'payments',
  events: {
    inventory: ['StockReserved'],
    orders: ['OrderConfirmed', 'OrderCancelled'],
  },
})
```

- An app that accepts commands lists them too: `commands: ['ReserveStock']`.
- Events are grouped by the app that publishes them. `orders` becomes the EventBridge source `shop.orders`.
- The file only describes subscriptions, so it can be loaded without starting the app. It must not import handlers or anything else from the app.
- The type lives in `packages/messaging`, because every consumer, `local-bus` and `cdk-constructs` use it ([0003](0003-monorepo-apps-vs-packages.md)). It has its own import path, so loading it doesn't load the rest of the package.

- The CDK `EventConsumer` construct reads that file to create queues and EventBridge rules.
- `local-bus` reads it to route events.

Local and AWS routing therefore can't drift apart.

## Consequences

- Clone → `pnpm check:env` → `pnpm bootstrap` → `pnpm dev` is the whole onboarding.
- The local environment runs the same code paths as AWS for messaging and auth.
- We own and maintain `local-bus`: about 400 lines, plus tests.
- Biome alone gives slightly weaker async-safety checks than typescript-eslint. This is mitigated by strict `tsc`, the consumer runtime design, and tests.

## Alternatives considered

- **mise / Volta / asdf** for pinning tools. An extra tool to install, low adoption; `.nvmrc` + `engines` + `packageManager` is enough.
- **ESLint + Prettier.** Mature, with type-aware rules, but slower and needs more config.
- **Root `tsconfig.base.json`.** Simpler, but no per-kind presets, relative `extends` paths, and every change invalidates every app's cache.
- **LocalStack** for EventBridge/SQS/Cognito. Broadest emulation, but licensing has been changing, and it hides less of how the pieces fit.
- **A "local transport" in `messaging` that bypasses the bus.** Less code, but local and AWS code paths differ.
- **Compiled internal packages with project references.** Clearer boundaries, but an extra build step and slower feedback.
