import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import Animated, {
  css,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useAccount } from "../../lib/accountHooks";
import { useCountUp } from "../../ui/CoinAmount";
import { PressableScale } from "../../ui/PressableScale";
import type { Portrait } from "./club";

const tokens = {
  coins: require("../../../assets/club/coins.png"),
  gems: require("../../../assets/club/gems.png"),
};

interface TopBarProps {
  avatar: Portrait;
  onProfile: () => void;
  onMenu: () => void;
  onShop: (kind: "coins" | "gems") => void;
  top: number;
}

export function TopBar({ avatar, onProfile, onMenu, onShop, top }: TopBarProps) {
  return (
    <View style={[styles.bar, { top }]}>
      <PressableScale
        onPress={onProfile}
        onLongPress={onMenu}
        accessibilityLabel="Player profile"
        accessibilityHint="Hold for the app menu"
      >
        <Image source={avatar.source} style={styles.portrait} />
        <Image source={require("../../../assets/club/shield.png")} style={styles.shield} />
      </PressableScale>
      <Text
        style={styles.brand}
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityRole="header"
        allowFontScaling={false}
      >
        Soli
        {/* Does not take it over from the text around it. */}
        <Text style={styles.gold} allowFontScaling={false}>
          Clash
        </Text>
      </Text>
      <Wallet onShop={onShop} coinsOnly />
    </View>
  );
}

interface WalletProps {
  onShop: (kind: "coins" | "gems") => void;
  /** On Home, which has no room for more. The other tabs show the gems as well. */
  coinsOnly?: boolean;
}

export function Wallet({ onShop, coinsOnly = false }: WalletProps) {
  const balances = useAccount((state) => state.account?.balances);
  const kinds = coinsOnly ? (["coins"] as const) : (["coins", "gems"] as const);
  const compact = balances && kinds.map((kind) => balances[kind]).join("").length > 7;
  return (
    <View style={styles.wallet}>
      {kinds.map((kind) => (
        <PressableScale
          key={kind}
          onPress={() => onShop(kind)}
          outerStyle={styles.hit}
          accessibilityLabel={`${balances ? balances[kind] : "Unknown"} ${kind}. Open shop`}
        >
          <Counter kind={kind} amount={balances?.[kind]} compact={compact} />
        </PressableScale>
      ))}
    </View>
  );
}
/** Let the count-up start when the player gets back from a reward or purchase. */
function Counter({
  kind,
  amount,
  compact,
}: {
  kind: keyof typeof tokens;
  amount?: number;
  compact?: boolean;
}) {
  const focused = useIsFocused();
  const previous = useRef(amount);
  const [collecting, setCollecting] = useState(false);
  const scale = useSharedValue(1);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!focused && amount !== undefined) return;
    const from = previous.current;
    previous.current = amount;
    if (amount !== undefined && from !== undefined && from < amount && !reduce) {
      setCollecting(true);
      scale.value = withDelay(
        420,
        withSequence(withTiming(1.16, { duration: 160 }), withTiming(1, { duration: 300 })),
      );
      const timer = setTimeout(() => setCollecting(false), 960);
      return () => clearTimeout(timer);
    }
    setCollecting(false);
  }, [amount, focused, reduce, scale]);
  const pulse = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const target = focused ? amount : previous.current;
  return (
    <Animated.View style={[styles.counter, compact && styles.tight, pulse]}>
      <View>
        <Image source={tokens[kind]} style={styles.icon} />
        {focused &&
          collecting &&
          [0, 70, 140, 210, 280].map((delay) => (
            <Animated.Image
              key={delay}
              pointerEvents="none"
              source={tokens[kind]}
              style={[styles.flight, { animationDelay: delay }]}
            />
          ))}
      </View>
      {target === undefined ? <Text style={styles.amount}>–</Text> : <Amount amount={target} />}
    </Animated.View>
  );
}

function Amount({ amount }: { amount: number }) {
  const shown = useCountUp(amount);
  return (
    <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2} style={styles.amount}>
      {shown}
    </Text>
  );
}

const styles = css.create({
  bar: {
    position: "absolute",
    left: "4%",
    right: "4%",
    flexDirection: "row",
    alignItems: "center",
  },
  portrait: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#f9e9d2",
    borderColor: "#e8ba64",
    borderWidth: 3,
  },
  shield: { position: "absolute", width: 25, height: 28, right: -11, bottom: -8 },
  brand: {
    flex: 1,
    marginLeft: 15,
    marginRight: 6,
    paddingVertical: 4,
    paddingRight: 3,
    fontFamily: "Shrikhand",
    fontSize: 25,
    letterSpacing: -1.15,
    color: "#fff1dc",
    transform: [{ rotate: "-4deg" }],
    textShadowOffset: { width: 0, height: 3 },
    textShadowColor: "#37151a",
    textShadowRadius: 0,
  },
  gold: { color: "#ffcc74" },
  wallet: { flexDirection: "row", gap: 8, maxWidth: "56%" },
  hit: { minHeight: 44, justifyContent: "center", flexShrink: 1 },
  counter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 6,
    paddingRight: 12,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(20,14,16,0.78)",
    borderWidth: 1.5,
    borderColor: "#a87a3c",
    boxShadow: "0 3px 4px #0e050638, inset 0 2px 3px #0005",
  },
  tight: { paddingRight: 8, gap: 4 },
  icon: { width: 24, height: 24 },
  flight: {
    position: "absolute",
    width: 24,
    height: 24,
    opacity: 0,
    animationDuration: 630,
    animationTimingFunction: "ease-in-out",
    animationName: {
      from: {
        opacity: 0,
        transform: [{ translateX: -95 }, { translateY: 300 }, { scale: 0.3 }, { rotate: "-30deg" }],
      },
      "32%": {
        opacity: 1,
        transform: [{ translateX: -132 }, { translateY: 208 }, { scale: 1.3 }, { rotate: "24deg" }],
      },
      "90%": { opacity: 1 },
      to: {
        opacity: 0,
        transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 0.7 }, { rotate: "0deg" }],
      },
    },
  },
  amount: {
    flexShrink: 1,
    fontFamily: "FredokaSemiBold",
    fontVariant: ["tabular-nums"],
    fontSize: 17,
    color: "#f9e8d4",
  },
});
