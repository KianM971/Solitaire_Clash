# Solitaire Clash — Project Guide for Claude Code

This file is the source of truth for every Claude Code session and subagent working on this repo.
Read it fully before starting a task. If something you need is not covered here, or is listed under
"Open decisions", **ask the human orchestrator — do not invent it.**

---

## 1. Product summary

Solitaire Clash is an iOS app where players race each other on the **identical Klondike deal**.
First to clear the deal wins. Think "chess.com for solitaire": ranked ratings, leagues, seasons,
plus an Arcade side with power-ups, coins and gems.

- Platform: **iOS only for v1** (keep code cross-platform-safe; Android may follow later).
- Game: **Klondike solitaire.**
- Two worlds:
  - **Ranked** — pure skill, identical conditions, no power-ups, no purchasable advantage.
  - **Arcade / Casual** — power-ups, coin tables, events, the economy.

---

## 2. Non-negotiables (never violate)

1. **Identical deals.** Every player in a match receives the exact same deal (same seed).
2. **Only verified-solvable deals in competitive play.** Deals come from a pre-generated pool checked by the solver. Never generate competitive deals live.
3. **Server-authoritative.** The client sends moves; the server validates them, owns the game state, keeps the clock and decides the winner. The client never decides outcomes.
4. **Hidden information stays hidden.** In server-run matches the client never receives the seed or the full deal. Face-down tableau cards and the stock order are sent only when revealed.
5. **One rules engine.** Game rules live only in `/packages/shared` and are used by both client and server.
6. **No pay-to-win in Ranked.** Power-ups and anything purchasable never appear in Ranked modes. Monetization never affects a ranked outcome.
7. **Economy is server-authoritative.** Coins, gems, XP and inventory change only on the server, through a ledger. The client only displays balances.
8. **Coins and gems can never be cashed out.** No real-money mode in v1.
9. **Win condition:** first to clear the deal wins, by each player's own clock (Ranked undos move it ahead, §6). If time runs out: most cards on foundations wins; if equal, whoever reached that count first wins; if still tied, or neither player has a card there, it is a draw. Disconnect: reconnect grace period, then forfeit (a quit counts as a loss).
10. **App Store requirements:** Sign in with Apple, in-app account deletion, accurate privacy labels, privacy policy and support URLs.
11. **Feel is a core feature:** smooth card animations, satisfying sounds, phone-friendly layout, zero perceptible input lag.

---

## 3. Build stack

### Language & repo
- TypeScript everywhere (strict mode)
- Monorepo: pnpm workspaces + Turborepo
- Node.js 22 LTS

### Mobile client (iOS)
- Expo (React Native), Expo Router
- react-native-reanimated + react-native-gesture-handler (card drag & animations)
- @shopify/react-native-skia (optional, custom card rendering)
- Zustand (local state)
- @colyseus/sdk 0.18 (realtime connection; the successor of colyseus.js)
- @supabase/supabase-js (auth), expo-secure-store (keeps the login safe), expo-apple-authentication
- EAS Build + EAS Submit → TestFlight → App Store

### Game server
- Colyseus on Node.js
- Docker
- Hosted on Fly.io (Frankfurt)

### Shared
- `/packages/shared`: rules engine, move validation, seeded RNG (used by client + server)
- `/packages/solver`: Klondike solver + deal-pool generation

### Data & auth
- Supabase (Postgres + Auth, Sign in with Apple), EU region
- Drizzle ORM

### Tooling
- GitHub + GitHub Actions (CI/CD)
- Vitest (unit tests), Maestro (iOS E2E)
- Biome (lint + format)
- Sentry (errors), PostHog (analytics)

---

## 4. Repo layout

```
/apps/mobile        Expo iOS app (UI, animations, sound, local state, networking)
/apps/server        Colyseus game server (rooms, matchmaking, validation, ratings, economy writes)
/packages/shared    Rules engine, move validation, seeded RNG, shared types, network message types
/packages/solver    Klondike solver, deal-pool generation, puzzle generation
/packages/db        Drizzle schema + migrations
```

