import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { useEquipped } from "../../lib/cosmeticsStorage";
import { tableLook } from "./looks";

/** Fills its parent with the player's table, or with the one given. */
export const TableBackground = memo(function TableBackground({ itemId }: { itemId?: string }) {
  const equipped = useEquipped("table");
  const look = tableLook(itemId ?? equipped);
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: look.color, backgroundImage: look.shade, pointerEvents: "none" },
      ]}
    />
  );
});
