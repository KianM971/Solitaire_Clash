# @solitaire-clash/db

Drizzle schema, SQL migrations and a typed client for the Supabase Postgres database. Only the game
server uses it. The app talks to Supabase for login and nothing else.

```ts
import { createDatabase, profiles } from "@solitaire-clash/db";

const db = createDatabase(connectionString);
const players = await db.select().from(profiles);
await db.$client.end();
```

## Commands

Run these from the repo root.

| Command                                                          | What it does                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `pnpm --filter @solitaire-clash/db migrate`                      | Applies new migrations to the database in `DATABASE_URL`. Safe to repeat. |
| `pnpm --filter @solitaire-clash/db generate --name=what_changed` | Writes a migration after a change to `src/schema.ts`. Needs no database.  |
| `pnpm --filter @solitaire-clash/db test`                         | Tests against PGlite, a real Postgres that runs inside the test process.  |

`migrate` reads `DATABASE_URL` from the environment or from `packages/db/.env` (copy
`.env.example`). Run it as the `postgres` user, the same user the game server connects as.

Triggers and other things Drizzle cannot express go into a custom migration:
`pnpm --filter @solitaire-clash/db generate --custom --name=what_changed`. Never edit a migration
that was already applied somewhere.

## Rules the database enforces

- **Ledger first.** Coins, gems, XP and items change only by inserting a `ledger` row. A trigger
  applies it to `wallets` and `inventory` in the same transaction. Direct writes to those two tables
  fail.
- **Never below zero.** If a balance or item count would go negative, the ledger insert fails.
- **Booked once.** `idempotency_key` and `purchase_id` are unique. To retry safely, use
  `onConflictDoNothing()`: a skipped row changes nothing. Build keys from the match, invite or
  purchase id, never from the player id, because keys outlive the account.
- **Permanent.** Ledger rows cannot be changed or deleted. The only exception is clearing
  `player_id` when the account is deleted.
- **Friend invite reward** at most once per account.
- **Matches:** one deal and transform per match, at most one winner, one move per match, seat and
  `seq`, one rating per player and mode.

## Closed to the public API

Supabase exposes the `public` schema to anyone who has the app's public key. Every table therefore
has row level security on and no policies, which blocks all access. The game server connects as the
table owner and is not affected. Deal seeds depend on this.

**Every new table needs `.enableRLS()`, and views are not allowed.** A test fails otherwise. Never
put the `service_role` key in the app: it bypasses row level security.

## Deleting an account

Delete the user in Supabase Auth (`auth.admin.deleteUser(id)`, not a soft delete). The database does
the rest in the same transaction:

| Data                    | Foreign key                                 | What happens                                                                      |
| ----------------------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| Profile                 | `profiles.id` → `auth.users`                | Deleted                                                                           |
| Ratings                 | `ratings.player_id`                         | Deleted                                                                           |
| Balances                | `wallets.player_id`                         | Deleted                                                                           |
| Power-ups and cosmetics | `inventory.player_id`, `equipped_cosmetics` | Deleted                                                                           |
| Friendships             | `friends.player_a`, `friends.player_b`      | Deleted                                                                           |
| Invites they sent       | `invites.inviter_id`                        | Deleted                                                                           |
| Invites they accepted   | `invites.accepted_by`                       | Anonymized: set to null, the inviter keeps the invite                             |
| Their seat in matches   | `match_players.player_id`                   | Anonymized: set to null, result and moves stay so the opponent's history survives |
| Ledger rows             | `ledger.player_id`                          | Anonymized: set to null, the booking stays                                        |

`matches`, `match_moves`, `deals` and `seasons` hold no account data. A match that has ledger rows
cannot be deleted, and neither can a deal that was played.

The server must do two things first: end or forfeit a running match, and revoke the Sign in with
Apple token, which Apple requires.

Needs a decision or legal advice:

- **Apple transaction ids** stay in the ledger, so a receipt cannot be used twice. Apple can link
  them to a person, so they may still count as personal data.
- **Purchase records:** tax law may require keeping them, possibly with the buyer. They are
  anonymized at once for now.
- **New account, same person:** nothing is kept to recognize a returning player, so the friend
  invite reward can be earned again after deleting an account.
- **Backups** keep deleted data until they expire. The privacy policy must say for how long.