Rules for every package:
- `/packages/shared` is pure TypeScript: **no React Native, no Node-only APIs, no I/O.**
- Game logic never lives in UI components or server room handlers. It goes in `/packages/shared`.

---

## 5. Work split & orchestration

Two humans each orchestrate Claude Code sessions and subagents. The work splits in the middle:

| Half | Owns | Owner |
|---|---|---|
| **Half A — Client** | `/apps/mobile`: screens, card rendering, drag & animations, sound, opponent view, store/inventory UI, onboarding, stats screens | KianM971's partner (GitHub handle to be added) |
| **Half B — Backend** | `/apps/server`, `/packages/solver`, `/packages/db`: rooms, matchmaking, validation, ratings/leagues, economy ledger, deal pool, infra/deploys | KianM971 |
| **Shared contract** | `/packages/shared` | Both — Half B writes the first version, Half A reviews it; later changes need agreement |

### Contract-first rule
Before parallel work starts, both halves agree on and commit in `/packages/shared`:
1. Card, pile and game-state types (full state for server, **partial/visible** state for client).
2. The move type and the validation API.
3. Network message types between client and server, at minimum:
   `joinQueue`, `matchFound`, `move`, `moveAccepted`, `moveRejected`, `undo`, `opponentProgress`, `clockSync`, `powerUpUsed`, `matchEnd`, `seriesUpdate`, `rematch`, `rematchUpdate`, `reconnect`.
   Everything outside a match (profile, balances, daily reward, shop, equipping) uses its own room, `account`.
4. Economy event types (reward granted, purchase, entry fee, payout).

After that, each half builds against the contract. Mock the other half (fake server for the client, scripted client for the server) instead of waiting.

### Rules for subagents
- Stay inside the directories your task names. Do not edit another half's directories.
- **Never change `/packages/shared` without an explicit instruction from the orchestrator.** If a contract change is needed, stop and report it.
- Every change to `/packages/shared` needs Vitest tests. The rules engine must be heavily tested.
- Run `pnpm lint`, `pnpm typecheck` and `pnpm test` before reporting a task as done.
- One focused task per branch/PR. Describe what changed and which contract it relies on.
- Do not add dependencies outside the stack above without asking.
- Prefer simple, boring solutions. No premature scaling.

---

## 6. Core game

### Rules
- Klondike, **Draw-1** for now. The draw count is a setting in the rules engine, never hard-coded, so Draw-3 can be enabled later.
- **Unlimited passes** through the stock.
- **Cards may move back** from the foundations to the tableau.
- Same deal for all players in a match; different deal per game in multi-game formats.

### Feel (Half A)
- Style: the whole app follows the **SoliClash design**. The approved prototype `SoliClash.html` (not in the repo) is the only reference. Artwork is in `apps/mobile/assets/club/`, colors and text styles in `apps/mobile/src/ui/theme.ts`. Do not add things that are not in the design without a decision.
- A "More" row in the player profile opens the menu with Settings, Stats, How to play and the daily login reward.
- Tap-to-move **and** drag, also for moving a card back from a foundation. If both cannot work there, dragging only.
- Snap and cascade animations.
- Auto-complete at the end is a **button**; it never starts by itself.
- Satisfying sounds and haptics (expo-audio, expo-haptics).
- Phone-friendly layout, one-handed play in mind.
- **Undo button in every mode**, back to the deal if needed. The clock keeps running.
- **In Ranked modes every undo moves the player's own clock 2 seconds ahead.** Without a time limit that adds 2 seconds to their time; with one it leaves them 2 seconds less. If a player clears the deal with penalty time, the match goes on until the opponent can no longer be faster.

