# 0019. Audit trail

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

We need a durable, queryable record of who did what and when, across every service. Operational logs are short-lived (14 days) and meant for debugging ([0018](0018-observability.md)). The EventBridge archive keeps everything but can only replay it, not query it. Every state change already produces an event through the outbox ([0006](0006-asynchronous-events.md)), and each event carries an actor, a timestamp and correlation IDs.

## Decision

**The audit trail is the event stream itself, captured to S3 and queried with Athena.**

### Capture

- One EventBridge rule on the bus matches **every `shop.*` event** and targets **Kinesis Data Firehose**.
- Firehose batches events into an S3 bucket as **gzipped JSON** (the full envelope), under date-partitioned keys: `events/year=YYYY/month=MM/day=DD/`.
- **No application code involved.** Services already publish via the outbox, so the trail records exactly what was committed.
- **Infra lives in the shared `data` stack** (`infra/`), alongside the bus: rule, Firehose stream, bucket, Glue table, Athena workgroup.

### Query

- A **Glue table** over the bucket, using **partition projection** (no crawlers).
- An **Athena workgroup** with a per-query scan limit (cost guard) and its own query results bucket.
- **Typical queries:**
  - everything a given actor did in a time range;
  - the full history of an order, by `correlationId`;
  - all admin actions on the catalog.
- Saved queries are committed to the repo: `docs/audit-queries/*.sql`.

### Actor

Every event's `actor` is one of:

- `{ "type": "user", "id": "<cognito sub>", "roles": ["admin"] }`: a user action, with the roles at the time.
- `{ "type": "system", "id": "<service>" }`: automatic actions (reservation expiry, saga timeouts, Stripe webhooks).

The actor is carried through the saga: events caused by a user's order keep the original user as `actor`. The acting service is in `source`.

### Integrity and retention

- **Versioning** on, server-side encryption on.
- The bucket policy **denies `DeleteObject`** to everything except the lifecycle rule.
- Bucket and Firehose stream use `RemovalPolicy.RETAIN`.
- **Retention: 90 days in dev** via lifecycle. Longer for `prod`, possibly with S3 Object Lock.

### PII

- **Events carry IDs, not personal data.** They never include emails, names or addresses.
  - Consumers that need personal data (e.g. `notifications`, for emails) look it up from Cognito by user ID when they need it.
  - Erasing a user then only touches Cognito and the owning services, never the audit trail.

### What isn't in the trail

- **Commands.** They go straight to SQS. Their effects are recorded as events, which is what the audit needs.
- **Authentication events** (logins, failures, MFA). Recorded by Cognito user activity logs and CloudTrail.
- **Authorization denials.** Logged at `warn` with a metric ([0018](0018-observability.md)), not recorded as events.
- **UI timelines** (e.g. order history shown to the customer). Each is a projection owned by its service, built from the events it consumes, never read from the audit store.

## Consequences

- A complete, append-only audit trail that costs pennies a month, with no extra code.
- It's only as good as event design. Missing or vague events mean missing audit entries, which is one more reason to design events as proper business facts.
- Athena queries are ad hoc (SQL in the console). An admin UI over the trail can come later.
- Firehose buffers for up to a few minutes, so the trail is near-real-time, not instant.

## Alternatives considered

- **An `audit` service** consuming all events into its own database. Queryable through an API, but more code and cost for the same data.
- **The EventBridge archive alone.** Already exists, but can't be queried.
- **Audit tables inside each service.** Fragmented, inconsistent, and nothing gives a cross-service view.
- **Parquet conversion in Firehose.** Cheaper queries, but needs one fixed schema; event payloads vary, and volume is tiny.
