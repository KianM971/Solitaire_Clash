import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSoloStats } from "../../lib/settingsStorage";
import { PressableScale } from "../../ui/PressableScale";
import { DailyRing } from "../rewards/DailyRing";
import { type Portrait, portraits } from "./club";

const room = require("../../../assets/club/room-jack.png");

interface PlayerCardProps {
  openRoom: boolean;
  avatar: Portrait;
  onAvatar: (portrait: Portrait) => void;
  onClose: () => void;
}

/** Home has no server rating or room progression yet. Show the real Solo record instead. */
export function PlayerCard({ openRoom, avatar, onAvatar, onClose }: PlayerCardProps) {
  const router = useRouter();
  const stats = useSoloStats();
  const [page, setPage] = useState<"profile" | "avatars" | "room">(openRoom ? "room" : "profile");
  const visit = (path: "/stats" | "/menu" | "/rewards") => {
    onClose();
    router.push(path);
  };

  return (
    <Animated.View entering={FadeInDown.duration(290)} style={styles.card}>
      <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.content}>
        <Text style={styles.heading} accessibilityRole="header" maxFontSizeMultiplier={1.4}>
          {page === "room" ? "Club Room" : page === "avatars" ? "Change avatar" : "Player profile"}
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
        {page === "profile" && (
          <>
            <View style={styles.member}>
              <Image source={avatar.source} style={styles.face} />
              <View style={styles.details}>
                <Text style={styles.caption}>Solo win streak</Text>
                <Text style={styles.streak}>{stats.streak}</Text>
                <Text style={styles.caption}>Best streak · {stats.bestStreak}</Text>
              </View>
            </View>
            <Row label="Change avatar" icon={avatar.source} onPress={() => setPage("avatars")} />
            <Row
              label="View rooms"
              icon={room}
              detail="Club Room"
              onPress={() => setPage("room")}
            />
            <Row
              label="Stats and ranks"
              icon={require("../../../assets/club/shield.png")}
              onPress={() => visit("/stats")}
            />
            <View style={styles.footer}>
              <PressableScale
                onPress={() => visit("/menu")}
                accessibilityLabel="Menu, settings and how to play"
                outerStyle={styles.details}
              >
                <Text style={styles.menu}>Menu</Text>
              </PressableScale>
              <View style={styles.reward}>
                <DailyRing onPress={() => visit("/rewards")} />
              </View>
            </View>
          </>
        )}
        {page === "avatars" && (
          <View style={styles.gallery}>
            {portraits.map((portrait) => (
              <PressableScale
                key={portrait.label}
                accessibilityLabel={portrait.label}
                accessibilityState={{ selected: avatar === portrait }}
                onPress={() => {
                  onAvatar(portrait);
                  setPage("profile");
                }}
                outerStyle={styles.option}
              >
                <Image
                  source={portrait.source}
                  style={[styles.thumbnail, avatar === portrait && styles.chosen]}
                />
              </PressableScale>
            ))}
          </View>
        )}
        {page === "room" && (
          <>
            <Image source={room} style={styles.room} />
            <Row
              label="Stats and ranks"
              icon={require("../../../assets/club/shield.png")}
              onPress={() => visit("/stats")}
            />
          </>
        )}
      </ScrollView>
    </Animated.View>
  );
}

function Row({
  label,
  detail,
  icon,
  onPress,
}: {
  label: string;
  detail?: string;
  icon: number;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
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
  note: { fontFamily: "FredokaMedium", fontSize: 14, color: "#745442" },
  arrow: {
    width: 9,
    height: 9,
    marginRight: 4,
    transform: [{ rotate: "45deg" }],
    borderColor: "#763041",
    borderTopWidth: 2,
    borderRightWidth: 2,
  },
  footer: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10, marginBottom: 6 },
  menu: {
    color: "#fff3dd",
    fontSize: 20,
    fontFamily: "LilitaOne",
    textAlign: "center",
    backgroundColor: "#ad293c",
    borderRadius: 14,
    paddingVertical: 12,
    overflow: "hidden",
  },
  reward: { backgroundColor: "#123e39", borderRadius: 22 },
  gallery: { flexDirection: "row", flexWrap: "wrap", rowGap: 12, paddingBottom: 14 },
  option: { width: "33.33%", alignItems: "center" },
  thumbnail: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#ecd2ad",
    borderWidth: 2,
    borderColor: "#ad8b75",
  },
  chosen: { borderWidth: 4, borderColor: "#ad293c" },
  room: { width: "100%", height: undefined, aspectRatio: 390 / 270, borderRadius: 15 },
});
