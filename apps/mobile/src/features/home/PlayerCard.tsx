import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useAccount } from "../../lib/accountHooks";
import { PressableScale } from "../../ui/PressableScale";
import { canClaim } from "../rewards/daily";
import type { Portrait } from "./club";

const room = require("../../../assets/club/room-jack.png");
const chest = require("../../../assets/club/chest.png");

interface PlayerCardProps {
  onRooms: () => void;
  avatar: Portrait;
  onAvatar: () => void;
  onMenu: () => void;
  onClose: () => void;
}

/** Home has no server rating or room progression yet.  */
export function PlayerCard({ onRooms, avatar, onAvatar, onMenu, onClose }: PlayerCardProps) {
  const rewardReady = useAccount(canClaim);
  return (
    <Animated.View entering={FadeInDown.duration(290)} style={styles.card}>
      <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.content}>
        <Text style={styles.heading} accessibilityRole="header" maxFontSizeMultiplier={1.4}>
          Player profile
        </Text>
        <PressableScale
          accessibilityLabel="Close profile"
          onPress={onClose}
          outerStyle={styles.close}
        >
          <Text allowFontScaling={false} style={styles.cross}>
            ×
          </Text>
        </PressableScale>

        <View style={styles.member}>
          <Image source={avatar.source} style={styles.face} />
          <View style={styles.details} accessible accessibilityLabel="Best of 3 rating: none yet">
            <Text style={styles.caption} maxFontSizeMultiplier={1.4}>
              Best of 3 rating
            </Text>
            <Text style={styles.streak} maxFontSizeMultiplier={1.4}>
              —
            </Text>
          </View>
        </View>
        <Row label="Change avatar" icon={avatar.source} onPress={onAvatar} />
        <Row label="View rooms" icon={room} detail="Club Room" onPress={onRooms} />
        <Row
          label="More"
          icon={chest}
          detail={rewardReady ? "Reward ready" : "Rewards, settings"}
          hint="Settings, stats, how to play and the daily reward"
          onPress={onMenu}
        />
      </ScrollView>
    </Animated.View>
  );
}

function Row({
  label,
  detail,
  hint,
  icon,
  onPress,
}: {
  label: string;
  detail?: string;
  hint?: string;
  icon: number;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityHint={hint}
      onPress={onPress}
      style={styles.row}
    >
      <Image source={icon} style={styles.art} />
      <Text style={styles.label} maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
      {detail && (
        <Text style={styles.note} maxFontSizeMultiplier={1.3}>
          {detail}
        </Text>
      )}
      <View style={styles.arrow} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    maxWidth: 380,
    maxHeight: "100%",
    backgroundColor: "#faead2",
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#3b2023",
    boxShadow: "0 6px #b58b6a, 0 9px #251015",
  },
  content: { paddingTop: 24, paddingHorizontal: 21, paddingBottom: 10 },
  heading: {
    color: "#54212b",
    fontFamily: "LilitaOne",
    fontSize: 27,
    marginRight: 36,
    marginBottom: 17,
  },
  close: {
    position: "absolute",
    right: 9,
    top: 10,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  cross: { color: "#6b2631", fontWeight: "600", fontSize: 32 },
  member: {
    flexDirection: "row",
    backgroundColor: "#123e39",
    borderRadius: 15,
    padding: 17,
    alignItems: "center",
    gap: 13,
    marginBottom: 10,
  },
  face: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: "#f9e8d4",
    borderWidth: 3,
    borderColor: "#e7b65f",
  },
  details: { flex: 1 },
  caption: { fontFamily: "FredokaMedium", fontSize: 16, color: "#fff0d6" },
  streak: { fontFamily: "LilitaOne", fontSize: 33, color: "#f5c46e" },
  row: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: "#d5bba0",
  },
  art: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#ecd2ad",
    borderWidth: 1,
    borderColor: "#ad8b75",
  },
  label: { flex: 1, fontFamily: "FredokaSemiBold", fontSize: 18, color: "#32202a" },
  note: {
    fontFamily: "FredokaMedium",
    fontSize: 14,
    color: "#745442",
    maxWidth: 88,
    textAlign: "right",
  },
  arrow: {
    width: 9,
    height: 9,
    marginRight: 4,
    transform: [{ rotate: "45deg" }],
    borderColor: "#763041",
    borderTopWidth: 2,
    borderRightWidth: 2,
  },
});
