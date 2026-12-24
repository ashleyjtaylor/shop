# 0009. Edge, frontend and public API

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

The frontend needs a single, stable API rather than talking to each service directly. We want the frontend and API to be separate apps, no CORS, and no backend service exposed to the internet.

## Decision

- **`web`:** a static SPA (Vite + React, TanStack Router/Query), hosted on **S3 + CloudFront**.
- **`api`:** a Fastify app on Fargate (built on `service-kit`) and the **only public entry point**.
  - Handles login ([0010](0010-authentication.md)).
  - Combines data from backend services into what the frontend needs.
  - Calls backend services over **ECS Service Connect**.
- **CloudFront** serves both, on one domain:
  - `/*` → S3 bucket (`web`).
  - `/api/*` → **internal ALB** via a CloudFront VPC origin → `api`.
  - `/webhooks/stripe` → **internal ALB** → `payments` (the single exception, see below).
- **Backend services are internal only.** They are not attached to the ALB, and they **still verify the JWT** on every request (defence in depth).
- **The exception is the Stripe webhook.** It routes straight to `payments` via one ALB listener rule, so payment logic stays out of `api`. That endpoint authenticates requests by **verifying Stripe's signature** instead of a JWT ([0013](0013-payments-with-stripe.md)).
- **`web` calls `api` through `packages/api-client`**, which is generated from `api`'s OpenAPI ([0014](0014-synchronous-api-style.md)).
- WAF can be attached to CloudFront later.
- **Domain:** we start on the **default CloudFront domain** (`*.cloudfront.net`).
  - That domain is used as Cognito's callback URL and Stripe's webhook URL, so the distribution must stay stable ([0011](0011-infrastructure-as-code-cdk-per-app.md)).
  - When we add a custom domain later, its CloudFront certificate must be issued in `us-east-1`, even though everything else runs in `eu-west-1`.

## Consequences

- Site and API on one domain: no CORS, and `SameSite=Strict` cookies work.
- Nothing inside the VPC is reachable inbound from the internet.
- `api` can become a bottleneck or a dumping ground. It must stay a thin composition layer with no domain logic.

## Alternatives considered

- **Next.js serving both UI and API.** One less app, but blurs the frontend/API boundary.
- **Public ALB routing to each service.** Exposes internal services and pushes aggregation into the client.
- **API Gateway HTTP API + VPC Link.** Viable and cheap, but adds another moving part next to CloudFront.
