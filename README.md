# shop

An online shop built as event-driven microservices on AWS. It's a project for learning how these systems work, so the reasoning behind each choice is written down in the [architecture decision records](adrs/README.md).

## Getting started

You need macOS with [Homebrew](https://brew.sh), Node 24 and pnpm. The first command below tells you what else is missing, and how to install it.

```sh
git clone https://github.com/ashleyjtaylor/shop.git
cd shop

pnpm check:env --skip-aws   # check your machine has everything
pnpm bootstrap              # first-time setup
pnpm dev                    # start everything
```

`--skip-aws` is there because nothing runs in AWS yet.

- **`pnpm bootstrap`** installs packages, creates each app's `.env`, starts Postgres, then runs migrations and adds test data. It's safe to run again, and never overwrites a `.env` file.
- **`pnpm dev`** starts Postgres and every app, and restarts an app when you change its code. Ctrl+C stops the apps. Postgres keeps running until you run `docker compose down`.

To start a single app, use its package name:

```sh
pnpm dev --filter=@shop/orders
```

## Everyday commands

| Command | What it does |
|---|---|
| `pnpm lint` | Check code style |
| `pnpm format` | Fix code style |
| `pnpm typecheck` | Check types |
| `pnpm test` | Run unit tests |
| `pnpm test:service` | Run tests against real databases and queues (needs Docker) |
| `pnpm sync:backlog` | Show how GitHub issues differ from `docs/backlog.yml`. Add `--apply` to update them. |
| `docker compose down --volumes` | Stop Postgres and delete its data |

## Where things are

| Folder | Contents |
|---|---|
| `apps/` | The services and the storefront (none yet) |
| `packages/` | Code shared between apps |
| `tools/` | Scripts for working on the repo |
| `adrs/` | Architecture decisions |
| `docs/backlog.yml` | Planned work |

## Making a change

Every change starts from a [GitHub issue](https://github.com/ashleyjtaylor/shop/issues) and reaches `main` through a pull request. For issue 12:

- **Branch:** `feature/SHOP-12`, or `fix/SHOP-12` for a bug
- **Commits and PR title:** `feat: SHOP-12: add stock reservations`

Git hooks check both. [ADR 0020](adrs/0020-work-tracking.md) has the details.
