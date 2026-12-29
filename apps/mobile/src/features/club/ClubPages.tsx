import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { account, useAccount } from "../../lib/accountHooks";
import { Button } from "../../ui/Button";
import { PressableScale } from "../../ui/PressableScale";
import { colors, type } from "../../ui/theme";
import type { Portrait } from "../home/club";
import type { StageLayout } from "../home/stage";
import { Wallet } from "../home/TopBar";
import { Daily } from "../rewards/RewardsScreen";
import { type ClubPage, previousPage } from "./pages";
import { Shop } from "./Shop";
import { Vault } from "./Vault";

interface Props {
  page: Exclude<ClubPage, "Play">;
  open: (page: ClubPage) => void;
  avatar: Portrait;
  onAvatar: (portrait: Portrait) => void;
  layout: StageLayout;
}

export function ClubPages({ page, open, layout, avatar, onAvatar }: Props) {
  const parent = previousPage(page);
  const sub = parent !== "Play";
  const back = () => open(parent);
  return (
    <View
      style={[styles.page, { paddingTop: layout.header, marginBottom: layout.nav }]}
      onAccessibilityEscape={back}
    >
      <Image
        source={
          page === "Shop"
            ? require("../../../assets/club/shop-wall.png")
            : require("../../../assets/club/wall.png")
        }
        style={styles.full}
        resizeMode="stretch"
      />
      <View style={styles.header}>
        {sub && (
          <PressableScale accessibilityLabel="Back" onPress={back} style={styles.back}>
            <Text style={styles.arrow} allowFontScaling={false}>
              ‹
            </Text>
          </PressableScale>
        )}
        <Text
          style={styles.heading}
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {page[0]?.toUpperCase() + page.slice(1)}
        </Text>
        <Wallet onShop={open} />
      </View>
      <ScrollView key={page} contentContainerStyle={styles.body} alwaysBounceVertical={false}>
        <Animated.View entering={FadeInDown.duration(230)} style={styles.stack}>
          {page === "Vault" ? (
            <Vault avatar={avatar} onAvatar={onAvatar} />
          ) : page === "Social" ? (
            <Social avatar={avatar} />
          ) : page === "Quests" ? (
            <Quests open={open} />
          ) : page === "Daily" ? (
            <DailyDeal />
          ) : (
            <Shop page={page} open={open} />
          )}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

function Quests({ open }: Pick<Props, "open">) {
  const router = useRouter();
  const daily = useAccount((state) => state.account?.daily);
  useEffect(() => {
    account.refresh();
    return () => account.dismissResults();
  }, []);
  return (
    <>
      <PressableScale onPress={() => open("Daily")} style={[styles.paper, styles.row]}>
        <Image source={require("../../../assets/club/deal.png")} style={styles.deal} />
        <View style={styles.flex}>
          <Text style={styles.title}>Today’s Royal Deal</Text>
          <Text style={styles.detail}>See the daily challenge preview</Text>
        </View>
        <Text style={styles.arrow}>›</Text>
      </PressableScale>
      <View style={styles.frame}>
        <Text style={styles.heading}>Daily rewards</Text>
        {daily ? (
          <Daily daily={daily} />
        ) : (
          <Button label="Check rewards" onPress={() => router.push("/rewards")} />
        )}
      </View>
      <View style={[styles.paper, styles.row]}>
        <Image style={styles.chest} source={require("../../../assets/club/chest.png")} />
        <View style={styles.flex}>
          <Text style={styles.title}>Royal chest</Text>
          <Text style={styles.detail}>Daily quests and chests are coming soon.</Text>
        </View>
      </View>
      <Button label="All rewards" onPress={() => router.push("/rewards")} />
    </>
  );
}

function DailyDeal() {
  const date = new Date();
  const router = useRouter();
  const days = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return (
    <>
      <View style={styles.daily}>
        <Image source={require("../../../assets/club/daily-stage.png")} style={styles.full} />
        <Image
          source={require("../../../assets/club/spades.png")}
          style={styles.host}
          resizeMode="contain"
        />
        <Image
          source={require("../../../assets/club/daily-table.png")}
          style={styles.desk}
          resizeMode="stretch"
        />
        <Image source={require("../../../assets/club/deal.png")} style={styles.dailyCard} />
      </View>
      <View style={styles.paper}>
        <Text style={styles.title}>Today’s Royal Deal</Text>
        <Text style={styles.detail}>
          {date.toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            timeZone: "UTC",
          })}
        </Text>
        <View style={styles.rule} />
        <Text style={styles.detail}>
          Daily standings are coming soon. Practice a solo deal while you wait.
        </Text>
      </View>
      <View style={styles.paper}>
        <Text style={styles.title}>
          {date.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })} trophy
        </Text>
        <View style={styles.calendar}>
          {Array.from({ length: days }, (_, i) => i + 1).map((day) => (
            <Text key={day} style={[styles.day, day === date.getUTCDate() && styles.today]}>
              {day}
            </Text>
          ))}
        </View>
      </View>
      <Button label="Practice solo" kind="primary" onPress={() => router.push("/play")} />
    </>
  );
}

