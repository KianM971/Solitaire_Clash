import { View } from "react-native";
import type { DailyDevHooks } from "../../net/account/fakeAccount";
import { accountDevHooks } from "../../net/connect";
import { Button } from "../../ui/Button";
import { AccountDevPanel } from "../customise/AccountDevPanel";

/** Fake-server controls for development builds only. Renders nothing in release builds. */
export function RewardsDevPanel() {
  // The fake server is the only one with dev controls, and it has these too.
  const dev = __DEV__ ? (accountDevHooks() as DailyDevHooks | null) : null;
  if (dev === null) return null;

  const actions: [string, () => void][] = [
    ["Dev: next day", () => dev.skipDays(1)],
    ["Dev: miss a day", () => dev.skipDays(2)],
    ["Dev: new day in 10 s", () => dev.skipToNextDay(10_000)],
    ["Dev: day 7", () => dev.setDailyDay(7)],
  ];
  return (
    <View>
      {actions.map(([label, run]) => (
        <Button key={label} label={label} kind="plain" onPress={run} />
      ))}
      <AccountDevPanel />
    </View>
  );
}
