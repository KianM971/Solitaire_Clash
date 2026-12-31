# Solitaire Clash

Solitaire app for the App Store. Players race each other on the identical Klondike deal.

Read [CLAUDE.md](CLAUDE.md) first: it is the project guide and source of truth.

## Setup

You need Node.js 22 (see `.node-version`). pnpm comes with it through Corepack:

```sh
corepack enable pnpm
pnpm install
```

On Windows, run `corepack enable pnpm` once in a terminal opened as administrator.

## Commands

| Command | What it does |
|---|---|
| `pnpm lint` | Check lint rules and formatting (Biome) |
| `pnpm format` | Fix formatting and safe lint issues |
| `pnpm typecheck` | Type-check every package |
| `pnpm test` | Run every package's tests (Vitest) |
| `pnpm server:wifi` | Start a test server for phones on the same Wi-Fi. It prints the address. Testing only: guest login, no database |
| `pnpm server:check http://<address>:2567 [format]` | Play a whole match and a rematch against that server, from another terminal on the same computer. The format is `single` (default), `timeLimit` or `bestOf3` |
| `pnpm --filter @solitaire-clash/server import-deals <file>` | Load a pool file into the database in `DATABASE_URL` (or `packages/db/.env`). Safe to repeat, and it never shows a deal |

CI runs lint, typecheck and tests on every pull request. If the server changed, it also starts the
server's Docker image and tests the database on a real Postgres.

## Online server

[docs/GO_ONLINE.md](docs/GO_ONLINE.md) explains step by step how to set up Supabase and Fly.io, make
the first deploy, read the logs and go back one version.

## Layout

| Path | Contents |
|---|---|
| `apps/mobile` | Expo iOS app (Half A). Run `pnpm --filter @solitaire-clash/mobile start` |
| `apps/server` | Colyseus game server |
| `packages/shared` | Rules engine, seeded RNG, shared types, network messages |
| `packages/solver` | Klondike solver and deal-pool generation |
| `packages/db` | Drizzle schema and migrations |

Packages export their TypeScript source directly, so there is no build step. Use the `.ts` extension
in relative imports.
