import type { Move, PredictedState } from "@solitaire-clash/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useReducedMotion, useSharedValue } from "react-native-reanimated";
import { giveFeedback } from "../../lib/feedback";
import { NO_VIEW_KEYS, type ViewKeys } from "./cardFace";
import { INVALID_FEEDBACK, PICKUP_FEEDBACK } from "./feedback";
import { type BoardLayout, cardRect, computeLayout, stockRect } from "./layout";
import { type DropTarget, dropMoves, dropTargetsAt, stockTapMoves, tapMoves } from "./moveIntents";
import { PileSlots } from "./PileSlots";
import { type DragValues, PlayingCard } from "./PlayingCard";
import { type CardSource, computePlacements, type Placement, touchAt } from "./placements";
import { TableBackground } from "./TableBackground";
import {
  celebrationOrder,
  computeEntrances,
  computeExits,
  DEAL_STEP_MS,
  dealMs,
  dealStep,
  type Entrance,
} from "./transitions";

export interface BoardProps {
  /**
   * Everything the board shows. It never sees hidden cards. Pending cards look face down and turn
   * over once a later `state` names them.
   */
  readonly state: PredictedState;
  /** For states that had pending cards: see `ViewKeys`. */
  readonly viewKeys?: ViewKeys;
  /** Changing it starts a fresh deal: every card view is rebuilt and dealt from the stock. */
  readonly dealKey: string;
  /**
   * Called with a legal move the player made. Return true if it was taken, false to send the
   * cards back. The board shows the result by animating to the next `state` it gets, so a move
   * that is later rolled back (for example rejected by a server) animates back on its own.
   *
   * With pending cards the move may still have to wait for one. `alternatives` are what else the
   * touch can mean then, best first: play the first legal one once the card is known.
   */
  readonly onMove: (move: Move, alternatives: readonly Move[]) => boolean;
  /** Ignores touches, e.g. while auto-complete plays or after the game ends. */
  readonly disabled?: boolean;
  /** Plays the win cascade. */
  readonly celebrate?: boolean;
  readonly continuousTable?: boolean;
}

/**
 * The Klondike table: renders what the player sees and turns taps and drags into Move intents.
 * It holds no game state and knows no rules beyond asking the shared engine what is legal.
 */
export function Board(props: BoardProps) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((old) => (old?.width === width && old.height === height ? old : { width, height }));
  }, []);
  const layout = useMemo(() => size && computeLayout(size.width, size.height), [size]);

  return (
    <View style={styles.board} onLayout={onLayout}>
      {!props.continuousTable && <TableBackground />}
      {layout !== null && <BoardLayer key={props.dealKey} layout={layout} {...props} />}
    </View>
  );
}

const EXIT_MS = 380;
/** A touch that moves further than this is not a tap. */
const TAP_SLOP = 8;

interface Transition {
  readonly state: PredictedState;
  readonly placements: readonly Placement[];
  readonly entrances: ReadonlyMap<string, Entrance>;
  readonly exits: readonly Placement[];
}