function Social({ avatar }: Pick<Props, "avatar">) {
  const router = useRouter();
  const [inbound, setInbound] = useState(true);
  const invite = (format: "single" | "timeLimit") =>
    router.push({ pathname: "/invite", params: { format } });
  return (
    <>
      <View style={styles.paper}>
        <Text style={styles.title}>This week</Text>
        <View style={styles.row}>
          <Text style={[styles.detail, styles.flex]}>Player</Text>
          <Text style={styles.detail}>Lead</Text>
          <Text style={styles.detail}>Wins</Text>
        </View>
        <View style={[styles.row, styles.me]}>
          <Image source={avatar.source} style={styles.face} />
          <Text style={[styles.title, styles.flex]}>You</Text>
          <Text style={styles.detail}>—　　 —</Text>
        </View>
        <Text style={styles.detail}>Weekly standings are coming soon.</Text>
      </View>
      <View style={styles.paper}>
        <Text style={styles.title}>Invites</Text>
        <View style={styles.switch}>
          {["Inbound", "Outbound"].map((label) => {
            const active = (label === "Inbound") === inbound;
            return (
              <PressableScale
                key={label}
                outerStyle={styles.flex}
                onPress={() => setInbound(label === "Inbound")}
                accessibilityState={{ selected: active }}
                style={[styles.option, active && styles.today]}
              >
                <Text style={[styles.detail, !active && { color: colors.text }]}>{label}</Text>
              </PressableScale>
            );
          })}
        </View>
        <Text style={styles.detail}>
          {inbound
            ? "Open a friend’s link or paste their invite code."
            : "Choose a format and share the invite with your friend."}
        </Text>
        {inbound ? (
          <Button label="Enter invite code" kind="primary" onPress={() => invite("single")} />
        ) : (
          <>
            <Button label="1v1" kind="primary" onPress={() => invite("single")} />
            <Button label="Speed round" kind="primary" onPress={() => invite("timeLimit")} />
          </>
        )}
      </View>
      {inbound && <Button label="Invite a friend" onPress={() => setInbound(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  full: { position: "absolute", width: "100%", height: "100%", top: 0, left: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 15,
    gap: 9,
    paddingBottom: 10,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 3px #bc9778",
  },
  arrow: { fontSize: 34, color: "#401d25", lineHeight: 36, fontWeight: "700" },
  heading: { ...type.title, color: colors.text, flexShrink: 1, marginRight: "auto", fontSize: 30 },
  body: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 52, flexGrow: 1 },
  stack: { gap: 18, flexGrow: 1 },
  paper: {
    backgroundColor: "#f9e8d4",
    borderRadius: 24,
    borderColor: "#a87a3c",
    borderWidth: 2,
    padding: 16,
    gap: 12,
    boxShadow: "0 5px #c9ae8c,0 12px 20px #0004",
  },
  frame: {
    backgroundImage: "linear-gradient(to bottom,#8c542d,#44231a)",
    borderWidth: 2,
    borderColor: "#c48a4e",
    borderRadius: 24,
    padding: 12,
    gap: 12,
  },
  title: { ...type.title, color: "#291c24", fontSize: 23 },
  detail: { ...type.body, color: "#594039" },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  deal: { width: 48, height: 72, transform: [{ rotate: "-10deg" }] },
  chest: { width: 74, height: 65 },
  daily: { height: 208, overflow: "hidden", borderRadius: 20 },
  host: { width: "50%", height: 204, position: "absolute", right: 20 },
  desk: { width: "100%", height: 72, position: "absolute", bottom: -12 },
  dailyCard: {
    width: 76,
    height: 114,
    position: "absolute",
    left: "20%",
    bottom: 22,
    transform: [{ rotate: "-12deg" }],
  },
  calendar: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  day: {
    ...type.small,
    width: "14.28%",
    textAlign: "center",
    paddingVertical: 6,
    color: "#4b252a",
  },
  today: { backgroundColor: "#e8ba64", borderRadius: 12, overflow: "hidden" },
  rule: { height: 1, backgroundColor: "#c9ae8c" },
  me: { backgroundColor: "#e8ba64", padding: 10, borderRadius: 12 },
  face: { width: 42, height: 42, borderRadius: 21 },
  switch: { backgroundColor: "#140e10", padding: 4, borderRadius: 16, flexDirection: "row" },
  option: { minHeight: 44, justifyContent: "center", alignItems: "center" },
});
