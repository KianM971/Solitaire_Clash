/** DEVELOPMENT ONLY. Everything here refuses to run in production. */
import { randomInt } from "node:crypto";
import { parsePlayerName, type Seed } from "@solitaire-clash/shared";
import { loadDevEconomyConfig } from "../economy/dev-config.ts";
import { createEconomy, createLedger, createMemoryStore, type Economy } from "../economy/index.ts";
import { Accounts, type AuthProvider } from "../players/accounts.ts";
import { MemoryProfileStore } from "../players/memory-profiles.ts";
import { type Deal, type DealSource, type MatchServices, MemoryMatchStore } from "./services.ts";

/**
 * DEVELOPMENT ONLY: artificial seeds that anyone can guess. Each can be won, but the solver has not
 * checked them. Real deals come from the verified pool.
 */
const DEV_ONLY_SEEDS: readonly Seed[] = [2, 3, 4, 5, 6, 7, 8].map((number) =>
  number.toString(16).padStart(64, "0"),
);

export function createDevServices(): MatchServices {
  return {
    deals: createDevDeals(),
    accounts: createDevAccounts(),
    store: new MemoryMatchStore(),
    economy: createDevEconomy(),
  };
}

/** Placeholder prices and rewards. All balances are lost when the server stops. */
export function createDevEconomy(): Economy {
  return createEconomy(loadDevEconomyConfig(), createLedger({ store: createMemoryStore() }));
}

export function createDevDeals(seeds: readonly Seed[] = DEV_ONLY_SEEDS): DealSource {
  refuseInProduction();
  return {
    async take(excludedDealIds) {
      const unused = seeds
        .map((seed, index) => ({ dealId: `dev-${index}`, seed }))
        .filter(({ dealId }) => !excludedDealIds.includes(dealId));
      if (unused.length === 0) throw new Error("No unused deal left");
      return unused[randomInt(unused.length)] as Deal;
    },
  };
}

/**
 * Accepts the token "guest:<name>" without any check, so anyone can be anyone. The name is the
 * player's first one, and like online they can change it once. A guest who deleted the account
 * cannot come back with the same token until the server restarts, because online that is impossible.
 */
export function createDevAccounts(): Accounts {
  refuseInProduction();
  const profiles = new MemoryProfileStore((playerId) => {
    const name = playerId.replace("guest-", "");
    // The app allows one or two letters here, which is too short for a player's name.
    return parsePlayerName(name) ?? `Player-${name}`;
  });
  const auth: AuthProvider = {
    async checkToken(token) {
      const name = /^guest:([A-Za-z0-9_-]{1,20})$/.exec(String(token))?.[1];
      return name === undefined
        ? { ok: false, reason: "invalidToken" }
        : { ok: true, playerId: `guest-${name}`, isGuest: true };
    },
    deleteUser: (playerId) => profiles.delete(playerId),
  };
  return new Accounts({ auth, profiles });
}

function refuseInProduction(): void {
  if (process.env.NODE_ENV === "production") throw new Error("Development only");
}
