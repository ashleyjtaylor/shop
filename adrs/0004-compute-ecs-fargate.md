# 0004. Compute: containers on ECS Fargate

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

The services are long-running HTTP APIs and queue consumers. We want to learn container-based deployment and avoid Lambda-specific constraints (cold starts, connection pooling against Postgres, execution limits).

## Decision

We will run every backend app as a container on **ECS Fargate**.

- **ARM64 (Graviton)** at the smallest viable size (0.25 vCPU / 0.5 GB to start). Fargate Spot in non-prod.
- **One multi-stage Dockerfile per app.**
  - Each app is **bundled into a single file** with tsdown/esbuild, including its internal packages.
  - The runtime image contains the bundle plus only the dependencies that can't be bundled (native modules), not a full `node_modules`.
  - Base image: `node:24-slim` (or distroless), running as a non-root user.
- **One ECR repository per app.** Images are tagged with the git SHA and **promoted across environments, never rebuilt**.
- **Queue consumers are ordinary containers** that long-poll SQS, using the runtime in `packages/messaging`.
- **Service-to-service HTTP** uses **ECS Service Connect**.

## Consequences

- No cold starts; normal connection pooling to Postgres.
- We must write and own the SQS consumer runtime: polling, batching, visibility extension, DLQ, graceful shutdown on SIGTERM.
- Baseline cost per running task (~$7/month), so environments need to be able to scale down or tear down ([0011](0011-infrastructure-as-code-cdk-per-app.md)).

## Alternatives considered

- **Lambda.** A natural fit for events, but it's not what we want to learn here, and it complicates Postgres connections.
- **EKS.** Far more operational overhead than this project justifies.
- **`turbo prune --docker` + `pnpm deploy`, shipping a pruned `node_modules`.** Simpler to set up, but bigger images and slower cold pulls.
