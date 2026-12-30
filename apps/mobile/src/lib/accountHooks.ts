import { useEffect } from "react";
import { AppState } from "react-native";
import { useStore } from "zustand";
import { openAccount } from "../net/connect";
import { keepGuestName, onGuestNameChange } from "../net/guestLogin";
import { type AccountState, createAccountStore } from "./account";
import { setEquipped } from "./cosmeticsStorage";
import { phoneStorage } from "./settingsStorage";

keepGuestName(phoneStorage);

/** The one account of the app, for its actions: `account.claimDaily()`, `account.serverNow()`, … */
export const account = createAccountStore({
  open: openAccount,
  storage: phoneStorage,
  showEquipped: setEquipped,
});

onGuestNameChange(account.switchPlayer);
// iOS cuts connections in the background, sometimes without telling anyone.
AppState.addEventListener("change", (status) => {
  if (status === "active") account.refresh();
});

/**
 * A part of the account state. The first screen that uses this opens the connection. Return
 * something that is in the state already, not a new object, or the screen renders forever.
 */
export function useAccount<T>(select: (state: AccountState) => T): T {
  useEffect(() => account.start(), []);
  return useStore(account.state, select);
}
