# 0014. Synchronous API style: REST + Zod + OpenAPI

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

`api` calls backend services synchronously over Service Connect, and `web` calls `api`. Both boundaries need type safety, runtime validation and a contract that tools can read, without hand-writing clients.

## Decision

- **REST + JSON over HTTP** for every synchronous API: the internal ones between `api` and backend services, and the public one between `web` and `api`.
- **Fastify with a Zod type provider.** Each route declares Zod schemas for params, query, body and responses, which Fastify validates at runtime.
- **OpenAPI is generated from the routes** and committed, per app (`apps/<app>/openapi.json`). CI fails if the committed spec is out of date.
- **Generated clients:**
  - `packages/api-client` is generated from `api`'s OpenAPI and used by `web`.
  - `api` uses clients generated from each backend service's OpenAPI.
  - Generated clients include retries with backoff (idempotent methods only), timeouts, and correlation ID propagation.
- **Conventions:**
  - Errors use **RFC 9457 problem details** (`application/problem+json`).
  - Lists use cursor pagination.
  - Every mutating request takes an `Idempotency-Key` header.
  - Breaking changes get a new version path (`/v2/...`).
- **`contracts` holds event and command schemas.** HTTP schemas are owned by each app and published through its OpenAPI.

## Consequences

- Each app owns its HTTP API shape. Consumers depend on the published spec, not on the app's code.
- The OpenAPI files double as documentation and as a basis for contract tests.
- There is a codegen step in the build. It's fast and cached by Turborepo.

## Alternatives considered

- **ts-rest / oRPC.** End-to-end types with no codegen, but they couple consumers to TypeScript and to a shared contract package for HTTP.
- **gRPC.** Strong contracts and fast, but heavy tooling for this scale, and unnatural for a browser client.
- **tRPC.** Excellent for a single monolithic backend, a poor fit across independently deployed services.
