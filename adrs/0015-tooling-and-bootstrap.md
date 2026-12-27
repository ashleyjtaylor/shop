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
| `pnpm bootstrap` | First run: install, create each app's `.env` from `.env.example`, start Docker Compose, deploy the `shop-local-*` stacks, run migrations, seed data |
| `pnpm dev` | Docker Compose + all apps in watch mode. `pnpm dev --filter=@shop/orders` starts one app. |
| `pnpm deploy:local` | Create or update the AWS resources your local apps use (below) |
| `pnpm aws:bootstrap` | One-time per account: `cdk bootstrap` in `eu-west-1` (`us-east-1` later, for the custom-domain certificate), and deploy the `shop-account` stack (GitHub OIDC provider and deploy roles, budget alarm, alerts topic) |
| `pnpm env:sleep` / `env:wake` / `env:down` | Environment lifecycle ([0012](0012-single-aws-account-and-cost.md)) |
| `pnpm gen app` / `gen package` | `turbo gen` templates (`tools/generators`) for a service, worker or package, wired with `service-kit`, `env`, Dockerfile, CDK stacks and tests |

**How apps plug in to these commands:** `bootstrap` and `dev` run these scripts from each app's `package.json`, if it has them.

| Script | Purpose |
|---|---|
| `dev` | Run the app in watch mode. For `payments`, this also runs `stripe listen`. |
| `db:migrate` | Apply migrations to the local database |
| `db:seed` | Add test data, after `db:migrate`. Safe to run more than once. |

**`pnpm check:env` checks:**
- Node and pnpm match their pins.
- Docker is running, with Compose v2.
- AWS CLI v2 is installed, the SSO session is valid (`sts get-caller-identity`) and the region is `eu-west-1`.
- `CDKToolkit` stack exists, i.e. CDK has been bootstrapped.
- Stripe CLI is installed and logged in; `gh` is authenticated.
- Every app's `.env` passes its `@shop/env` Zod schema.
- The ports in `compose.yaml` are free, or already used by this repo's own containers.

`pnpm check:env --skip-aws` leaves out the AWS checks. The check itself changes nothing, but pnpm installs the workspace's packages before running any script if they're missing or out of date.

### Local environment

Apps run on your machine. They use Postgres in Docker, and **real AWS resources that belong only to your machine**, in an environment called `local`.

| Needed for | Locally |
|---|---|
| Postgres | `postgres:17` in Docker Compose, with an init script that creates one database and role per service, mirroring [0008](0008-data-ownership-and-storage.md) |
| EventBridge, SQS, DynamoDB | Real AWS, in the `shop-local-*` stacks ([0011](0011-infrastructure-as-code-cdk-per-app.md)) |
| Cognito | **mock-oauth2-server**: a real OIDC authorization-code flow and JWKS |
| Stripe | Real test mode, with `stripe listen` forwarding webhooks |

- `docker compose up --detach --wait` starts Postgres. `docker compose down --volumes` stops it and deletes its data.
- Postgres is only reachable from your own machine, on port 5432.
- `pnpm deploy:local` creates or updates the `shop-local-*` stacks. Run it again after changing a subscription or a table.
- `local` is separate from `dev`. SQS gives each message to only one receiver, so sharing queues would split events between your machine and the deployed apps.
- **Tests don't use it.** Service tests run DynamoDB Local and ElasticMQ in Testcontainers ([0016](0016-testing-strategy.md)), so tests and CI need no AWS access.
- **Limitation:** local apps use your own AWS permissions, not their task roles. A missing permission only shows up in `dev`.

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
- The type lives in `packages/messaging`, because every consumer and `cdk-constructs` use it ([0003](0003-monorepo-apps-vs-packages.md)). It has its own import path, so loading it doesn't load the rest of the package.

- The CDK `EventConsumer` construct reads that file to create queues and EventBridge rules, for `local` and `dev` alike.

## Consequences

- Clone → `pnpm check:env` → `pnpm bootstrap` → `pnpm dev` is the whole onboarding.
- Messaging and DynamoDB behave locally exactly as they do in `dev`, because they are the same services.
- Running the apps needs internet access and an AWS login, and a deploy after each subscription or table change.
- Biome alone gives slightly weaker async-safety checks than typescript-eslint. This is mitigated by strict `tsc`, the consumer runtime design, and tests.

## Alternatives considered

- **mise / Volta / asdf** for pinning tools. An extra tool to install, low adoption; `.nvmrc` + `engines` + `packageManager` is enough.
- **ESLint + Prettier.** Mature, with type-aware rules, but slower and needs more config.
- **Root `tsconfig.base.json`.** Simpler, but no per-kind presets, relative `extends` paths, and every change invalidates every app's cache.
- **Sharing the `dev` resources.** Nothing extra to deploy, but local and deployed apps would take each other's messages, a local migration could break `dev`, and `dev` is asleep most of the time.
- **Our own EventBridge stand-in, with ElasticMQ and DynamoDB Local.** Works offline without an AWS account, but it's about 400 lines to maintain, and it can behave differently from AWS.
- **LocalStack** for EventBridge/SQS/Cognito. Broadest emulation, but licensing has been changing, and it hides less of how the pieces fit.
- **A "local transport" in `messaging` that bypasses the bus.** Less code, but local and AWS code paths differ.
- **Compiled internal packages with project references.** Clearer boundaries, but an extra build step and slower feedback.
