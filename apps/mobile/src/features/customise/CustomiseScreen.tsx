import type { CosmeticSlot } from "@solitaire-clash/shared";
import { useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { account, useAccount } from "../../lib/accountHooks";
import { useEquipped } from "../../lib/cosmeticsStorage";
import { CoinAmount } from "../../ui/CoinAmount";
import { FilterPills } from "../../ui/FilterPills";
import { ItemFrame } from "../../ui/ItemFrame";
import { Sheet } from "../../ui/Sheet";
import { colors, MAX_CONTENT_WIDTH, space, type } from "../../ui/theme";
import { useAnnouncement } from "../how-to-play/screenReader";
import { AccountDevPanel } from "./AccountDevPanel";
import { CoinBalance } from "./CoinBalance";
import { ItemArt } from "./ItemArt";
import { ItemPreview } from "./ItemPreview";
import { type CustomiseItem, itemsFor, priceText, statusText } from "./items";

const TITLES: Record<CosmeticSlot, string> = {
  cardFace: "Faces",
  cardBack: "Backs",
  table: "Tables",
};

const FILTERS = [
  { value: "all", label: "All" },
  { value: "owned", label: "Owned" },
] as const;

/** Tap something you own to use it, and something locked to look at it closely and buy it. */
export function CustomiseScreen({
  slot,
  initialFilter = "all",
}: {
  slot: CosmeticSlot;
  initialFilter?: "all" | "owned";
}) {
  const equipped = useEquipped(slot);
  const snapshot = useAccount((state) => state.account);
  const ownedItems = useAccount((state) => state.ownedItems);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>(initialFilter);
  /** Stays open after buying, so it can be equipped right there. */
  const { item } = useLocalSearchParams();
  const [openedId, setOpenedId] = useState<string | null>(typeof item === "string" ? item : null);
  useEffect(() => {
    account.refresh();
    return () => account.dismissResults();
  }, []);

  const items = itemsFor(slot, equipped, { account: snapshot, ownedItems });
  const opened = items.find(({ itemId }) => itemId === openedId);
  if (opened !== undefined) {
    return (
      <ItemPreview
        // A new sheet, so it starts at the top.
        key={opened.itemId}
        slot={slot}
        item={opened}
        onClose={() => {
          account.dismissResults();
          setOpenedId(null);
        }}
      />
    );
  }
  return (
    <ItemList
      slot={slot}
      items={filter === "all" ? items : items.filter(({ state }) => state !== "locked")}
      filter={<FilterPills options={FILTERS} value={filter} onChange={setFilter} />}
      onPress={({ itemId, state }) => {
        if (state === "locked") setOpenedId(itemId);
        // While offline this does nothing, but it is a good moment to try the connection again.
        else if (account.state.getState().connection === "offline") account.refresh();
        else account.equip(slot, itemId);
      }}
    />
  );
}

interface ItemListProps {
  readonly slot: CosmeticSlot;
  readonly items: readonly CustomiseItem[];
  readonly filter: ReactNode;
  readonly onPress: (item: CustomiseItem) => void;
}

function ItemList({ slot, items, filter, onPress }: ItemListProps) {
  const connection = useAccount((state) => state.connection);
  const equipping = useAccount((state) => state.equipping);
  const { width, fontScale } = useWindowDimensions();
  const status = statusText({ connection, equipping });
  useAnnouncement(status ?? "", status ?? "");

  // Half the row, like the frame around it.
  const size = (Math.min(width, MAX_CONTENT_WIDTH) - 2 * space.side - space.gap) / 2;
  // With large text there is no room for it beside the title.
  const balanceBelow = fontScale > 1.3;
  const waitingFor = equipping?.failure === null ? equipping.itemId : null;

  return (
    <Sheet title={TITLES[slot]} headerRight={balanceBelow ? undefined : <CoinBalance />}>
      {balanceBelow && (
        <View style={styles.balance}>
          <CoinBalance />
        </View>
      )}
      {filter}
      <Text style={styles.status}>{status ?? "Tap one you own to use it."}</Text>
      <View style={styles.items}>
        {items.map((item) => (
          <ItemFrame
            key={item.itemId}
            name={item.name}
            state={item.state}
            {...noteOf(item, item.itemId === waitingFor)}
            onPress={() => onPress(item)}
          >
            <ItemArt
              slot={slot}
              itemId={item.itemId}
              size={size}
              locked={item.state === "locked"}
            />
          </ItemFrame>
        ))}
      </View>
      <AccountDevPanel />
    </Sheet>
  );
}

function noteOf({ state, product }: CustomiseItem, isWaiting: boolean) {
  if (product !== null) {
    const { price } = product;
    return {
      note: price.currency === "coins" ? <Coins amount={price.amount} /> : priceText(price),
      noteLabel: `Locked. ${priceText(price)}`,
    };
  }
  const text = isWaiting ? "Equipping…" : state === "equipped" ? "Equipped" : "Owned";
  return { note: text, noteLabel: text };
}

function Coins({ amount }: { amount: number }) {
  return <CoinAmount amount={amount} size="small" />;
}

const styles = StyleSheet.create({
  balance: { alignItems: "center" },
  status: { ...type.body, color: colors.textDim },
  items: { flexDirection: "row", flexWrap: "wrap", columnGap: space.gap, rowGap: 20 },
});
