# 0007. Order saga orchestrated by the orders service

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Placing an order spans inventory, payments and orders, and needs compensation when a step fails. Pure choreography makes the overall flow hard to see and reason about once there are more than a couple of steps.

## Decision

The `orders` service owns the order saga as an **explicit state machine persisted in its own database**, driven by events.

```
OrderPlaced
  → StockReserved          | StockReservationFailed → OrderCancelled
  → PaymentInitiated       (payments creates a Stripe PaymentIntent; the customer confirms in the browser)
  → PaymentAuthorised      | PaymentFailed / reservation expired → StockReleased (+ PaymentCancelled) → OrderCancelled
  → OrderConfirmed
  → PaymentCaptured
```

- Each transition is a database transaction that updates saga state and writes the next command or event to the outbox.
- Payment is **authorised first and captured only after the order is confirmed** ([0013](0013-payments-with-stripe.md)). Cancelling releases the authorisation, so the customer is never charged and then refunded.
- Reservations in `inventory` expire, so a stuck saga releases stock on its own. That includes a customer abandoning checkout at the payment step.
- Timeouts are handled by the orchestrator (a scheduled sweep of sagas stuck too long in one state).

## Consequences

- The whole flow is visible in one place and easy to test as a pure state machine.
- No dependency on AWS-specific orchestration; it can run locally.
- We own state persistence, timeouts and retries ourselves.

## Alternatives considered

- **AWS Step Functions.** Excellent visibility, but ties the core flow to AWS, and we'd learn less.
- **Pure choreography.** Fine for simple reactions (e.g. notifications), but too implicit for a flow with compensation.
