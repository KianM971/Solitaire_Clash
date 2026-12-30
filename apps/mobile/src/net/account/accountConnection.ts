import type { AccountClientMessages, AccountServerMessages } from "@solitaire-clash/shared";

/** One message from the server, with its name. */
export type AccountMessage = {
  [K in keyof AccountServerMessages]: {
    readonly name: K;
    readonly payload: AccountServerMessages[K];
  };
}[keyof AccountServerMessages];

/** Neither is called before `OpenAccount` has returned, nor after `close()`. */
export interface AccountListener {
  message(message: AccountMessage): void;
  /** Never got in, or the connection was lost. Called once. Open a new one to come back. */
  closed(): void;
}

/**
 * The player's connection to the account room, for one stay in it. It does not come back by itself:
 * the server keeps nothing for a lost connection, so the app opens a new one (see lib/account.ts).
 */
export interface AccountConnection {
  /** Lost if the room is not joined yet. The server's first `account` says that it is. */
  send<K extends keyof AccountClientMessages>(name: K, payload: AccountClientMessages[K]): void;
  close(): void;
}

export type OpenAccount = (listener: AccountListener) => AccountConnection;

/** Test and dev controls that only the fake server offers. */
export interface AccountDevHooks {
  /** Cuts the connection, and refuses new ones for this long. */
  goOffline(durationMs: number): void;
  /** Every answer takes this long from now on. */
  setLatency(latencyMs: number): void;
  /** Does what the next request asks for, but the connection is lost before the answer. */
  loseNextAnswer(): void;
  /** Answers the next request with the error `internal`. */
  failNext(): void;
  /** Sets the coins of everyone who is connected. */
  setCoins(coins: number): void;
}
