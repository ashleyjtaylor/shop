# 0018. Observability

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Requests and workflows span several services and asynchronous hops. We need to follow an order across all of them, spot stuck or failing consumers early, and roll back bad deploys automatically. ECS deployment rollback can only use **CloudWatch** alarms ([0017](0017-ci-cd.md)). Everything must fit free tiers ([0012](0012-single-aws-account-and-cost.md)).

## Decision

### Instrumentation (`@shop/observability`)

- The **OpenTelemetry Node SDK** is loaded before anything else in every app.
- **Automatic instrumentation:** HTTP, Fastify, `pg`, AWS SDK (SQS, EventBridge, DynamoDB).
- **Manual spans:**
  - One span per message handled, with `messaging.*` attributes.
  - Saga transitions, with `order.id` as a span attribute.
- **Trace context crosses async boundaries inside our envelope** (W3C `traceparent`), independent of transport.
  - Consumer spans are **children** of the producer span, so a whole order saga is one trace.
  - `correlationId` covers anything that falls outside a trace.
- **Export:** OTLP over HTTP straight from the SDK, with no collector sidecar. The Grafana Cloud token is kept in Secrets Manager.
- **Sampling:** 100% in dev, configurable per environment.

### Where data goes

| Signal | Destination |
|---|---|
| Logs | **CloudWatch Logs**: Pino JSON to stdout via the ECS `awslogs` driver; 14-day retention in dev |
| Traces + app metrics | **Grafana Cloud** (free tier) via OTLP |
| Alarm metrics | **CloudWatch**: built-in ALB/SQS/ECS/RDS metrics, plus a few custom metrics via EMF |
| AWS metrics and logs in Grafana | Grafana's CloudWatch data source, so there's one place to look |
| Local | `grafana/otel-lgtm` container, with the same OTLP config pointed at `localhost` |

### Logging conventions

- **Every log line carries:**
  - `service`, `env`, `version` (git SHA)
  - `trace_id`, `span_id`, `correlationId`, `causationId`
  - `requestId`, or `messageId` + `eventType`
  - the actor's user ID
- **One line per request or message on completion**, with its outcome and duration. Don't scatter logs through the code.
- **IDs, not payloads.** Request and event bodies are never logged at `info`.
- **No PII.** Log user IDs, not emails. Pino redacts `authorization`, `cookie`, `set-cookie` and Stripe secrets.
- **Non-blocking:** Pino writes asynchronously (`sync: false`), and buffered logs are flushed during graceful shutdown ([0017](0017-ci-cd.md)).
- `info` by default; `debug` is switched on by environment variable.

### Metrics

- **HTTP (RED):** rate, errors and duration per route.
- **Consumers:** processed, failed, duplicates skipped, handler duration, and SQS **age of oldest message**.
- **Business:**
  - orders placed / confirmed / cancelled (by reason);
  - saga duration (placed → confirmed);
  - stuck sagas;
  - reservations expired.
- **Labels must have low cardinality.** Never use order, user or product IDs as labels. They go on spans and logs.

### Alarms (CloudWatch → SNS alerts topic → email)

| Alarm | Deployment rollback |
|---|---|
| DLQ depth > 0, every DLQ | ✅ (on increase during a deploy) |
| Oldest message age > 5 min, every queue | |
| ALB 5xx rate and p99 latency (`api`, `payments` webhook) | ✅ |
| Handler error rate (EMF) | ✅ |
| ECS unhealthy tasks / restart loop | |
| Stuck sagas > 0 ([0007](0007-saga-orchestration-in-orders.md)) | |
| RDS CPU, free storage, connections | |
| Budget ([0012](0012-single-aws-account-and-cost.md)) | |

Every alarm description links to a runbook: `docs/runbooks/<alarm>.md`.

### Ops tooling (`tools/scripts`)

| Command | What it does |
|---|---|
| `pnpm dlq:inspect <queue>` | Peeks at DLQ messages without removing them |
| `pnpm dlq:redrive <queue>` | Moves DLQ messages back to the source queue (SQS `StartMessageMoveTask`) |
| `pnpm events:replay --from --to [--type]` | Replays from the EventBridge archive. Safe because handlers are idempotent. |

### Dashboards

- One system dashboard in Grafana: saga funnel, RED per service, queue depths and ages, DLQs.
- Dashboard JSON is committed to the repo once it stabilises.
- SLOs are defined later, once there's real traffic to set targets from.

## Consequences

- One trace per order across every service and async hop.
- Alarms that drive rollback are AWS-native. Exploring problems happens in Grafana.
- Grafana Cloud is an external account and token. The free tier's 14-day retention is fine for dev.
- No collector means no tail sampling or central processing. Acceptable at this volume. Add an ADOT/OTel collector if that changes.

## Alternatives considered

- **All-AWS (X-Ray + CloudWatch).** No extra account, but a weaker trace UI, and OTLP export needs a collector sidecar or a request-signing exporter.
- **Honeycomb.** An excellent trace UI, but weaker for metrics.
- **Logs to Grafana Loki.** One fewer place for logs, but needs a Fluent Bit sidecar or an OTLP log exporter, and ECS/infra logs are in CloudWatch anyway.
- **A collector sidecar per task.** More flexible, but costs memory and money on small tasks.