### Live opponent view
- Shows the opponent's progress live: foundation count / progress bar, and the face-down cards left in each column. Updated about once a second. This creates the tension.
- **Must not leak hidden information:** both players have the same deal, so showing the opponent's revealed card faces would reveal your own face-down cards. Show no card identities, and also no face-up, stock or waste counts: how those change shows which move was played, and that gives cards away too.

---

## 7. Game modes

| Mode | Description | Power-ups | Rated |
|---|---|---|---|
| **Ranked 1v1** | Race on the same deal | No | Yes |
| **Best of 3** | Up to three games, new identical deal each game, first to 2 wins. Against a friend too (unrated) | No (in Ranked) | Yes |
| **Casual** | Unrated | No | No |
| **Arcade** | Power-ups, coin-entry tables | Yes | No |
| **Time limit mode** | 2 minutes, against a friend or alone; at time-out most foundation cards wins, then whoever reached that count first (§2.9) | No | No |
| **One move mode** | Definition TBD — ask before building | TBD | TBD |
| **Daily challenge** | Same deal for everyone each day, global leaderboard | No | No |
| **Arena** (Lichess-style) | 30-minute tournaments; back-to-back games; points per win; win streaks double points | No | Tournament score |
| **Royale** | 8–16 players on the same deal; slowest eliminated each round | TBD | TBD |
| **Puzzle Rush** | Endgame positions ("clear in 6 moves"), as many as possible in 3 minutes; positions generated by the solver | No | Own leaderboard |
| **Team duos** | 2v2; team score = combined foundation cards | TBD | TBD |
| **Friend match** | Invite link to play someone you know; 10-minute limit | No | No |

**Best of 3 rules:**
- 10 seconds between games. Against a friend, each game has the 10-minute limit.
- A drawn game gives nobody a win. There are never more than 3 games; after the third, more wins takes the series and equal wins is a draw.
- Resigning gives up only the running game. Leaving the room, or not coming back within the grace period, loses the series.
- Ranked Best of 3 needs the public queue. Until then the Best of 3 poster starts one against a friend, tagged "Friendly", with the text "First to two wins. Free undo."

**Rematch:**
- In every mode against another person **except the ranked ones**. One player asks and waits for the other to accept.
- Accepted: same format, new deal, back to 0:0.
- Declined, or no answer within 60 seconds after the result (placeholder): the player who asked goes back to Home.

Ratings and leagues are **per mode** (see §8).

---

## 8. Ranked, ratings & leagues

- **Rating system:** Glicko-2, computed server-side after each rated match.
- **Placement matches:** 5 games to set the starting rating.
- **Ratings and leagues per mode**, with **weekly promotion** and a **visible rank badge**.
- **Seasons (~6–8 weeks):** ranked reset and season-exclusive rewards by final rank. Season rewards can only be earned, never bought (e.g. a "Diamond Season 3" card back).
- **Rating names:** Bronze (below 1200), Silver (1200), Gold (1400), Platinum (1600), Diamond (1800), Master (2000), Grandmaster (2200 and above). The name follows the current rating, up and down, and there is none during placement. Names and limits live only in `packages/shared/src/tiers.ts`.
- **Titles** like chess (e.g. "Grandmaster" at a rating threshold), shown next to player names.
- **Player names:** 3 to 20 characters, duplicates allowed (`parsePlayerName` in `packages/shared`). Guests start as "Player-1234". Every player can change the name **once**, guest or not, and signing in with Apple later does not give another change.
- **Rank-up rewards:** reaching a higher rank grants coins or gems (amounts in the economy model).

---

## 9. Progression & retention

- **XP and player level:** every match gives XP; each level unlocks rewards.
- **Battle pass:** free track + premium track (paid in gems).
- **Daily and weekly quests:** simple goals, e.g. "Win 2 games", "Clear a board in under 90 seconds", "Win 3 Arcade matches".
- **Login streaks** and play streaks. The daily login reward has a 7-day cycle and is claimed with a tap. A missed day restarts at day 1, and after day 7 it starts again. The day changes at 00:00 UTC, by server time.
- **Chests:** earned from wins, opened on a timer, gems skip the wait. Chests containing power-up pulls are a **later stage** (see §12).

