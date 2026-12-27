# 0020. Work tracking: GitHub Issues and Projects

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

We need to plan and track the build in small, reviewable increments, next to the code, without process overhead for a solo project. The `shop` repo is on a personal GitHub account, so GitHub's issue types (organisations only) aren't available.

## Decision

### Structure

- **GitHub Issues + a GitHub Project** (Projects v2).
- **Two levels only: Epic → Task.** Tasks are **sub-issues** of their epic.
- **Epics are single-concern:** one capability or component each.
  - The exception is the **walking skeleton**, which exists to prove that everything connects end to end.
- **A task is roughly one PR**, a day or less of work. Anything bigger gets split.

### Labels

- `type:epic`, `type:task`, `type:bug`
- `app:<name>`, `pkg:<name>`, `infra`, `tooling`

### Board

- **Status:** Backlog → Ready → In progress → In review → Done
- **Size:** S / M / L
- **Views:**
  - by epic (parent issue);
  - by component (sliced by `app:` / `pkg:` label, because GitHub can't group by labels).
- **No sprints or iterations.**
- **Built-in automations:** new issues are added to the board; merged PRs move linked tasks to Done.

### Templates (`.github/`)

| Template | Contents |
|---|---|
| Epic | Goal, linked ADRs, dependencies, exit criteria |
| Task | Acceptance criteria, test layers involved ([0016](0016-testing-strategy.md)) |
| Bug | Steps to reproduce, expected vs actual, trace/correlation ID |
| Pull request | `Closes #…`, Definition of Done checklist |

Branches are named `feature/SHOP-<issue>` or `fix/SHOP-<issue>`: `fix` for bugs, `feature` for everything else. Renovate keeps its own branch names. Commits and PR titles include the issue number as `SHOP-<issue>` ([0015](0015-tooling-and-bootstrap.md)).

### Definition of Done

1. Tests at the right layers ([0016](0016-testing-strategy.md)).
2. CI green.
3. **Merged, deployed to dev, and working with the real neighbouring services.** Fakes only count in tests.
4. E2E journeys green (once they exist).
5. Any new alarm has a runbook ([0018](0018-observability.md)).
6. Any decision that changed has its ADR updated (before work starts on it) or superseded (after) ([0001](0001-record-architecture-decisions.md)).

### Epics

| # | Epic | Depends on | Exit criteria |
|---|---|---|---|
| E0 | Repo & tooling | — | Workspace, Biome, tsconfig presets, `check:env`/`bootstrap`/`dev`, Postgres in Compose, CI on PRs |
| E1 | AWS platform | E0 | SSO, CDK bootstrap, `shop-account`, `network`, `data` and `compute` stacks deployed, OIDC roles, budget alarm, sleep/wake |
| E2 | Walking skeleton | E1 | Minimal `orders` + `inventory`: one command and one event via the outbox, deployed by the pipeline, one trace in Grafana |
| E3 | API | E2 | `api` behind CloudFront `/api/*`, OpenAPI, `api-client`, Service Connect calls to services |
| E4 | Auth | E3 | Cognito, `@shop/auth`, local mock OIDC server, login/refresh/logout with cookies, services verify JWTs |
| E5 | Web storefront | E3, E4 | SPA on S3/CloudFront, login, cart, checkout UI shell |
| E6 | Inventory | E2 | Stock levels, reservations with expiry, `StockReleased`, conditional writes |
| E7 | Catalog | E2 | Products and prices, `ProductPublished` / `PriceChanged`, storefront browsing |
| E8 | Payments | E2 | Stripe PaymentIntents, webhooks, capture/cancel, `PaymentProvider` fake |
| E9 | Orders & checkout | E6, E7, E8 | Full saga state machine, price snapshot, timeouts, order timeline; E2E journeys 1–4 green |
| E10 | Notifications | E9 | Order emails via SES, Cognito email lookup, idempotent |
| E11 | Audit trail | E1 | Firehose → S3 → Athena, saved queries ([0019](0019-audit-trail.md)) |
| E12 | Observability & ops | E9 | All alarms + runbooks, deployment alarms, Grafana dashboard, DLQ and replay tools |
| E13 | Admin | E4, E6, E7 | `admin` group, `/api/admin/*`, product and stock management in `web` |

**Ordering:**
- After E2, independent epics can run in parallel (e.g. E6, E7, E8 and E11).
- **Shared packages are not built up front.** They are extracted when a second app needs the same thing ([0003](0003-monorepo-apps-vs-packages.md)), mostly during E2.
- Baseline observability (logs, traces, health) ships with `service-kit` from E2 onwards. E12 is hardening only.

### Backlog as code

- Epics and tasks are defined in `docs/backlog.yml`, so they're versioned and reviewed.
- `pnpm sync:backlog` shows how GitHub differs from that file. `pnpm sync:backlog --apply` creates and updates labels, epics, sub-issues and sizes to match. It's safe to re-run.
  - It finds an issue by the hidden `<!-- backlog:E0-01 -->` marker in its description, so don't remove it. Titles can change freely.
  - **The file wins.** Edits made to an open issue's title or description on GitHub are overwritten. Ticked boxes and labels that aren't in the file are kept.
  - It never closes or deletes an issue, and never changes a closed one.
- Tasks are detailed **one or two epics ahead**, not all up front.

## Consequences

- Every unit of work is traceable from epic → task → PR → deploy.
- Single-concern epics show the state of each part of the system at a glance. The skeleton and the "integrated and deployed" Definition of Done stop components being built in isolation.
- Labels stand in for issue types until or unless the repo moves to an organisation.

## Alternatives considered

- **Phase-based epics** (e.g. "Auth, API and web shell"). Good for delivery order, but they mix concerns and blur progress.
- **Component epics without a walking skeleton.** Clear ownership, but integration problems surface late, especially in the cross-service saga.
- **Jira / Linear.** More powerful, but separate from the code, and more process than a solo project needs.
- **Milestones as epics.** Flat, with no task hierarchy. Sub-issues are a better fit.
