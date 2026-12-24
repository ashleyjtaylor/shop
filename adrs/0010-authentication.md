# 0010. Authentication: Cognito, JWTs in httpOnly cookies

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

We need user authentication for the storefront and authorization in each service. Tokens readable from browser JavaScript (especially long-lived refresh tokens) can be stolen through XSS. We'd prefer not to run a server-side session store.

## Decision

- **Identity provider: Amazon Cognito.** We do not build our own.
- **Login flow:** `api` runs OIDC authorization code + PKCE on the server, then sets two cookies:
  - `access`: `HttpOnly; Secure; SameSite=Strict; Path=/api`, short TTL (5–15 min).
  - `refresh`: same flags, but `Path=/api/auth/refresh`, so the browser only sends it to the refresh endpoint.
- **Per request:** `api` reads the JWT from the cookie, verifies it, and passes the **same access token** to backend services as a `Bearer` header.
- **Backend services** verify JWTs themselves using `packages/auth` (`jose` + Cognito JWKS).
- **Refresh:** on a 401, `api-client` calls `/api/auth/refresh` once, then retries the original request.
- **Logout:** clears both cookies and revokes the refresh token with Cognito.
- **Authorization:**
  - Coarse roles and scopes come from token claims.
  - Fine-grained rules ("can this user act on *this* order") live in the owning service.
- **Events** carry the actor's ID, never tokens.
- **CSRF:** `SameSite=Strict` + a single origin, plus an `Origin` header check in `api`.

## Consequences

- Browser JavaScript never sees tokens.
- Stateless: no session store.
- **No instant revocation.** A revoked user keeps access until the access token expires, at most the TTL. If immediate bans are ever needed, add a denylist check in `packages/auth`.
- Only the access token goes in a cookie (not the ID token), to stay well under the 4 KB cookie limit.

## Alternatives considered

- **SPA holds tokens** (memory or localStorage). Simplest, but XSS can steal tokens, including the refresh token.
- **Opaque server-side sessions** (the classic backend-for-frontend pattern). Instant revocation, but needs a session store and a lookup on every request.
- **Auth0 / Clerk / WorkOS.** Better developer experience, but extra cost and a non-AWS dependency.