---

## 10. Economy

### Currencies
| | Coins (soft) | Gems (hard) |
|---|---|---|
| Earned from | Wins, quests, level-ups, streaks, rank-ups | Mostly real money; small amounts from pass, rank-ups, friend invite |
| Spent on | Power-ups, Arcade table entry fees, cosmetics | Premium pass, chest timer skips, coin packs |

### Power-ups (Arcade only)
- Attacks and helpers, Clash Royale style. Example: **Freeze** — freezes the opponent's deck/clock for a few seconds.
- Bought with coins in the **power-up store**.
- **Power-up events:** special events where players choose their power-ups before playing (loadout), Clash Royale event style.
- Exact list, prices and effects: see the economy model and §16.

### Cosmetics
- Card faces, card backs and tables, bought with coins. They change only the look, never the game, so they are fine in every mode.
- Every face-down card must look identical, whatever the card back.
- For sale: the 5 card backs and 5 tables of the SoliClash design. The older ones (burgundy, felt and ivory backs; felt and burgundy tables) are no longer sold online or shown, but their ids stay valid.
- "Full sets" are only a preview.

### Match rewards
- The server pays coins and XP after a match, once per match. A Best of 3 pays once, at the end of the series.
- A loss pays less than a win and never takes coins away.
- No reward for the player who forfeits, and none for a loser with fewer than 10 moves. In a draw, each player needs 10 moves too. Moves that were undone do not count. In a Best of 3 all games count together, and resigning one game is not a forfeit of the series.
- An aborted match pays nobody. Solo games never pay, because the phone decides their result.
- Friend matches pay coins only on the development server. In production they pay XP only, because two friends could farm coins.
- A rematch pays again, like any other friend match.

### Arcade coin tables
- Tiers of tables with rising coin entry fees; the winner takes most of the pot (a house cut is the main coin sink).
- Example ladder: Vienna table at 100 coins … New York table at 5,000 coins, and so on.

### Friend invite reward
- Inviting a friend via link grants **100 gems — first time only.** Server-enforced, once per account.

### Reference numbers
- Earn rates, sinks, table ladder, gem pack prices and pass pacing live in the shared economy model (Sheet: "Solitaire economy model"). Use it as the source for balancing values; keep values in config, not hard-coded.

### Economy guardrails
- Every balance change is a server-side ledger entry (type, amount, reason, match/purchase id).
- In-app purchases go through Apple IAP; verify receipts server-side before granting gems.
- Show real-money prices clearly wherever gems are bought.
- No paid random items in v1. If any random reward is ever sold or skippable with gems, its odds must be disclosed (App Store rule).
- Coin tables + purchasable coins need a legal check before launch (gambling rules, especially Austria).

---

## 11. Stats

- Streaks.
- Simple stats: win rate, fastest win.
- **Skill stats:** speed, efficiency (player's moves vs. the solver's optimal line), accuracy on tough decisions.

---

## 12. Later stages (design for, don't build yet)

From the product doc, explicitly marked for later:
- **Chests with power-up pulls.**

Buying card faces, card backs and tables with coins was moved into v1 (§10).

---

## 13. Onboarding

- **Short introduction before the first race:** under 60 seconds, played on a practice board. It can always be skipped in one tap.
- **First match against a ghost within 30 seconds** for anyone who skips it: no sign-up, no tutorial wall. The player races a replay of a real game slightly below their level and probably wins. Ghosts are clearly labeled, never presented as live humans.
- **Playing without an account is allowed, as a guest.** The guest gets a hidden account at once, so coins and items are kept.
- **Ask for an account after the first win.** For now, Sign in with Apple is the only way to sign in. Adding it to a guest keeps everything. If that Apple ID already has an account, the app switches to it and warns first that the guest's progress is not carried over.
- **Placement matches** (5 games) before full ranked.
- **After the introduction, teach only what's unique:** the race, the opponent progress bar, the rating. Only the introduction may show the basic rules of solitaire.

