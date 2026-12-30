import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { accountDevHooks } from "../../net/connect";
import { Button } from "../../ui/Button";

/** Fake-server controls for development builds only. Renders nothing in release builds. */
export function AccountDevPanel() {
  const [open, setOpen] = useState(false);
  const dev = __DEV__ ? accountDevHooks() : null;
  if (dev === null) return null;

  const actions: [string, () => void][] = [
    ["Dev: offline for 15 s", () => dev.goOffline(15_000)],
    ["Dev: lose the next answer", () => dev.loseNextAnswer()],
    ["Dev: next request fails", () => dev.failNext()],
    ["Dev: answers take 4 s", () => dev.setLatency(4000)],
    ["Dev: answers are fast", () => dev.setLatency(120)],
    ["Dev: 120 coins", () => dev.setCoins(120)],
    ["Dev: 5000 coins", () => dev.setCoins(5000)],
  ];
  return (
    <View style={styles.panel}>
      <Button
        label={open ? "Hide dev tools" : "Dev tools"}
        kind="plain"
        onPress={() => setOpen(!open)}
      />
      {open && actions.map(([label, run]) => <Button key={label} label={label} onPress={run} />)}
    </View>
  );
}

const styles = StyleSheet.create({ panel: { gap: 8 } });
