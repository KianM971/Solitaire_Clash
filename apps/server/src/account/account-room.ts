import { type Client, logger, Room } from "@colyseus/core";
import type { AccountClientMessages, AccountServerMessages } from "@solitaire-clash/shared";
import { EconomyError, type EconomyErrorCode } from "../economy/index.ts";
import type { MatchConfig } from "../match/config.ts";
import { checkLogin, type MatchServices, type PlayerIdentity } from "../match/services.ts";
import { parseBuyProduct, parseEquip } from "./requests.ts";

type RefusalReason = AccountServerMessages["accountError"]["reason"];

/** The economy errors that a client can cause. Any other error is a problem of the server. */
const REFUSALS: Readonly<Partial<Record<EconomyErrorCode, RefusalReason>>> = {
  insufficientFunds: "insufficientFunds",
  alreadyOwned: "alreadyOwned",
  notOwned: "notOwned",
  notFound: "notFound",
  // A purchase id that was used for another product: there is no such purchase to repeat.
  conflict: "notFound",
};

/**
 * The room for everything outside a match: coins, the daily reward, the shop. Each player gets a
 * room of their own, and one for each device. There is nothing to come back to after a lost
 * connection, because the app simply creates a new room.
 *
 * Like in the match room, everything goes through messages and handlers return nothing.
 */
export function createAccountRoom(
  { authenticate, economy }: Pick<MatchServices, "authenticate" | "economy">,
  { maxMessagesPerSecond }: Pick<MatchConfig, "maxMessagesPerSecond">,
) {
  return class AccountRoom extends Room {
    #stopWatching = () => {};
    #updates: Promise<void> = Promise.resolve();

    static override onAuth(token: string | undefined): Promise<PlayerIdentity> {
      return checkLogin(authenticate, token);
    }

    override onCreate(): void {
      this.maxClients = 1;
      this.maxMessagesPerSecond = maxMessagesPerSecond;
      void this.setPrivate();

      this.onMessage("getAccount", (client) => {
        this.#sendAccount(client, () => this.#refuse(client, "getAccount", "internal"));
      });
      this.onMessage("claimDaily", (client) => {
        void this.#claimDaily(client);
      });
      this.onMessage("buyProduct", (client, payload: unknown) => {
        void this.#buyProduct(client, payload);
      });
      this.onMessage("equip", (client, payload: unknown) => {
        void this.#equip(client, payload);
      });
      // `setDisplayName` and `deleteAccount` do nothing yet: there are no real accounts.
      // Anything else is ignored. Without this, Colyseus would disconnect the client.
      this.onMessage("*", () => {});
    }

    override onJoin(client: Client): void {
      // Nobody else may ever join, not even while the room is closing.
      void this.lock();
      const { playerId } = client.auth as PlayerIdentity;
      // Also hears about changes made elsewhere, such as the reward for a match.
      this.#stopWatching = economy.watchAccount(playerId, () => this.#sendAccount(client));
      this.#sendAccount(client);
    }

    override onDispose(): void {
      this.#stopWatching();
    }

    /** One at a time, so that an older account never arrives after a newer one. */
    #sendAccount(client: Client, onFailure = () => {}): void {
      const { playerId, displayName } = client.auth as PlayerIdentity;
      this.#updates = this.#updates
        .then(async () => {
          // Read once, so that the daily reward belongs to the time that is sent with it.
          const serverTime = Date.now();
          const [{ balances, items }, equipped, daily] = await Promise.all([
            economy.getAccount(playerId),
            economy.getEquipped(playerId),
            economy.getDailyReward(playerId, serverTime),
          ]);
          this.#send(client, "account", {
            serverTime,
            // The only login so far is the guest login for development, and its names are fixed.
            profile: { playerId, displayName, isGuest: true, canChangeName: false },
            balances,
            items,
            equipped,
            daily,
            shop: economy.shop,
          });
        })
        .catch((error: unknown) => {
          logger.error("Could not send an account", error);
          onFailure();
        });
    }

    /** Does not send the new `account`, because that follows every change by itself. */
    async #claimDaily(client: Client): Promise<void> {
      const { playerId } = client.auth as PlayerIdentity;
      try {
        const claim = await economy.claimDailyReward(playerId, Date.now());
        if (claim.status === "claimed") this.#send(client, "economyEvent", claim.result.event);
        else this.#refuse(client, "claimDaily", "notClaimable");
      } catch (error) {
        logger.error("Could not claim a daily reward", error);
        this.#refuse(client, "claimDaily", "internal");
      }
    }

    async #buyProduct(client: Client, payload: unknown): Promise<void> {
      const { playerId } = client.auth as PlayerIdentity;
      const request = parseBuyProduct(payload);
      if (request === null) return this.#refuse(client, "buyProduct", "notFound");
      try {
        const { event, isNew } = await economy.buyCosmetic({ playerId, ...request });
        this.#send(client, "economyEvent", event);
        // A new purchase is a change, so its `account` follows by itself. A repeated one is not.
        if (!isNew) this.#sendAccount(client);
      } catch (error) {
        this.#refuseAfter(client, "buyProduct", error);
      }
    }

    /** Like for a claim, the new `account` follows by itself. */
    async #equip(client: Client, payload: unknown): Promise<void> {
      const { playerId } = client.auth as PlayerIdentity;
      const request = parseEquip(payload);
      if (request === null) return this.#refuse(client, "equip", "notFound");
      try {
        await economy.equipCosmetic({ playerId, ...request });
      } catch (error) {
        this.#refuseAfter(client, "equip", error);
      }
    }

    /** Logs only what the client did not cause. */
    #refuseAfter(client: Client, request: "buyProduct" | "equip", error: unknown): void {
      const reason = error instanceof EconomyError ? REFUSALS[error.code] : undefined;
      if (reason === undefined) logger.error(`Could not handle ${request}`, error);
      this.#refuse(client, request, reason ?? "internal");
    }

    #refuse(client: Client, request: keyof AccountClientMessages, reason: RefusalReason): void {
      this.#send(client, "accountError", { request, reason });
    }

    /** The only way messages leave this room. */
    #send<T extends keyof AccountServerMessages>(
      client: Client,
      type: T,
      message: AccountServerMessages[T],
    ): void {
      client.send(type, message);
    }
  };
}