---

## 14. Anti-cheat (v1)

1. **Hidden information:** server holds the full deal; client gets only face-up cards; reveals are sent on flip/draw (tableau and stock). Locally generated deals are allowed only for offline/single-player play.
2. **Deal transforms:** before serving, apply suit/color swaps (hearts↔diamonds, spades↔clubs, red↔black). Same solvability, different look, so deals can't be recognized from a database. The transform is **chosen once per match and is the same for both players**, so their deals stay identical (§2.1).
3. **Large deal pool:** tens of thousands of verified deals; retire deals after a set number of uses.
4. **Server authority:** every move validated server-side; server timestamps; server decides winner, timeouts and forfeits.
5. **Move logging:** store every move with server timestamp for later behavioral analysis.
6. **Apple App Attest (DeviceCheck):** required to join rated play.
7. **Live opponent view does not leak card identities** (see §6).

Later (not v1): behavioral suspicion scoring, shadow pool for flagged accounts, win-trading detection, review tool, report button.

---

## 15. Infrastructure & logistics

### Deal pipeline (Half B)
- Seeded deterministic shuffle in `/packages/shared` (same seed → same deal everywhere).
- Offline batch job in `/packages/solver`: generate seeds → solve → keep solvable → store with difficulty score.
- Server pulls competitive deals from the pool. Solver also generates Puzzle Rush positions.

### Data (Half B)
Core tables (Drizzle, `/packages/db`):
`users/profiles`, `ratings` (per mode), `leagues`, `seasons`, `matches`, `match_moves`, `deals`,
`wallets`, `ledger`, `inventory` (power-ups, cosmetics), `quests` + progress, `battle_pass` progress,
`friends` / `invites`, `daily_challenge` results, `arena` tournaments.

Client talks to Supabase for **auth only**; all game, rating and economy writes go through the server.
The server verifies the Supabase JWT on room join.

### Hosting
- Game server: Fly.io Frankfurt, single instance at launch (add Redis presence only when scaling to multiple processes).
- Supabase EU region.
- Before the launch the online server is only for us and invited friends. Prices and rewards are placeholders, and balances may be reset. Testers are told so.

### Dev workflow (one dev is on Windows, one on macOS — nothing may depend on a Mac)
- Daily testing: Expo Go on a physical iPhone (`npx expo start`, scan QR).
- Native features (Sign in with Apple, IAP, push): EAS development builds (`eas build --profile development --platform ios`, register devices with `eas device:create`).
- Distribution: `eas build` + `eas submit` → TestFlight.
- iOS Simulator / Xcode on the Mac are optional extras.

### CI/CD
- GitHub Actions: lint, typecheck, tests on every PR; auto-deploy server on `main`.

### Compliance
- GDPR: privacy policy, data processing agreements with providers, account deletion.
- Terms of service including a fair-play clause.

---

## 16. Open decisions (do not assume — ask)

- Definition of "One move mode"
- Whether Royale and Team duos are rated and whether they allow power-ups
- Whether 2-minute matches become rated once the public queue exists
- Full power-up list, effects, prices and loadout size
- Exact coin/gem/XP values (start from the economy model)
- Time controls per mode

### Decided

