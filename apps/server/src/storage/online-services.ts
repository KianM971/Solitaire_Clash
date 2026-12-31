import type { Database } from "@solitaire-clash/db";
import { createEconomy, createLedger } from "../economy/index.ts";
import { loadOnlineEconomyConfig } from "../economy/online-config.ts";
import type { Authenticate, MatchServices } from "../match/services.ts";
import { createPostgresDeals } from "./deals.ts";
import { createPostgresEconomyStore } from "./economy-store.ts";
import { PostgresMatchStore } from "./match-store.ts";

/**
 * Everything the online server needs, for `createGameServer`. The player ids from `authenticate`
 * must be those of players who have a profile. Call this once: changes to an account are only
 * reported to rooms that share its economy.
 */
export function createOnlineServices(db: Database, authenticate: Authenticate): MatchServices {
  const ledger = createLedger({ store: createPostgresEconomyStore(db) });
  return {
    deals: createPostgresDeals(db),
    authenticate,
    store: new PostgresMatchStore(db),
    economy: createEconomy(loadOnlineEconomyConfig(), ledger),
  };
}
