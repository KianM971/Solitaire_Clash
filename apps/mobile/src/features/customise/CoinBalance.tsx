import { useAccount } from "../../lib/accountHooks";
import { CoinAmount } from "../../ui/CoinAmount";
import type { type } from "../../ui/theme";

/** The player's coins, as the server last sent them. Nothing until the account is known. */
export function CoinBalance({ size }: { size?: keyof typeof type }) {
  const coins = useAccount((state) => state.account?.balances.coins ?? null);
  return coins === null ? null : <CoinAmount amount={coins} size={size} />;
}
