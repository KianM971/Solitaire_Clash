import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { savedAvatar } from "../../lib/settingsStorage";
import { ClubPages } from "../club/ClubPages";
import { MatchPosters } from "../club/MatchPosters";
import { type ClubPage, previousPage } from "../club/pages";
import { Rooms } from "../club/Rooms";
import { type Portrait, portraits } from "./club";
import { HomeControls } from "./HomeControls";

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
  const [panel, setPanel] = useState<Panel | null>(null);
  const [vaultStart, setVaultStart] = useState<string | null>(null);
  const open = (target: ClubPage) => {
    setVaultStart(null);
    setPage(target);
  };
  // A picture on this phone only. This never equips an item or changes the player's identity.
  const [avatar, setAvatar] = useState<Portrait>(() => savedAvatar.find(portraits, portraits[0]));
  const changeAvatar = (portrait: Portrait) => {
    setAvatar(portrait);
    savedAvatar.save(portrait.id);
  };

  useEffect(() => {
    if (!focused || (!panel && page === "Play")) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (panel) setPanel(null);
      else setPage(previousPage(page));
      return true;
    });
    return () => subscription.remove();
  }, [panel, page, focused]);

  const close = () => setPanel(null);
  const visit = (path: "/match" | "/invite" | "/time-limit" | "/play" | "/menu") => {
    close();
    router.push(path);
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
              onMenu={() => visit("/menu")}
              onShop={setPage}
            />
          </>
        ) : (
          <ClubPages
            vaultStart={vaultStart}
            preview={(name) => {
              setVaultStart(name);
              setPage("Vault");
            }}
            page={page}
            open={open}
            avatar={avatar}
            onAvatar={changeAvatar}
            layout={layout}
          />
        )}
        <HomeControls
          layout={layout}
          onPlay={() => setPanel("modes")}
          onRoom={() => setPanel("room")}
          page={page}
          open={open}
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
                contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 18 }]}
              >
                <MatchPosters
                  onClose={close}
                  onRace={() => visit("/match")}
                  onSpeed={() => visit("/time-limit")}
                  onInvite={() => {
                    close();
                    setPage("Social");
                  }}
                />
              </ScrollView>
            </Animated.View>
          ) : (
            <PlayerCard
              onRooms={() => setPanel("room")}
              onMenu={() => visit("/menu")}
              avatar={avatar}
              onAvatar={() => {
                close();
                setVaultStart("avatar");
                setPage("Vault");
              }}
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
    backgroundImage: "radial-gradient(ellipse at 50% 34%,#2a1c1f,#140e10 72%)",

    overflow: "hidden",
  },
  content: { flexGrow: 1, paddingTop: 12, gap: 14 },
});
