# @solitaire-clash/db

Drizzle schema, SQL migrations and a typed client for the Supabase Postgres database. Only the game
server uses it. The app talks to Supabase for login and nothing else.

```ts
import { createDatabase, profiles, readDatabaseSettings } from "@solitaire-clash/db";

const db = createDatabase(readDatabaseSettings(process.env));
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

`migrate` reads `DATABASE_URL` and `DATABASE_CA_CERT` from the environment or from
`packages/db/.env` (copy `.env.example`). Run it as the `postgres` user, the same user the game
server connects as. A deploy runs the same migrations by itself, see
[docs/GO_ONLINE.md](../../docs/GO_ONLINE.md).

**Every migration must also work with the version of the server before it.** That version is still
running while a deploy changes the database, and it must be able to come back afterwards. So add a
column in one release, and remove the old one only in a later release.

Triggers and other things Drizzle cannot express go into a custom migration:
`pnpm --filter @solitaire-clash/db generate --custom --name=what_changed`. Never edit a migration
that was already applied somewhere.

## Connection

The connection to a database on another computer is always encrypted, and the server must prove with
its certificate that it is the right one. `DATABASE_CA_CERT` says who must have signed it: Supabase's
certificate file, in base64. An `sslmode` in the connection string changes nothing.

Use the session pooler or the direct connection (both port 5432). The transaction pooler (6543) has
no prepared statements and is refused.

## Tests on a real Postgres

PGlite has only one connection, so it cannot show what happens at the same moment. CI runs those
tests against a real Postgres. To run them on your computer, start one that is only for tests, with a
database whose name ends in `_test`:

`TEST_DATABASE_URL=postgresql://postgres:password@localhost:5432/clash_test pnpm --filter @solitaire-clash/server test:postgres`

They refuse every other database, and create their own one next to it. Without `TEST_DATABASE_URL`
they are skipped.

## Rules the database enforces

- **Ledger first.** Coins, gems, XP and items change only by inserting a `ledger` row. A trigger
  applies it to `wallets` and `inventory` in the same transaction. Direct writes to those two tables
  fail.
- **Never below zero.** If a balance or item count would go negative, the ledger insert fails.
- **Balances after each row.** Whoever inserts a `ledger` row must state the balances
  (`coins_after`, `gems_after`, `xp_after`) and item counts (`items_after`) it leads to. The trigger
  locks the wallet, applies the row and compares. A wrong or missing value fails the insert, also if
  it is wrong because another transaction was faster. So a repeated request can be answered with
  exactly the original event. The columns are null only in rows from before they existed.
- **Booked once per player.** `idempotency_key` and `purchase_id` are unique for each player. To
  retry safely, use `onConflictDoNothing()`: a skipped row changes nothing. Build keys from the
  match, invite or purchase id. A key with the player id in it is refused, because keys outlive the
  account.
- **Permanent.** Ledger rows cannot be changed or deleted. The only exception is clearing
  `player_id` when the account is deleted. Rows without a player never collide with each other, so
  accounts with the same keys can all be deleted. New rows always need a player.
- **In order.** `ledger.seq` is the order in which the rows of a player were booked.
- **Friend invite reward** at most once per account.
- **One name change per player.** `profiles.name_changed_at` is null while the name is the automatic
  one. Once it is set, neither it nor `display_name` can change. To replace an offensive name by
  hand, the trigger `profiles_name_changed_once` has to be disabled for that moment.
- **Matches:** one deal and transform per match, at most one winner, one move per match, seat and
  `seq`, one rating per player and mode.
- **Series:** a match belongs to a series exactly when its format is `bestOf3`. Its game number is 1
  to 3 and used once per series. Players keep their seats in all games.
- **Series results:** a series that ended has a reason, and only `gamesPlayed` can be a draw.

## Formats and series

`matches.format` says how a match was played, `matches.mode` which kind of match it was: a Best of 3
against a friend has the mode `friend` and the format `bestOf3`. Every new match must name its
format. Matches from before the column existed are `single`.

The server creates the `series` row first, then one match per game with `series_id` and
`game_number`. When the series is over, it sets `ended_at`, `end_reason` and `winner_seat` (null for
a draw). The winner is a seat and not a player id, so the result outlives the account. Who sat there
is in `match_players`.

The server repeats a write when the connection breaks, because it may have been saved without an
answer. So each of these writes first looks whether the same thing is there already, which is a
success. Something else under the same id is an error and changes nothing.

An aborted match or series keeps `ended_at` and `end_reason` null. "aborted" is not a stored reason,
because it counts for nobody.

## Equipped cosmetics

**No row in `equipped_cosmetics` means the default** (`DEFAULT_COSMETICS` in the contract). Everyone
has the defaults, so they are never in `inventory`, and `equipped_cosmetics` only accepts items from
there. To equip a default, delete the row of that slot.

## Closed to the public API

Supabase exposes the `public` schema to anyone who has the app's public key. Every table therefore
has row level security on and no policies, which blocks all access. The game server connects as the
table owner and is not affected. Deal seeds depend on this.

**Every new table needs `.enableRLS()`, and views are not allowed.** A test fails otherwise. Never
put the `service_role` key in the app: it bypasses row level security.

## Purchases with real money

`purchase_id` is chosen by the player's app, so two players may use the same one. **Apple's
transaction ids are different: each must be unique across everyone**, or one receipt could be used by
several accounts. Before real purchases are built, they need a column of their own with a unique
index over all rows. That index must also cover rows whose account was deleted, so it must not
contain `player_id`.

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

`matches`, `match_moves`, `series`, `deals` and `seasons` hold no account data. A match that has
ledger rows cannot be deleted, and neither can a deal that was played or a series that has matches.

The game server does this when a player asks for it (`apps/server/src/players/accounts.ts`). First it
lets nobody in for this player, gives up their running match and waits a moment until that is saved.
Afterwards it looks whether the profile is gone, because only that proves that it worked.

An access token stays valid until it expires, also without its account. It cannot create a new
profile, because `profiles.id` must exist in `auth.users`.

**Still missing:** revoking the Sign in with Apple token, which Apple requires. It must come with
Sign in with Apple.

Needs a decision or legal advice:

- **Apple transaction ids**, once they are stored, must outlive the account, so a receipt cannot be
  used twice. Apple can link them to a person, so they may still count as personal data.
- **Purchase records:** tax law may require keeping them, possibly with the buyer. They are
  anonymized at once for now.
- **New account, same person:** nothing is kept to recognize a returning player, so the friend
  invite reward can be earned again after deleting an account.
- **Supabase's own logs** (`auth.audit_log_entries`) can still name the deleted user, with the email
  address. Decide whether they are kept, and for how long.
- **Backups** keep deleted data until they expire. The privacy policy must say for how long.
