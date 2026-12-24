# 0001. Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

This project is a deliberate exercise in building a well-architected, event-driven microservices system. Decisions need to be written down with their reasoning so they can be revisited, challenged and superseded rather than forgotten.

## Decision

We will record significant architectural decisions as ADRs in `adrs/`, using [0000-template.md](0000-template.md).

- Files are numbered sequentially: `NNNN-kebab-case-title.md`.
- **An ADR can be edited freely until implementation work on it starts.** After that it is never edited in substance: to change the decision, write a new ADR and mark the old one `Superseded by NNNN`.
- [README.md](README.md) holds the index.

## Consequences

- The "why" behind the structure is discoverable next to the code.
- There is a small overhead per decision, which is intentional: if it isn't worth an ADR, it probably isn't architectural.
