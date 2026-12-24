# 0002. Domain and service boundaries

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

We need a domain that naturally exercises the hard parts of microservices: multi-step workflows with compensation, contention, eventual consistency, read models and external integrations. It must stay small enough for one person to build.

## Decision

We will build a simple **e-commerce** system, split by bounded context:

| App | Responsibility |
|---|---|
| `orders` | Order lifecycle; orchestrates the order saga ([0007](0007-saga-orchestration-in-orders.md)) |
| `inventory` | Stock levels and time-limited reservations |
| `payments` | Payments via **Stripe** (test mode): PaymentIntents, authorise/capture/cancel, idempotent webhook handling ([0013](0013-payments-with-stripe.md)) |
| `catalog` | Products and prices (read-heavy); publishes price and product events |
| `notifications` | Pure event consumer; sends emails (SES) or logs them |
| `api` | The only public API; handles login and aggregates data for the frontend ([0009](0009-edge-and-public-api.md)) |
| `web` | Static SPA storefront |

**Identity is not a service.** Cognito owns users ([0010](0010-authentication.md)). There is no `users` or customer-profile service until something real needs one (e.g. addresses, preferences).

**Cart lives in the client.** `web` keeps the cart in local storage until checkout.
- At checkout, `orders` receives **product IDs and quantities only**. It never accepts prices from the client.
- Add a server-side cart later if carts need to follow the user across devices.

**Prices are snapshotted on the order.**
- `orders` keeps a local copy of prices, built from `catalog` events ([0006](0006-asynchronous-events.md)).
- When an order is placed, it copies the current price onto each order line.
- A later price change never alters an existing order.

**Admin.**
- Admins are a Cognito **`admin` group**.
- Admin routes live in `api` under `/api/admin/*`, and the admin UI is an area within `web`.
- Until those exist, products and stock are loaded by seed scripts.

**Non-goals** (scope guard):
- one currency only;
- no tax calculation;
- no shipping calculation;
- no returns/refunds UI;
- no search engine.

**Build order:**

1. Walking skeleton: `orders` + `inventory`, one event each way, deployed, traced.
2. `payments` (Stripe), which completes the saga.
3. `catalog`.
4. `notifications`.
5. `api` + `web` grow alongside from step 1.

## Consequences

- Each service owns its data and its events; services share only contracts.
- The service count is small enough to keep operational cost and cognitive load manageable.
- Some boundaries may move as we learn. That's expected, and gets a superseding ADR.

## Alternatives considered

- **Ticket booking.** Richer concurrency problems, but less breadth.
- **A `users` service.** Would duplicate Cognito and own little real behaviour.
