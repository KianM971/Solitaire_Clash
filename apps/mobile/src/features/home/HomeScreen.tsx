import { useFonts } from "expo-font";
import { useRouter } from "expo-router";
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
import { PressableScale } from "../../ui/PressableScale";
import { clubFonts, type Portrait, portraits } from "./club";
import { HomeControls } from "./HomeControls";
import { ModeDock } from "./ModeDock";
import { FIRST_SELECTED, type Mode } from "./modes";
import { OpponentChoice } from "./OpponentChoice";
import { PlayerCard } from "./PlayerCard";
import { stageLayout } from "./stage";
import { Theatre } from "./Theatre";
import { TopBar } from "./TopBar";

type Panel = "profile" | "room" | "modes";

export function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const layout = stageLayout(width, height, insets.top, insets.bottom);
  const [loaded, error] = useFonts(clubFonts);
  const [panel, setPanel] = useState<Panel | null>(null);
  // A local portrait only. This never equips an item or changes the player's identity.
  const [avatar, setAvatar] = useState<Portrait>(portraits[0]);
  const [selected, setSelected] = useState(FIRST_SELECTED);
  const [opponentFor, setOpponentFor] = useState<Mode | null>(null);

  useEffect(() => {
    if (!panel) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (opponentFor) setOpponentFor(null);
      else setPanel(null);
      return true;
    });
    return () => subscription.remove();
  }, [panel, opponentFor]);

  const close = () => {
    setPanel(null);
    setOpponentFor(null);
  };
  // The current shop lives in the menu's Faces, Backs and Tables tiles.
  const shop = () => router.push("/menu");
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

  if (!loaded && !error) return <View style={styles.screen} />;
  return (
    <View style={styles.screen}>
      <View
        style={[styles.stage, { width: layout.width }]}
        accessibilityElementsHidden={panel !== null}
        importantForAccessibility={panel ? "no-hide-descendants" : "auto"}
      >
        <Theatre layout={layout} covered={panel !== null} />
        <TopBar
          top={layout.header}
          avatar={avatar}
          onProfile={() => setPanel("profile")}
          onShop={shop}
        />
        <HomeControls
          layout={layout}
          onPlay={() => setPanel("modes")}
          onRoom={() => setPanel("room")}
          onShop={shop}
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
            { paddingTop: insets.top + 10 },
            panel !== "modes" && [styles.center, { paddingBottom: insets.bottom + 16 }],
          ]}
        >
          <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} />
          {panel === "modes" ? (
            <Animated.View entering={FadeInDown.duration(290)} style={styles.picker}>
              <ScrollView
                alwaysBounceVertical={false}
                contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 18 }]}
              >
                {opponentFor === null ? (
                  <>
                    <Text accessibilityRole="header" style={styles.heading}>
                      Pick your match
                    </Text>
                    <ModeDock selected={selected} onSelect={setSelected} onPlay={play} />
                  </>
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
              openRoom={panel === "room"}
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
    maxHeight: "100%",
    backgroundColor: "#1f1219",
    borderTopWidth: 2,
    borderTopColor: "#eaba6c",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    overflow: "hidden",
  },
  content: { paddingTop: 24, gap: 16 },
  heading: { fontFamily: "LilitaOne", fontSize: 30, textAlign: "center", color: "#fff0d9" },
  close: { minHeight: 44, justifyContent: "center", alignItems: "center" },
  label: { fontFamily: "FredokaSemiBold", fontSize: 17, color: "#faded0" },
});
