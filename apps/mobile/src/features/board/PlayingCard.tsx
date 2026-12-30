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
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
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
import { DEAL_FLIGHT_MS, type Entrance } from "./transitions";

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
  /** Ends the deal at once: the player touched the board, or the clock started. */
  readonly hurry: boolean;
  /** Lies on a foundation. */
  readonly home: boolean;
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
const DEAL = { duration: DEAL_FLIGHT_MS, easing: Easing.bezier(0.2, 0.8, 0.24, 1) };
const DEAL_FLIP = { duration: 170, easing: Easing.inOut(Easing.quad) };
const DEAL_FLIP_AFTER_MS = 90;
const DEAL_TILT = -6;
const HURRY = { duration: 90, easing: Easing.out(Easing.quad) };
/** To a foundation: it arrives with some speed, so the landing is a clear moment. */
const FLY_HOME = { duration: 210, easing: Easing.out(Easing.quad) };
const PUT_DOWN = { duration: 130, easing: Easing.out(Easing.quad) };
const FLIGHT_SCALE = 1.08;
const DRAG_SCALE = 1.04;
/**
 * How long a card stays above the others after it starts to move. The same for every move: the card
 * that moved last is then always the last to come down, so it never slips under an earlier one.
 */
const RAISED_MS = 260;
/** Instead of every movement with Reduce Motion. */
const FADE = { duration: 180, reduceMotion: ReduceMotion.Never };
const CASCADE_STEP_MS = 34;
const RAISED = 1000;
const DRAGGED = 3000;

function PlayingCardView(props: PlayingCardProps) {
  const { id, card, faceUp, x, y, z, width, height, source, group, drag } = props;
  const { hurry, home, releaseToken, celebrateOrder, boardHeight } = props;
  const { onTap, onDragStart, onDrop } = props;
  const reduced = useReducedMotion();

  const entrance = useRef(props.entrance).current;
  const travels = useRef(
    entrance !== null && (entrance.fromX !== x || entrance.fromY !== y),
  ).current;
  const fadesIn = reduced && travels;
  const flies = entrance !== null && !reduced;
  const px = useSharedValue(flies ? entrance.fromX : x);
  const py = useSharedValue(flies ? entrance.fromY : y);
  const targetX = useSharedValue(flies ? Number.NaN : x);
  const targetY = useSharedValue(flies ? Number.NaN : y);
  const zIndex = useSharedValue(z);
  const raised = useSharedValue(0);
  const flip = useSharedValue((entrance?.flip && !fadesIn) || !faceUp ? 0 : 1);
  const scale = useSharedValue(1);
  const opacity = useSharedValue(fadesIn ? 0 : 1);
  const shake = useSharedValue(0);
  const rotation = useSharedValue(0);

  // A face-up card only needs a back if it ever turns over.
  const hasBack = useRef(false);
  hasBack.current ||= card === null || !faceUp || entrance?.flip === true;

  const moveTo = (toX: number, toY: number, toZ: number, delay: number, dealt: boolean) => {
    "worklet";
    const dragged = drag.ids.value.includes(id);
    if (dragged) {
      // Keep the card where the finger left it, then animate from there.
      px.value += drag.x.value;
      py.value += drag.y.value;
      drag.ids.value = drag.ids.value.filter((other) => other !== id);
      scale.value = DRAG_SCALE;
    }
    zIndex.value = toZ;
    if (!dragged && toX === targetX.value && toY === targetY.value) return;
    targetX.value = toX;
    targetY.value = toY;
    if (reduced) {
      // A column that only closes up needs no fade.
      const far = Math.abs(toX - px.value) + Math.abs(toY - py.value) > width / 2;
      px.value = toX;
      py.value = toY;
      scale.value = 1;
      if (far) {
        opacity.value = 0;
        opacity.value = withTiming(1, FADE);
      }
      return;
    }
    raised.value = 1;
    raised.value = withDelay(delay + RAISED_MS, withTiming(0, { duration: 0 }));
    if (dragged) {
      px.value = withSpring(toX, SETTLE);
      py.value = withSpring(toY, SETTLE);
    } else {
      const flight = dealt ? DEAL : home ? FLY_HOME : MOVE;
      px.value = withDelay(delay, withTiming(toX, flight));
      py.value = withDelay(delay, withTiming(toY, flight));
    }
    if (dealt) {
      rotation.value = withDelay(
        delay,
        withSequence(withTiming(DEAL_TILT, { duration: 70 }), withTiming(0, { duration: 200 })),
      );
    }
    if (home) {
      const up = { duration: dragged ? 60 : FLY_HOME.duration / 2 };
      const hold = { duration: dragged ? 0 : FLY_HOME.duration / 2 };
      scale.value = withSequence(
        withTiming(FLIGHT_SCALE, up),
        withTiming(FLIGHT_SCALE, hold),
        withTiming(1, PUT_DOWN),
      );
    } else {
      scale.value = withTiming(1, PUT_DOWN);
    }
  };

  const mounted = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: releaseToken re-runs the settle step.
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (first && fadesIn) opacity.value = withTiming(1, FADE);
    const dealt = first && entrance?.dealt === true;
    scheduleOnUI(moveTo, x, y, z, first ? (entrance?.delay ?? 0) : 0, dealt);
  }, [x, y, z, releaseToken]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a deal is hurried once.
  useEffect(() => {
    if (!hurry || !entrance?.dealt || reduced) return;
    const arrive = (turnsOver: boolean) => {
      "worklet";
      px.value = withTiming(targetX.value, HURRY);
      py.value = withTiming(targetY.value, HURRY);
      rotation.value = withTiming(0, HURRY);
      raised.value = withDelay(HURRY.duration, withTiming(0, { duration: 0 }));
      if (turnsOver) flip.value = withTiming(1, HURRY);
    };
    scheduleOnUI(arrive, entrance.flip);
  }, [hurry]);

  const flipMounted = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of side should flip.
  useEffect(() => {
    if (!flipMounted.current) {
      flipMounted.current = true;
      if (!entrance?.flip || fadesIn) return;
      const inFlight = entrance.dealt ? DEAL_FLIP_AFTER_MS : travels ? MOVE.duration / 2 : 0;
      const turn = reduced ? FADE : entrance.dealt ? DEAL_FLIP : FLIP;
      flip.value = withDelay(entrance.delay + inFlight, withTiming(1, turn));
      return;
    }
    // With Reduce Motion the face fades in over the back. A covered card is simply covered.
    flip.value = withTiming(faceUp ? 1 : 0, reduced && faceUp ? FADE : FLIP);
  }, [faceUp]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the cascade starts once.
  useEffect(() => {
    if (celebrateOrder < 0) return;
    if (reduced) {
      opacity.value = withTiming(0, FADE);
      return;
    }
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
      opacity: opacity.value,
      transform: [
        { translateX: px.value + shake.value + (dragged ? drag.x.value : 0) },
        { translateY: py.value + (dragged ? drag.y.value : 0) },
        { rotate: `${rotation.value}deg` },
        { scaleX: reduced ? 1 : Math.max(Math.abs(2 * flip.value - 1), 0.01) },
        { scale: dragged ? DRAG_SCALE : scale.value },
      ],
    };
  });
  const frontStyle = useAnimatedStyle(() => ({
    opacity: reduced ? flip.value : flip.value >= 0.5 ? 1 : 0,
  }));
  const backStyle = useAnimatedStyle(() => ({
    opacity: flip.value >= (reduced ? 1 : 0.5) ? 0 : 1,
  }));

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
    a.hurry === b.hurry &&
    a.home === b.home &&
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
