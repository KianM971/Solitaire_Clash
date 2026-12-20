# Solver and deal pool

Finds out whether a Klondike deal can be won, and fills the pool of deals for competitive play.

## Using the solver

```ts
const solver = createSolver();
const result = solver.solve(createGame(deck, { drawCount: 1 }));
```

| `result.outcome` | Meaning |
|---|---|
| `solvable` | `result.moves` wins the game. The line was replayed through the shared rules engine. |
| `unsolvable` | Proven: every position that can be reached was searched. |
| `unknown` | The search limit was reached first. **Never treat this as solvable.** |

The winning line is reasonably short, but not the shortest one.

## Filling the pool

Run these in `packages/solver`:

```sh
pnpm generate-pool --sample 1000    # Only measures. Writes nothing.
pnpm generate-pool --count 50000    # Fills pools/draw-1.jsonl until it holds 50,000 deals.
pnpm generate-pool --help           # All options.
```

You can stop it at any time. The same command continues where it stopped, and a higher `--count`
adds deals to an existing file. Do not run it twice on the same file at the same time.

Each line of the file is one deal:

| Field | Meaning |
|---|---|
| `seed` | 64 hex characters. `createDeal(seed)` gives the deal. |
| `drawCount` | 1 or 3. The deal is only known to be solvable with this draw count. |
| `difficulty` | 0 (easiest) to 100, see [difficulty.ts](src/difficulty.ts). A first proposal. |
| `solutionLength` | Moves in the solver's win, with draws and recycles. Not the shortest win. |

**Pool files are secret.** This repo is public, and anyone with the file can look up a deal and see
every hidden card. Git ignores `*.jsonl`, and the command refuses any other file name. Do not print
seeds, and use only made-up ones like `000…001` in tests.

## How it works

| File | Contents |
|---|---|
| `compact.ts` | A position in 128 bits, its moves, and which moves are never needed |
| `search.ts` | Best-first search, with three ways to judge how promising a position is |
| `solve.ts` | The solver, and the replay of every win through the shared rules engine |
| `difficulty.ts` | The difficulty score |
| `pool.ts` | The pool file format |
| `generate-pool.ts`, `pool-worker.ts` | The command and its workers |
