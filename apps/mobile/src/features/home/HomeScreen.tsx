import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccount } from "../../lib/accountHooks";
import { PressableScale } from "../../ui/PressableScale";
import { ClubPages } from "../club/ClubPages";
import { MatchPosters } from "../club/MatchPosters";
import { type ClubPage, previousPage } from "../club/pages";
import { Rooms } from "../club/Rooms";
import { type Portrait, portraits } from "./club";
import { HomeControls } from "./HomeControls";

import type { Mode } from "./modes";
import { OpponentChoice } from "./OpponentChoice";
import { PlayerCard } from "./PlayerCard";
import { stageLayout } from "./stage";
import { Theatre } from "./Theatre";
import { TopBar } from "./TopBar";

type Panel = "profile" | "room" | "modes";

export function HomeScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const layout = stageLayout(width, height, insets.top, insets.bottom);
  const [page, setPage] = useState<ClubPage>("Play");
  const event = useAccount((state) => state.lastEvent);
  const [newItem, setNewItem] = useState(false);
  useEffect(() => {
    if (!event) setNewItem(false);
    else if (event.items.some((item) => item.quantity > 0)) setNewItem(true);
  }, [event]);
  useEffect(() => {
    if (page === "Vault" && newItem) setNewItem(false);
  }, [page, newItem]);
  const [panel, setPanel] = useState<Panel | null>(null);
  // A local portrait only. This never equips an item or changes the player's identity.
  const [avatar, setAvatar] = useState<Portrait>(portraits[0]);

  const [opponentFor, setOpponentFor] = useState<Mode | null>(null);

  useEffect(() => {
    if (!focused || (!panel && page === "Play")) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (opponentFor) setOpponentFor(null);
      else if (panel) setPanel(null);
      else setPage(previousPage(page));
      return true;
    });
    return () => subscription.remove();
  }, [panel, opponentFor, page, focused]);

  const close = () => {
    setPanel(null);
    setOpponentFor(null);
  };
  const play = (mode: Mode) => {
    if (mode.format === null) {
      close();
      router.push("/play");
    } else setOpponentFor(mode);
  };
  const race = (pathname: "/invite" | "/match", { format }: Mode) => {
    close();
    router.push({ pathname, params: { format } });
  };
  const alone = ({ alone: screen }: Mode) => {
    close();
    if (screen !== undefined) router.push(screen);
  };

  return (
    <View style={styles.screen}>
      <View
        style={[styles.stage, { width: layout.width }]}
        accessibilityElementsHidden={panel !== null}
        importantForAccessibility={panel ? "no-hide-descendants" : "auto"}
      >
        {page === "Play" ? (
          <>
            <Theatre layout={layout} covered={panel !== null} />
            <TopBar
              top={layout.header}
              avatar={avatar}
              onProfile={() => setPanel("profile")}
              onShop={setPage}
            />
          </>
        ) : (
          <ClubPages
            page={page}
            open={setPage}
            avatar={avatar}
            onAvatar={setAvatar}
            layout={layout}
          />
        )}
        <HomeControls
          layout={layout}
          onPlay={() => setPanel("modes")}
          onRoom={() => setPanel("room")}
          page={page}
          open={setPage}
          newItem={newItem}
        />
        <View pointerEvents="none" style={styles.shade} />
      </View>
      {panel && (
        <Animated.View
          entering={FadeIn.duration(210)}
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          style={[
            styles.mask,
            { paddingTop: insets.top + 4 },
            panel === "profile" && [styles.center, { paddingBottom: insets.bottom + 16 }],
          ]}
        >
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} />
          {panel === "room" ? (
            <Rooms onClose={close} onPlay={() => setPanel("modes")} />
          ) : panel === "modes" ? (
            <Animated.View entering={FadeInDown.duration(290)} style={styles.picker}>
              <ScrollView
                alwaysBounceVertical={false}
                contentContainerStyle={[
                  styles.content,
                  opponentFor && { justifyContent: "center" },
                  { paddingBottom: insets.bottom + 18 },
                ]}
              >
                {opponentFor === null ? (
                  <MatchPosters
                    onPlay={play}
                    onClose={close}
                    onInvite={() => {
                      close();
                      router.push("/invite");
                    }}
                  />
                ) : (
                  <OpponentChoice
                    mode={opponentFor}
                    onFriend={() => race("/invite", opponentFor)}
                    onAlone={() => alone(opponentFor)}
                    onFindMatch={() => race("/match", opponentFor)}
                    onBack={() => setOpponentFor(null)}
                  />
                )}
                <PressableScale accessibilityLabel="Close" onPress={close} style={styles.close}>
                  <Text style={styles.label}>Close</Text>
                </PressableScale>
              </ScrollView>
            </Animated.View>
          ) : (
            <PlayerCard
              onRooms={() => setPanel("room")}
              avatar={avatar}
              onAvatar={setAvatar}
              onClose={close}
            />
          )}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#100a0d", alignItems: "center" },
  stage: { flex: 1, backgroundColor: "#7e1822", overflow: "hidden", isolation: "isolate" },
  shade: { ...StyleSheet.absoluteFill, boxShadow: "inset 0 0 58px #1c030f2b" },
  mask: {
    ...StyleSheet.absoluteFill,
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: "#130b0fd4",
  },
  center: { justifyContent: "center", paddingHorizontal: 20 },
  picker: {
    width: "100%",
    maxWidth: 520,
    flex: 1,
    backgroundColor: "#140e10",
    backgroundImage: "radial-gradient(ellipse at 50% 34%,#402129,#140e10 72%)",
    borderTopWidth: 2,
    borderTopColor: "#eaba6c",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    overflow: "hidden",
  },
  content: { flexGrow: 1, paddingTop: 12, gap: 14 },
  close: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  label: { fontFamily: "FredokaSemiBold", fontSize: 17, color: "#faded0" },
});