| Decision | Outcome | Details |
|---|---|---|
| Draw mode | Draw-1 for now; draw count stays a setting | §6 |
| Passes through the stock | Unlimited | §6 |
| Moving cards back from the foundations | Allowed | §6 |
| Suit/color swaps | Chosen per match, same for both players | §14 |
| Time-out with equal foundation cards | Whoever reached that count first wins | §2 |
| Exact tie at time-out | Draw | §2 |
| Half B (backend) owner | KianM971 | §5 |
| Half A (client) owner | KianM971's partner | §5 |
| First version of `/packages/shared` | Written by Half B, reviewed by Half A | §5 |
| Reconnect grace period | 30 seconds, then forfeit | §2 |
| Friend invite link lifetime | 10 minutes | §7 |
| Countdown before a match starts | 3 seconds | §7 |
| Friend match time limit | 10 minutes | §7 |
| Arcade entry fees after a draw or cancelled match | Full refund to both players | §10 |
| Friend invite reward (100 gems) | Goes to the inviter, once the invited friend finishes a first match | §10 |
| Power-ups in Casual and friend matches | Not allowed; Arcade only | §7 |
| Guest (anonymous) accounts in Ranked | Not allowed; an account is required | §8 |
| Matchmaking rating range | Within 100 points, widening by 10 for every second of waiting | §8 |
| Player names | 3 to 20 characters; duplicates allowed; one change per player, guest or not | §8 |
| Undo | Allowed in every mode for now, Ranked included; stays a setting per mode | §6 |
| Undo penalty | 2 seconds on the player's own clock per undo, in Ranked modes only | §6 |
| Visual style | App: modern and dark. Art inside it: dark casino classic | §6 |
| Match rewards | A loss pays less than a win and never takes coins. Forfeits, a loss or draw with under 10 moves, and aborted matches get nothing | §10 |
| Coins for friend matches | Development server only; XP only in production | §10 |
| Daily login reward | 7-day cycle, claimed with a tap, a missed day restarts, days in UTC | §9 |
| Cosmetics in v1 | Card faces, card backs and tables for coins; looks only. The 5 backs and 5 tables of the design replace the older ones | §10 |
| Time limit mode | 2 minutes, unrated, no power-ups, free undo; against a friend or alone | §7 |
| Best of 3 with a friend | Unrated, 10 minutes per game, 10 seconds between games | §7 |
| Draws in Best of 3 | Count for nobody; never more than 3 games; equal wins is a draw | §7 |
| Introduction | Short and always skippable, before the first race | §13 |
| Rating names | Bronze to Grandmaster, by rating | §8 |
| Moving a card back from a foundation | By tap and by drag; if both are not possible, by drag | §6 |
| Auto-complete | A button, never by itself | §6 |
| Live opponent view | Foundation total and face-down cards per column only, about once a second | §6 |
| SoliClash design | The whole app follows it. This replaces the outcome of "Visual style" above | §6 |
| Rematch | In every mode against another person except ranked ones; the other player must accept; 60 seconds (placeholder) | §7 |
| Rewards for a rematch | Like any other friend match | §10 |
| Playing without an account | Yes, as a guest with a hidden account; adding Apple keeps everything | §13 |
| Ways to sign in | Sign in with Apple only, for now | §13 |
| Online server before the launch | For us and invited friends; placeholder values; balances may be reset | §15 |
| "Best of 3" poster without ranked matches | Starts Best of 3 against a friend, tagged "Friendly" | §7 |
| New packages | App: `@supabase/supabase-js`, `expo-secure-store`, `expo-apple-authentication`. Server: our own `@solitaire-clash/db` | §3 |
| Settings, Stats, How to play and daily login reward | Reached by a "More" row in the player profile | §6 |

---

## 17. Build order

1. `/packages/shared`: rules engine, seeded RNG, types, network contract — with tests
2. Single-player playable on device (feel, animations, sound)
3. Solver + deal pool
4. Server-validated 1v1 via friend invite link, with live opponent view
5. Auth, profiles, Glicko-2, placement, public matchmaking queue
6. Ghost matches + onboarding flow
7. Best of 3, Casual, Daily challenge, Time limit mode
8. Economy core: wallets/ledger, coins & gems, quests, XP/levels, streaks, stats
9. Arcade: power-ups, power-up store, coin tables, power-up events
10. Leagues with weekly promotion, rank badges, titles, seasons, battle pass, chests (timer)
11. Arena, Puzzle Rush, Royale, Team duos, skill stats
12. Closed TestFlight beta → App Store submission
