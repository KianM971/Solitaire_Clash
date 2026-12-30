import type { CosmeticSlot } from "@solitaire-clash/shared";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { account, useAccount } from "../../lib/accountHooks";
import { Button } from "../../ui/Button";
import { CoinAmount } from "../../ui/CoinAmount";
import { Sheet } from "../../ui/Sheet";
import { SheetHeader } from "../../ui/SheetHeader";
import { colors, MAX_CONTENT_WIDTH, space, type } from "../../ui/theme";
import { useAnnouncement } from "../how-to-play/screenReader";
import { AccountDevPanel } from "./AccountDevPanel";
import { CoinBalance } from "./CoinBalance";
import { ItemArt } from "./ItemArt";
import { type CustomiseItem, offerFor, priceText, statusText } from "./items";

interface ItemPreviewProps {
  readonly slot: CosmeticSlot;
  readonly item: CustomiseItem;
  readonly onClose: () => void;
}

/** One item, large and in color, with its price. After buying it, the place to equip it. */
export function ItemPreview({ slot, item, onClose }: ItemPreviewProps) {
  const { width, height, fontScale } = useWindowDimensions();
  // Leaves room for the price and the button on a small phone.
  const size = Math.min(width - 2 * space.side, MAX_CONTENT_WIDTH - 2 * space.side, height * 0.4);
  const balanceBelow = fontScale > 1.3;
  return (
    // Not a sheet on top of the sheet: the content changes, so there is only one to close.
    <Sheet>
      <SheetHeader
        title={item.name}
        onBack={onClose}
        right={balanceBelow ? undefined : <CoinBalance />}
      />
      {balanceBelow && (
        <View style={styles.center}>
          <CoinBalance />
        </View>
      )}
      <View style={styles.center}>
        <ItemArt slot={slot} itemId={item.itemId} size={size} />
      </View>
      {item.product === null ? (
        <Yours slot={slot} item={item} onClose={onClose} />
      ) : (
        <ForSale product={item.product} />
      )}
      <AccountDevPanel />
    </Sheet>
  );
}

function ForSale({ product }: { product: NonNullable<CustomiseItem["product"]> }) {
  const connection = useAccount((state) => state.connection);
  const snapshot = useAccount((state) => state.account);
  const purchase = useAccount((state) => state.purchase);
  const { price } = product;
  const { canBuy, note } = offerFor(product, { connection, account: snapshot, purchase });
  useAnnouncement(note ?? "", note ?? "");
  return (
    <View style={styles.actions}>
      <View style={styles.center}>
        {price.currency === "coins" ? (
          <CoinAmount amount={price.amount} size="title" />
        ) : (
          <Text style={styles.price}>{priceText(price)}</Text>
        )}
      </View>
      {note !== null && <Text style={styles.note}>{note}</Text>}
      <Button
        label="Buy"
        kind="primary"
        disabled={!canBuy}
        onPress={() => account.buy(product.productId)}
      />
    </View>
  );
}

function Yours({ slot, item, onClose }: ItemPreviewProps) {
  const connection = useAccount((state) => state.connection);
  const equipping = useAccount((state) => state.equipping);
  const isEquipped = item.state === "equipped";
  const isWaiting = equipping?.failure === null;
  const problem = isEquipped ? null : statusText({ connection, equipping });
  const text = isEquipped ? "Equipped" : isWaiting ? "Equipping…" : (problem ?? "It's yours.");
  useAnnouncement(text, text);
  return (
    <View style={styles.actions}>
      <Text style={styles.note}>{text}</Text>
      {isEquipped ? (
        <Button label="Done" kind="primary" onPress={onClose} />
      ) : (
        <Button
          label="Equip"
          kind="primary"
          disabled={isWaiting || connection !== "connected"}
          onPress={() => account.equip(slot, item.itemId)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center" },
  actions: { gap: 16 },
  price: { ...type.title, color: colors.text },
  note: { ...type.body, color: colors.text, textAlign: "center" },
});
