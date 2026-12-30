import type { Card, CosmeticSlot } from "@solitaire-clash/shared";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, radius } from "../../ui/theme";
import { CardBack, CardFront } from "../board/CardFaces";
import { suitSymbol } from "../board/cardFace";
import { cardRadius } from "../board/layout";
import { LOCKED_TABLE, tableLook } from "../board/looks";

interface ItemArtProps {
  readonly slot: CosmeticSlot;
  readonly itemId: string;
  /** Width and height of the area the art is for. It leaves room at the edges. */
  readonly size: number;
  readonly locked?: boolean;
}

const KING: Card = { suit: "spades", rank: 13 };
const QUEEN: Card = { suit: "hearts", rank: 12 };

/** A picture of an item, made of the same parts as the board. */
export function ItemArt({ slot, itemId, size, locked = false }: ItemArtProps) {
  // Only a picture: the name stands below or above it.
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {slot === "table" ? (
        <Table itemId={itemId} size={size} locked={locked} />
      ) : (
        <Pair size={size}>
          {(width, height, isFront) =>
            slot === "cardBack" ? (
              <CardBack width={width} height={height} itemId={itemId} locked={locked} />
            ) : (
              <CardFront
                card={isFront ? KING : QUEEN}
                width={width}
                height={height}
                itemId={itemId}
                locked={locked}
              />
            )
          }
        </Pair>
      )}
    </View>
  );
}

function Pair({
  size,
  children,
}: {
  size: number;
  children: (width: number, height: number, isFront: boolean) => ReactNode;
}) {
  const width = Math.round(size * 0.46);
  const height = Math.round(width * 1.42);
  const shape = { width, height, borderRadius: cardRadius(width) };
  return (
    <View style={styles.pair}>
      <View style={[styles.card, shape]}>{children(width, height, false)}</View>
      <View style={[styles.card, shape, { marginLeft: -Math.round(width * 0.48) }]}>
        {children(width, height, true)}
      </View>
    </View>
  );
}

const PILES = ["spades", "hearts", "clubs"] as const;

function Table({ itemId, size, locked }: { itemId: string; size: number; locked: boolean }) {
  const look = locked ? LOCKED_TABLE : tableLook(itemId);
  const width = Math.round(size * 0.18);
  const pile = {
    width,
    height: Math.round(width * 1.42),
    borderRadius: cardRadius(width),
    borderColor: look.slot,
  };
  return (
    <View
      style={[
        styles.table,
        { width: size * 0.76, height: size * 0.62, gap: size * 0.04 },
        { backgroundColor: look.color, backgroundImage: look.shade },
      ]}
    >
      {PILES.map((suit) => (
        <View key={suit} style={[styles.pile, pile]}>
          <Text allowFontScaling={false} style={{ color: look.slot, fontSize: width * 0.5 }}>
            {suitSymbol(suit)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: "row" },
  card: { boxShadow: "0 0 10px rgba(0,0,0,0.35)" },
  table: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.medium,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.line,
  },
  pile: { borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
