# 0011. Infrastructure as code: one CDK app per app, plus a global app

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Services must deploy independently. Shared infrastructure must exist once per environment. Expensive, stateless resources should be easy to tear down without losing data.

## Decision

We will use **AWS CDK in TypeScript**.

### Global infra (`infra/`, its own CDK app)

**`shop-account` (one per AWS account, long-lived):**
- GitHub OIDC provider and deploy roles
- Budget alarm and alerts topic

**`shop-{env}-network` (long-lived):**
- VPC ([0005](0005-networking-without-nat.md))
- DNS zone and certificate

**`shop-{env}-data` (stateful, long-lived):**
- RDS Postgres instance
- EventBridge bus + archive
- Cognito user pool and clients
- Audit trail ([0019](0019-audit-trail.md))

**`shop-{env}-compute` (stateless, can be torn down):**
- ECS cluster
- Service Connect namespace
- Internal ALB

### App-scoped infra (`apps/<app>/infra/`, a standalone CDK app per app)

**`shop-{env}-<app>-data` (stateful):**
- ECR repository
- The app's data store (database + role on the shared instance, or DynamoDB table)
- SQS queues + DLQs, and EventBridge rules for the event types it consumes

**`shop-{env}-<app>-compute` (stateless):**
- Task definition and Fargate service, log group
- Least-privilege task role
- Service Connect endpoint, and an ALB listener rule only where public (`api`, and `payments` for `/webhooks/stripe`)
- Autoscaling: CPU for HTTP apps, queue depth for consumers
- Migration task
- Alarms: DLQ depth > 0, 5xx rate, unhealthy targets

**Exceptions:**
- `web`: S3 bucket + CloudFront distribution only, in `shop-{env}-web-data` because they are never torn down. It has no compute stack.
- `payments`: its data stack also holds the Stripe secret key and webhook signing secret in Secrets Manager. Their values are set by hand, never in code.

### The `local` environment

Apps running on a developer's machine use a small set of real AWS resources ([0015](0015-tooling-and-bootstrap.md)). They come from the same CDK code as `dev`, with `{env}` set to `local`, but only these are created:

| Stack | Resources |
|---|---|
| `shop-local-data` | EventBridge bus, and its `/shop/local/bus/arn` parameter |
| `shop-local-<app>-data` | The app's queues, DLQs and EventBridge rules, and its DynamoDB table if it has one |

- Postgres runs in Docker, so there is no VPC or RDS. There are no compute stacks, image repositories, bus archive, audit trail or alarms.
- `pnpm deploy:local` deploys them with the developer's own AWS login. The pipeline never does.
- They hold only test data, so they use `RemovalPolicy.DESTROY` and are safe to delete.

### Rules

- **Stack names are `shop-{env}-<name>`** ([0012](0012-single-aws-account-and-cost.md)). The ADRs shorten them to `network`, `data`, `compute`, `<app>-data` and `<app>-compute` in prose. `shop-account` is the only stack without `{env}`, because AWS allows one GitHub OIDC provider per account.
- **Only `compute` and `shop-local-*` stacks are safe to destroy.** Every other stack is long-lived.
- **Shared values go through SSM parameters** published by `infra` (e.g. `/shop/{env}/bus/arn`). We do **not** use CloudFormation exports: `Fn::ImportValue` locks the exporting stack and causes deploy deadlocks.
- **Apps never reference each other's stacks.** The only cross-app lookup is `web` reading the ALB parameter, which `infra` publishes.
- **Shared building blocks** live in `packages/cdk-constructs`, so each app's infra stays small and consistent.
- **Deploy order:** `shop-account` (once per account, via `pnpm aws:bootstrap`) → `network` → `data` → `compute` → each app's data stack → each app's compute stack (migration task first).
- **Sleep and teardown** ([0012](0012-single-aws-account-and-cost.md)):
  - `env:sleep` (nightly) scales services to zero and stops RDS.
  - `env:down` (rare) destroys the compute stacks; all other stacks survive.
  - **The `web` CloudFront distribution is never torn down.** Its domain is the public URL, Stripe's webhook endpoint and Cognito's callback URL.

## Consequences

- Each app's pipeline deploys only its own stacks, triggered only when the app or a package it depends on changes.
- Keeping stateless resources in their own compute stacks makes teardown cheap and safe.
- More CDK apps to bootstrap and keep on consistent CDK versions. A single pinned version across the workspace takes care of this.

## Alternatives considered

- **A single CDK app for everything.** Simpler wiring, but couples deploys.
- **Terraform.** Not TypeScript and cloud-agnostic, which we don't need.
- **SST.** Great developer experience, but more abstraction than we want to learn through.
