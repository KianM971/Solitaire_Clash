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

CI runs lint, typecheck and tests on every pull request.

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
