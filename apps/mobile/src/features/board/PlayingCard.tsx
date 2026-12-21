import type { Card } from "@solitaire-clash/shared";
import { memo, useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { CardBack, CardFront } from "./CardFaces";
import { cardName } from "./cardFace";
import { isDoubleTap } from "./moveIntents";
import type { CardSource } from "./placements";
import type { Entrance } from "./transitions";

/** Drag state shared by every card on the UI thread. Only the board creates it. */
export interface DragValues {
  /** Keys of the cards being dragged. Each card removes its own key when it lets go. */
  readonly ids: SharedValue<string[]>;
  readonly x: SharedValue<number>;
  readonly y: SharedValue<number>;
}

export interface PlayingCardProps {
  readonly id: string;
  readonly card: Card | null;
  readonly faceUp: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  /** Read once, when the view mounts. */
  readonly entrance: Entrance | null;
  /** null when the card cannot be touched. */
  readonly source: CardSource | null;
  readonly group: string;
  /** Bumped by the board after every drop, so dragged cards settle even if nothing moved. */
  readonly releaseToken: number;
  /** Position in the win cascade, or -1. */
  readonly celebrateOrder: number;
  readonly boardHeight: number;
  readonly drag: DragValues;
  readonly onTap: (source: CardSource) => boolean;
  readonly onDragStart: () => void;
  readonly onDrop: (source: CardSource, x: number, y: number, canceled: boolean) => void;
}

const MOVE = { duration: 210, easing: Easing.out(Easing.cubic) };
const SETTLE = { damping: 24, stiffness: 320, mass: 0.7 };
const FLIP = { duration: 200, easing: Easing.inOut(Easing.quad) };
const CASCADE_STEP_MS = 34;
const RAISED = 1000;
const DRAGGED = 3000;

function PlayingCardView(props: PlayingCardProps) {
  const { id, card, faceUp, x, y, z, width, height, source, group, drag } = props;
  const { releaseToken, celebrateOrder, boardHeight, onTap, onDragStart, onDrop } = props;

  const entrance = useRef(props.entrance).current;
  const px = useSharedValue(entrance?.fromX ?? x);
  const py = useSharedValue(entrance?.fromY ?? y);
  const targetX = useSharedValue(entrance === null ? x : Number.NaN);
  const targetY = useSharedValue(entrance === null ? y : Number.NaN);
  const zIndex = useSharedValue(z);
  const raised = useSharedValue(0);
  const flip = useSharedValue(entrance?.flip || !faceUp ? 0 : 1);
  const shake = useSharedValue(0);
  const rotation = useSharedValue(0);

  // A face-up card only needs a back if it ever turns over.
  const hasBack = useRef(false);
  hasBack.current ||= card === null || !faceUp || entrance?.flip === true;

  const moveTo = (toX: number, toY: number, toZ: number, delay: number) => {
    "worklet";
    const dragged = drag.ids.value.includes(id);
    if (dragged) {
      // Keep the card where the finger left it, then animate from there.
      px.value += drag.x.value;
      py.value += drag.y.value;
      drag.ids.value = drag.ids.value.filter((other) => other !== id);
    }
    zIndex.value = toZ;
    if (!dragged && toX === targetX.value && toY === targetY.value) return;
    targetX.value = toX;
    targetY.value = toY;
    raised.value = 1;
    const landed = (finished?: boolean) => {
      "worklet";
      if (finished) raised.value = 0;
    };
    if (dragged) {
      px.value = withSpring(toX, SETTLE);
      py.value = withSpring(toY, SETTLE, landed);
    } else {
      px.value = withDelay(delay, withTiming(toX, MOVE));
      py.value = withDelay(delay, withTiming(toY, MOVE, landed));
    }
  };

  const mounted = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: releaseToken re-runs the settle step.
  useEffect(() => {
    const delay = mounted.current ? 0 : (entrance?.delay ?? 0);
    mounted.current = true;
    scheduleOnUI(moveTo, x, y, z, delay);
  }, [x, y, z, releaseToken]);

  const flipMounted = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of side should flip.
  useEffect(() => {
    if (!flipMounted.current) {
      flipMounted.current = true;
      if (entrance?.flip) {
        const travels = entrance.fromX !== x || entrance.fromY !== y;
        flip.value = withDelay(
          entrance.delay + (travels ? MOVE.duration / 2 : 0),
          withTiming(1, FLIP),
        );
      }
      return;
    }
    flip.value = withTiming(faceUp ? 1 : 0, FLIP);
  }, [faceUp]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the cascade starts once.
  useEffect(() => {
    if (celebrateOrder < 0) return;
    const cascade = (order: number, bottom: number) => {
      "worklet";
      const delay = order * CASCADE_STEP_MS;
      const side = order % 2 === 0 ? -1 : 1;
      const spread = ((order * 37) % 100) / 100;
      raised.value = 1;
      px.value = withDelay(
        delay,
        withTiming(px.value + side * width * (0.8 + spread * 2.4), {
          duration: 1100,
          easing: Easing.out(Easing.quad),
        }),
      );
      py.value = withDelay(
        delay,
        withSequence(
          withTiming(py.value - height * (0.3 + spread * 0.5), {
            duration: 260,
            easing: Easing.out(Easing.quad),
          }),
          withTiming(bottom + height * 1.5, { duration: 840, easing: Easing.in(Easing.quad) }),
        ),
      );
      rotation.value = withDelay(delay, withTiming(side * (90 + spread * 270), { duration: 1100 }));
    };
    scheduleOnUI(cascade, celebrateOrder, boardHeight);
  }, [celebrateOrder]);

  const shakeNo = () => {
    shake.value = withSequence(
      withTiming(-6, { duration: 45 }),
      withTiming(6, { duration: 70 }),
      withTiming(-3, { duration: 55 }),
      withTiming(0, { duration: 45 }),
    );
  };

  // The view stays with its card from pile to pile, so it can tell a double tap on that card.
  const tapMovedAt = useRef<number | null>(null);
  const tap = useTapGesture({
    enabled: source !== null,
    runOnJS: true,
    onActivate: () => {
      const now = Date.now();
      if (source === null || isDoubleTap(tapMovedAt.current, now)) return;
      if (onTap(source)) tapMovedAt.current = now;
      else shakeNo();
    },
  });

  const pan = usePanGesture({
    enabled: source !== null,
    // Small finger jitter during a tap must stay a tap, not become a drag.
    minDistance: 8,
    onActivate: () => {
      "worklet";
      drag.x.value = 0;
      drag.y.value = 0;
      drag.ids.value = group.split(",");
      scheduleOnRN(onDragStart);
    },
    onUpdate: (event) => {
      "worklet";
      drag.x.value = event.translationX;
      drag.y.value = event.translationY;
    },
    onDeactivate: (event) => {
      "worklet";
      if (source === null) return;
      const dropX = targetX.value + event.translationX;
      const dropY = targetY.value + event.translationY;
      scheduleOnRN(onDrop, source, dropX, dropY, event.canceled);
    },
  });

  const gesture = useCompetingGestures(pan, tap);

  const cardStyle = useAnimatedStyle(() => {
    const ids = drag.ids.value;
    const dragged = ids.length > 0 && ids.includes(id);
    const lift = dragged ? DRAGGED : raised.value === 1 ? RAISED : 0;
    return {
      zIndex: lift + zIndex.value,
      transform: [
        { translateX: px.value + shake.value + (dragged ? drag.x.value : 0) },
        { translateY: py.value + (dragged ? drag.y.value : 0) },
        { rotate: `${rotation.value}deg` },
        { scaleX: Math.max(Math.abs(2 * flip.value - 1), 0.01) },
        { scale: dragged ? 1.04 : 1 },
      ],
    };
  });
  const frontStyle = useAnimatedStyle(() => ({ opacity: flip.value >= 0.5 ? 1 : 0 }));
  const backStyle = useAnimatedStyle(() => ({ opacity: flip.value >= 0.5 ? 0 : 1 }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible={card !== null && faceUp}
        accessibilityRole={source !== null ? "button" : undefined}
        accessibilityLabel={card !== null && faceUp ? cardName(card) : undefined}
        style={[
          styles.card,
          { width, height, pointerEvents: source === null ? "none" : "auto" },
          cardStyle,
        ]}
      >
        {hasBack.current && (
          <Animated.View style={[StyleSheet.absoluteFill, backStyle]}>
            <CardBack width={width} height={height} />
          </Animated.View>
        )}
        {card !== null && (
          <Animated.View style={[StyleSheet.absoluteFill, frontStyle]}>
            <CardFront card={card} width={width} height={height} />
          </Animated.View>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

function sameSource(a: CardSource | null, b: CardSource | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.pile === "tableau" && b.pile === "tableau") {
    return a.column === b.column && a.index === b.index;
  }
  if (a.pile === "foundation" && b.pile === "foundation") return a.suit === b.suit;
  return a.pile === b.pile;
}

/** Re-renders only for changes that matter. The entrance is read at mount, so it is ignored. */
function propsAreEqual(a: PlayingCardProps, b: PlayingCardProps): boolean {
  return (
    a.id === b.id &&
    a.faceUp === b.faceUp &&
    (a.card === null) === (b.card === null) &&
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.width === b.width &&
    a.height === b.height &&
    sameSource(a.source, b.source) &&
    a.group === b.group &&
    a.releaseToken === b.releaseToken &&
    a.celebrateOrder === b.celebrateOrder &&
    a.boardHeight === b.boardHeight &&
    a.drag === b.drag &&
    a.onTap === b.onTap &&
    a.onDragStart === b.onDragStart &&
    a.onDrop === b.onDrop
  );
}

export const PlayingCard = memo(PlayingCardView, propsAreEqual);

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: 0,
    top: 0,
  },
});