function BoardLayer({
  state,
  viewKeys = NO_VIEW_KEYS,
  layout,
  onMove,
  disabled = false,
  celebrate = false,
}: BoardProps & { layout: BoardLayout }) {
  const dragIds = useSharedValue<string[]>([]);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const drag = useMemo<DragValues>(
    () => ({ ids: dragIds, x: dragX, y: dragY }),
    [dragIds, dragX, dragY],
  );
  const [releaseToken, setReleaseToken] = useState(0);

  const placements = useMemo(
    () => computePlacements(state, layout, { allFoundationCards: celebrate, viewKeys }),
    [state, layout, celebrate, viewKeys],
  );
  const [step] = useState(() => dealStep(state.moveCount, !disabled));
  const transition = useTransition(state, viewKeys, placements, layout, step);

  // Cards that leave (back to the stock, or face down again) stay a moment to animate out.
  const [settledExits, setSettledExits] = useState<readonly Placement[] | null>(null);
  const exits = transition.exits === settledExits ? [] : transition.exits;
  useEffect(() => {
    if (transition.exits.length === 0) return;
    const timer = setTimeout(() => setSettledExits(transition.exits), EXIT_MS);
    return () => clearTimeout(timer);
  }, [transition.exits]);

  // Disabling the board cancels a drag without a drop, so let go of the cards here.
  useEffect(() => {
    if (disabled) setReleaseToken((token) => token + 1);
  }, [disabled]);

  const latest = useRef({ state, layout, placements, onMove, disabled });
  latest.current = { state, layout, placements, onMove, disabled };

  const handleTap = useCallback((source: CardSource) => {
    const { state, onMove, disabled } = latest.current;
    if (disabled) return true;
    const [move, ...alternatives] = tapMoves(state, source);
    if (move !== undefined && onMove(move, alternatives)) return true;
    giveFeedback(INVALID_FEEDBACK);
    return false;
  }, []);

  const handleDragStart = useCallback(() => giveFeedback(PICKUP_FEEDBACK), []);

  const handleDrop = useCallback((source: CardSource, x: number, y: number, canceled: boolean) => {
    const { state, layout, onMove, disabled } = latest.current;
    if (!canceled && !disabled) {
      const targets = dropTargetsAt(layout, state, cardRect(layout, x, y)).filter(
        (target) => !isOwnPile(source, target),
      );
      const [move, ...alternatives] = dropMoves(state, source, targets);
      const accepted = move !== undefined && onMove(move, alternatives);
      if (!accepted && targets.length > 0) giveFeedback(INVALID_FEEDBACK);
    }
    setReleaseToken((token) => token + 1);
  }, []);

  const handleStock = useCallback(() => {
    const { state, onMove, disabled } = latest.current;
    if (disabled) return;
    const [move] = stockTapMoves(state);
    if (move !== undefined) onMove(move, []);
  }, []);

  const deal = useDeal(step, disabled, (x, y) => {
    const touched = touchAt(latest.current.placements, latest.current.layout, x, y);
    if (touched === "stock") handleStock();
    else if (touched !== null) handleTap(touched);
  });

  const stock = stockRect(layout);
  const cards = [
    ...placements.map((placement) => ({ placement, faceUp: placement.card !== null })),
    ...exits.map((placement) => ({ placement, faceUp: false })),
  ];

  return (
    <View style={StyleSheet.absoluteFill}>
      <PileSlots layout={layout} canRecycle={state.stockCount === 0 && state.waste.length > 0} />
      {cards.map(({ placement, faceUp }) => (
        <PlayingCard
          key={placement.key}
          id={placement.key}
          card={placement.card}
          faceUp={faceUp}
          x={placement.x}
          y={placement.y}
          z={placement.z}
          width={layout.cardWidth}
          height={layout.cardHeight}
          entrance={transition.entrances.get(placement.key) ?? null}
          hurry={deal.hurried}
          home={placement.home}
          source={disabled ? null : placement.source}
          group={placement.group}
          releaseToken={releaseToken}
          celebrateOrder={
            celebrate && placement.card !== null ? celebrationOrder(placement.card) : -1
          }
          boardHeight={layout.height}
          drag={drag}
          onTap={handleTap}
          onDragStart={handleDragStart}
          onDrop={handleDrop}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={state.stockCount > 0 ? "Draw from the stock" : "Turn the waste over"}
        disabled={disabled}
        onPressIn={handleStock}
        style={[
          styles.stock,
          { left: stock.x, top: stock.y, width: stock.width, height: stock.height },
        ]}
      />
      {deal.touches !== null && <View style={styles.dealTouches} {...deal.touches} />}
    </View>
  );
}

/**
 * While the cards are dealt they are not yet where the player sees their places. If the board can
 * already be played, a touch ends the deal at once and a tap counts for the place it is on.
 */
function useDeal(step: number | null, disabled: boolean, onTapAt: (x: number, y: number) => void) {
  const reduced = useReducedMotion();
  const [dealing, setDealing] = useState(step !== null && !reduced);
  const [hurried, setHurried] = useState(false);
  const touch = useRef<GestureResponderEvent["nativeEvent"] | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: there is one deal per mounted board.
  useEffect(() => {
    if (step === null || !dealing) return;
    // A finger that is already down ends it itself.
    const timer = setTimeout(() => touch.current === null && setDealing(false), dealMs(step));
    return () => clearTimeout(timer);
  }, []);

  // The match started before the deal was over, for example because the screen opened late.
  const startedMeanwhile = dealing && !disabled && step === DEAL_STEP_MS;
  useEffect(() => {
    if (startedMeanwhile) setHurried(true);
  }, [startedMeanwhile]);

  const touches = {
    onStartShouldSetResponder: () => true,
    onResponderGrant: ({ nativeEvent }: GestureResponderEvent) => {
      touch.current = nativeEvent;
      setHurried(true);
    },
    onResponderRelease: ({ nativeEvent }: GestureResponderEvent) => {
      const start = touch.current;
      setDealing(false);
      if (start === null) return;
      const moved = Math.hypot(nativeEvent.pageX - start.pageX, nativeEvent.pageY - start.pageY);
      if (moved <= TAP_SLOP) onTapAt(start.locationX, start.locationY);
    },
    onResponderTerminate: () => setDealing(false),
  };
  return { hurried, touches: dealing && !disabled ? touches : null };
}

/**
 * Remembers the previous state so new card views know where to come from and leaving ones where
 * to go. Updated during render so the very first frame of a change already animates.
 */
function useTransition(
  state: PredictedState,
  viewKeys: ViewKeys,
  placements: readonly Placement[],
  layout: BoardLayout,
  step: number | null,
): Transition {
  const ref = useRef<Transition | null>(null);
  const previous = ref.current;
  if (previous === null) {
    ref.current = {
      state,
      placements,
      entrances: computeEntrances(null, state, placements, layout, viewKeys, step),
      exits: [],
    };
  } else if (previous.state !== state) {
    ref.current = {
      state,
      placements,
      entrances: computeEntrances(previous.state, state, placements, layout, viewKeys),
      exits: computeExits(previous.state, state, previous.placements, layout, viewKeys),
    };
  } else if (previous.placements !== placements) {
    ref.current = { ...previous, placements };
  }
  return ref.current as Transition;
}

function isOwnPile(source: CardSource, target: DropTarget): boolean {
  if (source.pile === "tableau")
    return target.pile === "tableau" && target.column === source.column;
  return source.pile === "foundation" && target.pile === "foundation";
}

const styles = StyleSheet.create({
  board: {
    flex: 1,
  },
  stock: {
    position: "absolute",
    zIndex: 500,
  },
  /** Above every card, also one in flight. */
  dealTouches: {
    ...StyleSheet.absoluteFill,
    zIndex: 3900,
  },
});
