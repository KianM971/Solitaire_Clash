import { memo } from "react";
import { Image, StyleSheet, View } from "react-native";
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
    >
      <Image
        source={require("../../../assets/club/grain.png")}
        resizeMode="repeat"
        style={{ width: "100%", height: "100%", opacity: 0.35 }}
      />
      <View
        style={{
          ...StyleSheet.absoluteFill,
          backgroundImage:
            "linear-gradient(to bottom,#0c161cf2,#101b21c7 10%,#10292c73 20%,transparent 34%)",
        }}
      />
    </View>
  );
});
