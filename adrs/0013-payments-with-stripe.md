# 0013. Payments with Stripe

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

The `payments` service needs a real external provider so we deal with the real problems: asynchronous confirmation, webhooks arriving late, duplicated or out of order, idempotency, and PCI scope. Building a fake provider would be extra work and less realistic.

## Decision

We will use **Stripe in test mode**.

### Flow

1. On `StockReserved`, `payments` creates a **PaymentIntent** with `capture_method: manual`.
   - It uses a Stripe **idempotency key** derived from the order ID.
   - It emits `PaymentInitiated`, carrying the `client_secret`.
2. `api` returns the `client_secret` to `web`. The customer confirms the payment with **Stripe.js / Payment Element** in the browser, which also handles 3DS.
   - **Card data never touches our servers**, which keeps us in the lowest PCI scope (SAQ A).
3. Stripe sends webhooks to `/webhooks/stripe` → `payments`. `payments` maps them to domain events:
   - `payment_intent.amount_capturable_updated` → `PaymentAuthorised`
   - `payment_intent.payment_failed` → `PaymentFailed`
4. `payments` reacts to the order's outcome:
   - On `OrderConfirmed`, it **captures** the payment → `PaymentCaptured`.
   - On `OrderCancelled`, it **cancels** the PaymentIntent → `PaymentCancelled`.

### Webhook handling

- Verify the `Stripe-Signature` header against the raw request body **before** parsing.
- Record the Stripe event ID and ignore duplicates (idempotency).
- **Don't trust ordering.** Re-fetch the PaymentIntent from Stripe, or compare its status against local state, before acting.
- Acknowledge quickly (2xx), then process. Store the event and the state change in one transaction, with the domain event going to the outbox.

### Boundaries

- **Stripe stays inside `payments`.** It sits behind a `PaymentProvider` port with a `StripeProvider` adapter. No other service, and no contract, mentions Stripe.
- Domain events use our own IDs and statuses. The Stripe PaymentIntent ID is stored only in `payments`.

### Dev and test

- **Local dev:** `stripe listen --forward-to localhost:<port>/webhooks/stripe`, plus `stripe trigger` to send events.
- **Failure scenarios:** Stripe test cards (declines, insufficient funds, 3DS required).
- **Unit and integration tests:** an in-memory `PaymentProvider` fake, so no network calls.
- **Contract tests against the Stripe adapter:** `stripe-mock`, or test mode in a gated CI job.

## Consequences

- Realistic payment behaviour and webhook semantics for free (test mode).
- One public endpoint into a backend service, protected by signature verification instead of a JWT ([0009](0009-edge-and-public-api.md)).
- Less control over failure injection than a hand-built simulator (e.g. arbitrary webhook delays). Acceptable; the in-memory fake covers the edge cases in tests.
- Authorisations expire (typically after 7 days for cards). That's not a concern here, because orders confirm or cancel within minutes.

## Alternatives considered

- **A custom fake provider (`fake-psp`).** Full control over failures, but more to build and less realistic.
- **Capturing immediately (`capture_method: automatic`).** Simpler, but cancellations then need refunds instead of releasing an authorisation.
