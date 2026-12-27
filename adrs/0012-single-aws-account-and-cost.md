# 0012. Single AWS account, region and cost guardrails

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Separate AWS accounts per environment (via AWS Organizations) are best practice, but add setup and baseline cost before there's anything to protect. The project has a budget of **£40–50/month**, which is less than the cost of running everything 24/7.

## Decision

### Account and region

- We start with a **single AWS account hosting a `dev` environment**, in **`eu-west-1` (Ireland)**.
- The same account holds a small `local` environment for apps running on a developer's machine ([0011](0011-infrastructure-as-code-cdk-per-app.md)). It has only pay-per-use resources, so it should cost less than $1 a month and never needs to sleep.
- Every resource name, SSM path and stack name includes `{env}`, so adding environments needs no refactoring. The one exception is the account-wide `shop-account` stack ([0011](0011-infrastructure-as-code-cdk-per-app.md)).
- Access is through **IAM Identity Center (SSO)** profiles. There are no long-lived access keys.
- Code is hosted on **GitHub** in the **`shop`** repository; CI deploys through GitHub OIDC ([0011](0011-infrastructure-as-code-cdk-per-app.md)).

### Cost guardrails

Rough monthly cost in `eu-west-1` (USD, list prices, all apps deployed):

| Item | 24/7 | Sleeping outside ~50 working hours a week |
|---|---|---|
| Internal ALB | ~$18 | ~$18 (kept running) |
| RDS `db.t4g.micro` + storage | ~$15 | ~$6 (stopped while sleeping) |
| Fargate, 7 tasks, ARM, Spot | ~$15 | ~$5 |
| Public IPv4, 7 tasks | ~$25 | ~$8 |
| CloudWatch logs and metrics, Secrets Manager, misc. | ~$10 | ~$8 |
| CloudFront, S3, DynamoDB, SQS, EventBridge, Cognito | ~$1 | ~$1 |
| **Total** | **~$84 (~£67)** | **~$46 (~£37)** |

- **`env:sleep` is the normal nightly state:**
  - Fargate services scaled to 0. This removes both task cost and public IPv4 cost.
  - RDS stopped.
  - `env:wake` reverses it.
  - An EventBridge Scheduler rule runs the sleep every night as a safety net in case we forget.
  - RDS restarts itself after 7 days of being stopped. The nightly schedule re-stops it.
- **`env:down`** (destroy the compute stacks) is for occasional resets, not daily use.
- **AWS Budget of $60/month** (~£48), with alerts at 50% and 80% of actual spend and at 100% of forecast, sent to the alerts topic.
- **Cost allocation tags** on every resource: `project`, `env`, `app`. Cost Explorer can then show spend per app.
- Early on, the walking skeleton runs only 2–3 apps, which keeps cost well below the totals above.

## Consequences

- We stay within budget as long as sleeping is the default. Running everything 24/7 would break the budget, and the alarms will tell us.
- Waking the environment takes a few minutes (RDS start is the slowest part).
- No account-level isolation between environments yet. When `prod` is added, we move to AWS Organizations with an account per environment, recorded in a superseding ADR.

## Alternatives considered

- **Multi-account from day one.** Correct long-term, premature now.
- **Destroying the compute stacks every night.** Slightly cheaper (no ALB while down), but slow to recreate, and churns the CloudFront VPC origin.
- **Aurora Serverless v2 scaling to zero** instead of stopping RDS. Less scripting, but a higher cost while running.
