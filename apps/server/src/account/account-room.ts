import { type Client, logger, Room } from "@colyseus/core";
import {
  type AccountClientMessages,
  type AccountServerMessages,
  DEFAULT_COSMETICS,
} from "@solitaire-clash/shared";
import type { MatchConfig } from "../match/config.ts";
import { checkLogin, type MatchServices, type PlayerIdentity } from "../match/services.ts";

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
      // Nothing can be bought or equipped yet.
      this.onMessage("buyProduct", (client) => {
        this.#refuse(client, "buyProduct", "notFound");
      });
      this.onMessage("equip", (client) => {
        this.#refuse(client, "equip", "notFound");
      });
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
      const { playerId } = client.auth as PlayerIdentity;
      this.#updates = this.#updates
        .then(async () => {
          // Read once, so that the daily reward belongs to the time that is sent with it.
          const serverTime = Date.now();
          const [{ balances, items }, daily] = await Promise.all([
            economy.getAccount(playerId),
            economy.getDailyReward(playerId, serverTime),
          ]);
          this.#send(client, "account", {
            serverTime,
            balances,
            items,
            equipped: DEFAULT_COSMETICS,
            daily,
            shop: [],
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

    #refuse(
      client: Client,
      request: keyof AccountClientMessages,
      reason: AccountServerMessages["accountError"]["reason"],
    ): void {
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
