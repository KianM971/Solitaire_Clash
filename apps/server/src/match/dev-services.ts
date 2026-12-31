/** DEVELOPMENT ONLY. Everything here refuses to run in production. */
import { randomInt } from "node:crypto";
import type { Seed } from "@solitaire-clash/shared";
import { loadDevEconomyConfig } from "../economy/dev-config.ts";
import { createEconomy, createLedger, createMemoryStore, type Economy } from "../economy/index.ts";
import {
  type Authenticate,
  type Deal,
  type DealSource,
  type MatchServices,
  MemoryMatchStore,
} from "./services.ts";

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
    authenticate: createDevGuestLogin(),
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

/** Accepts the token "guest:<name>" without any check, so anyone can be anyone. */
export function createDevGuestLogin(): Authenticate {
  refuseInProduction();
  return async (token) => {
    const name = /^guest:([A-Za-z0-9_-]{1,20})$/.exec(token)?.[1];
    return name === undefined
      ? null
      : { playerId: `guest-${name}`, displayName: name, title: null };
  };
}

function refuseInProduction(): void {
  if (process.env.NODE_ENV === "production") throw new Error("Development only");
}
