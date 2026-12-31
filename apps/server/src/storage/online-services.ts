import type { Database } from "@solitaire-clash/db";
import { createEconomy, createLedger } from "../economy/index.ts";
import { loadOnlineEconomyConfig } from "../economy/online-config.ts";
import type { MatchServices } from "../match/services.ts";
import { Accounts, type AccountsOptions, type AuthProvider } from "../players/accounts.ts";
import { createSupabaseAuth, type SupabaseSettings } from "../players/supabase-auth.ts";
import { createPostgresDeals } from "./deals.ts";
import { createPostgresEconomyStore } from "./economy-store.ts";
import { PostgresMatchStore } from "./match-store.ts";
import { createPostgresProfiles } from "./profile-store.ts";

/**
 * Everything the online server needs, for `createGameServer`. The database must be the one of the
 * same Supabase project. Call this once: changes to an account are only reported to rooms that
 * share its services. Throws if a setting is missing or malformed, without quoting it.
 */
export function createOnlineServices(db: Database, supabase: SupabaseSettings): MatchServices {
  return createDatabaseServices(db, createSupabaseAuth(supabase));
}

/** The same with any login, for tests. */
export function createDatabaseServices(
  db: Database,
  auth: AuthProvider,
  waits: Pick<AccountsOptions, "databaseWaitMs" | "saveWaitMs"> = {},
): MatchServices {
  const ledger = createLedger({ store: createPostgresEconomyStore(db) });
  return {
    deals: createPostgresDeals(db),
    accounts: new Accounts({ auth, profiles: createPostgresProfiles(db), ...waits }),
    store: new PostgresMatchStore(db),
    economy: createEconomy(loadOnlineEconomyConfig(), ledger),
  };
}
