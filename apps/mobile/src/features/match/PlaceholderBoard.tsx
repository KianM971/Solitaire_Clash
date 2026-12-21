/**
 * PLACEHOLDER BOARD. Replace with the shared board from src/features/board/ once it lands.
 *
 * The bare minimum to play a server match: it draws a VisibleState and turns taps into moves
 * through the engine's legal moves (boardInput.ts). Tap a card to play its best move; long-press a
 * card, then tap a column or the foundations, to choose where it goes.
 */
import {
  type Card,
  isRed,
  type Move,
  SUITS,
  type Suit,
  type VisibleState,
} from "@solitaire-clash/shared";
import { useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { colors } from "../../ui/theme.ts";
import { type BoardSource, type BoardTarget, moveTo, tapMove } from "./boardInput.ts";
import { rankLabel, SUIT_SYMBOLS } from "./format.ts";
import type { PendingReveal } from "./optimistic.ts";

const GAP = 4;
const PADDING = 8;

export interface PlaceholderBoardProps {
  readonly view: VisibleState;
  /** A move waiting for its cards from the server. Its source is drawn mid-flip. */
  readonly pendingReveal: PendingReveal | null;
  readonly disabled: boolean;
  readonly onMove: (move: Move) => void;
}

export function PlaceholderBoard({ view, pendingReveal, disabled, onMove }: PlaceholderBoardProps) {
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((width - PADDING * 2 - GAP * 6) / 7);
  const cardHeight = Math.round(cardWidth * 1.4);
  const [selected, setSelected] = useState<BoardSource | null>(null);

  const tap = (source: BoardSource) => {
    if (disabled) return;
    setSelected(null);
    const move = tapMove(view, source);
    if (move !== null) onMove(move);
  };
  const choose = (target: BoardTarget) => {
    if (disabled || selected === null) return false;
    const move = moveTo(view, selected, target);
    setSelected(null);
    if (move !== null) onMove(move);
    return true;
  };
  const select = (source: BoardSource) => {
    if (!disabled) setSelected(source);
  };
  const isSelected = (source: BoardSource) => JSON.stringify(selected) === JSON.stringify(source);

  const size = { width: cardWidth, height: cardHeight };
  const pending = pendingReveal?.move;
  const drawing = pending?.type === "draw";
  const waste = view.waste.at(-1);

  return (
    <View style={[styles.board, disabled && styles.disabled]}>
      <View style={styles.row}>
        <Pressable onPress={() => tap({ kind: "stock" })} accessibilityLabel="Stock">
          {view.stockCount > 0 ? (
            <CardBack size={size} label={String(view.stockCount)} />
          ) : (
            <Slot size={size} label="↺" />
          )}
        </Pressable>
        <Pressable
          onPress={() => tap({ kind: "waste" })}
          onLongPress={() => select({ kind: "waste" })}
          accessibilityLabel="Waste"
        >
          {drawing ? (
            // The face-down half of the flip; the face arrives with moveAccepted.
            <CardBack size={size} label="…" flipping />
          ) : waste !== undefined ? (
            <CardFace card={waste} size={size} selected={isSelected({ kind: "waste" })} />
          ) : (
            <Slot size={size} />
          )}
        </Pressable>
        <View style={{ width: cardWidth }} />
        {SUITS.map((suit: Suit) => {
          const rank = view.foundations[suit];
          const source: BoardSource = { kind: "foundation", suit };
          return (
            <Pressable
              key={suit}
              onPress={() => choose({ kind: "foundation" })}
              onLongPress={() => rank > 0 && select(source)}
              accessibilityLabel={`${suit} foundation`}
            >
              {rank === 0 ? (
                <Slot size={size} label={SUIT_SYMBOLS[suit]} />
              ) : (
                <CardFace card={{ suit, rank } as Card} size={size} selected={isSelected(source)} />
              )}
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.row, { minHeight: cardHeight * 4 }]}>
        {view.tableau.map((column, columnIndex) => {
          const flipsHere =
            pending !== undefined &&
            (pending.type === "tableauToTableau" || pending.type === "tableauToFoundation") &&
            pending.from === columnIndex;
          const movingCount = flipsHere
            ? pending.type === "tableauToTableau"
              ? pending.count
              : 1
            : 0;
          const step = Math.round(cardHeight * 0.28);
          return (
            <Pressable
              // biome-ignore lint/suspicious/noArrayIndexKey: columns are fixed positions
              key={columnIndex}
              style={{ width: cardWidth, minHeight: cardHeight * 3 }}
              onPress={() => choose({ kind: "tableau", column: columnIndex })}
              accessibilityLabel={`Column ${columnIndex + 1}`}
            >
              {column.faceDownCount === 0 && column.faceUp.length === 0 && <Slot size={size} />}
              {Array.from({ length: column.faceDownCount }, (_, index) => (
                <View
                  // biome-ignore lint/suspicious/noArrayIndexKey: face-down cards are anonymous
                  key={`down-${index}`}
                  style={[styles.stacked, { top: index * (step / 2) }]}
                >
                  <CardBack
                    size={size}
                    flipping={flipsHere && index === column.faceDownCount - 1}
                  />
                </View>
              ))}
              {column.faceUp.map((card, index) => {
                const count = column.faceUp.length - index;
                const source: BoardSource = { kind: "tableau", column: columnIndex, count };
                const moving = count <= movingCount;
                return (
                  <Pressable
                    key={`${card.suit}-${card.rank}`}
                    style={[
                      styles.stacked,
                      { top: column.faceDownCount * (step / 2) + index * step },
                      moving && styles.moving,
                    ]}
                    onPress={() => {
                      if (!choose({ kind: "tableau", column: columnIndex })) tap(source);
                    }}
                    onLongPress={() => select(source)}
                  >
                    <CardFace card={card} size={size} selected={isSelected(source)} />
                  </Pressable>
                );
              })}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface Size {
  readonly width: number;
  readonly height: number;
}

function CardFace({ card, size, selected }: { card: Card; size: Size; selected: boolean }) {
  const red = isRed(card.suit);
  return (
    <View style={[styles.card, styles.face, size, selected && styles.selected]}>
      <Text style={[styles.corner, red && styles.red]}>
        {rankLabel(card.rank)}
        {SUIT_SYMBOLS[card.suit]}
      </Text>
    </View>
  );
}

function CardBack({ size, label, flipping }: { size: Size; label?: string; flipping?: boolean }) {
  return (
    <View style={[styles.card, styles.back, size, flipping && styles.flipping]}>
      {label !== undefined && <Text style={styles.backLabel}>{label}</Text>}
    </View>
  );
}

function Slot({ size, label }: { size: Size; label?: string }) {
  return (
    <View style={[styles.card, styles.slot, size]}>
      {label !== undefined && <Text style={styles.slotLabel}>{label}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  board: { paddingHorizontal: PADDING, gap: 12 },
  disabled: { opacity: 0.6 },
  row: { flexDirection: "row", gap: GAP },
  stacked: { position: "absolute", left: 0 },
  card: { borderRadius: 5, borderWidth: 1 },
  face: { backgroundColor: colors.cardFace, borderColor: colors.cardEdge, padding: 2 },
  back: {
    backgroundColor: colors.cardBack,
    borderColor: colors.cardBackLine,
    alignItems: "center",
    justifyContent: "center",
  },
  flipping: { transform: [{ scaleX: 0.6 }], opacity: 0.8 },
  moving: { opacity: 0.5 },
  slot: {
    borderColor: colors.slot,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  selected: { borderColor: colors.accent, borderWidth: 2 },
  corner: { fontSize: 13, fontWeight: "700", color: colors.suitBlack },
  red: { color: colors.suitRed },
  backLabel: { color: colors.text, fontSize: 11, fontWeight: "600" },
  slotLabel: { color: colors.slotText, fontSize: 16 },
});
