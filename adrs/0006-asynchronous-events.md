# 0006. Inter-service communication: asynchronous events first

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Synchronous call chains between services create temporal coupling and cascading failures. Services need to react to each other's state changes reliably, with at-least-once delivery.

## Decision

**Events are the default. Synchronous calls are used only when a caller truly needs an immediate answer.**

### Transport

- One custom **EventBridge** bus per environment, called `shop-{env}`, with an **archive** so events can be replayed.
- **Each consumer has its own SQS queue and DLQ**, subscribed to the bus by an EventBridge rule filtering the event types it needs. This gives buffering, retries, backpressure and isolation per consumer.
  - Events and commands have separate queues: `shop-{env}-<app>-events` and `shop-{env}-<app>-commands`. Each has a DLQ with `-dlq` on the end.
  - A message moves to the DLQ after being received 5 times.
  - The names and the limit are defined once, in `packages/messaging`, for both CDK and `local-bus`.
- **Sync HTTP** between services goes over ECS Service Connect and is kept to a minimum ([0014](0014-synchronous-api-style.md)). A frequent sync dependency is a signal that the boundary is wrong or that a local read model is needed.

### Events vs commands

- **Events** are facts about something that has already happened (`OrderPlaced`). They are published to the **bus**, the publisher doesn't know who consumes them, and there can be any number of consumers.
- **Commands** are requests for one specific service to do something (e.g. `ReserveStock`). They are sent **directly to the target service's command queue** (SQS) and have exactly one consumer.
  - Commands use the same envelope as events and go through the same outbox.
  - Each service publishes its command schemas in `contracts`.
  - Command names are imperative; event names are past tense.
- The saga orchestrator ([0007](0007-saga-orchestration-in-orders.md)) sends commands and reacts to events.

### Ordering

- **Standard (non-FIFO) SQS queues everywhere.**
- Handlers **must tolerate events arriving out of order**: check the entity's current state or version before applying a change, and ignore anything stale or out of sequence.
- FIFO queues are not used. Their throughput limits and per-group head-of-line blocking aren't worth it when handlers are already idempotent and order-tolerant.

### Reliability

- **Transactional outbox:** the state change and the event are committed together.
  - Postgres services use an outbox table plus an in-process relay.
  - `inventory` uses DynamoDB Streams.
- **Idempotent consumers:** every handler records processed event IDs and safely ignores duplicates.
- **Cross-service data:** consumers build local projections from events instead of querying other services.

### Event design

- Every event is wrapped in a standard envelope (CloudEvents-shaped):
  `id`, `type`, `source`, `time`, `version`, `correlationId`, `causationId`, `traceparent` ([0018](0018-observability.md)), `actor` ([0019](0019-audit-trail.md)), `data`.
- Events are **past-tense facts** (`OrderPlaced`, `StockReserved`).
- **Schema changes are additive only.** A breaking change means a new `version`, and producers publish both during migration.
- Schemas live in `packages/contracts` (Zod) and are validated on publish and on consume.
- Events carry the actor's ID, **never tokens**, and **no personal data**: IDs only, never emails, names or addresses ([0019](0019-audit-trail.md)).

## Consequences

- Services keep working when their peers are down. Failures land in DLQs, where they are visible and can be replayed.
- We accept eventual consistency and must design UIs and workflows for it.
- More moving parts (outbox, relay, idempotency store), which are centralised in `packages/messaging`.

## Alternatives considered

- **Sending commands through the bus as well.** One transport, but it blurs ownership and makes every command visible to every rule.
- **FIFO queues.** Guaranteed order per message group, at the cost of throughput and blocking.
- **SNS + SQS.** Equivalent fan-out, but EventBridge's content-based filtering and archive/replay are more useful here.
- **Kafka / MSK.** Powerful, but expensive and heavy for this scale.
- **Sync HTTP everywhere.** Simpler at first, but creates exactly the coupling this project is meant to avoid.
