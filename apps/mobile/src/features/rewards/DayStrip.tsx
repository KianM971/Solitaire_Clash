import type { DailyReward } from "@solitaire-clash/shared";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { colors, maxScale, radius, tileFill, type } from "../../ui/theme";
import { CheckMark } from "./CheckMark";
import { type StripDay, stripDays } from "./daily";

/** The days of the cycle side by side, or in two rows with large text. */
export function DayStrip({ daily }: { daily: DailyReward }) {
  const twoRows = useWindowDimensions().fontScale > 1.3;
  return (
    <View style={[styles.strip, twoRows && styles.twoRows]}>
      {stripDays(daily).map((day) => (
        <View
          key={day.day}
          style={[styles.day, day.isLast && styles.lastDay, twoRows && styles.dayInTwoRows]}
          accessible
          accessibilityLabel={day.label}
        >
          <View style={[styles.cell, day.isLast && styles.last, day.isToday && styles.today]}>
            <Content day={day} />
          </View>
          <Text
            style={[styles.number, day.isToday && styles.numberToday]}
            maxFontSizeMultiplier={maxScale.label}
          >
            {day.day}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Content({ day }: { day: StripDay }) {
  const { amounts, more, claimed } = day;
  const text = [styles.amountText, (day.isToday || day.isLast) && styles.bright];
  return (
    <>
      {claimed && amounts.length === 0 && <Check />}
      {amounts.map(({ currency, amount }, index) => (
        <View key={currency} style={styles.amount}>
          {claimed && index === 0 ? (
            <Check />
          ) : (
            <View style={currency === "coins" ? styles.coin : styles.gem} />
          )}
          <Text
            style={text}
            maxFontSizeMultiplier={maxScale.label}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {amount}
          </Text>
        </View>
      ))}
      {(more || amounts.length === 0) && (
        <Text style={text} maxFontSizeMultiplier={maxScale.label}>
          {amounts.length === 0 ? "?" : "+"}
        </Text>
      )}
    </>
  );
}

const ICON = 12;

/** Larger than the coin it replaces, but it takes the same room. */
function Check() {
  return (
    <View style={styles.check}>
      <CheckMark size={16} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: "row", gap: 4 },
  twoRows: { flexWrap: "wrap", gap: 8 },
  day: { flex: 1, gap: 6 },
  lastDay: { flex: 1.35 },
  /** Four, and then three with a wide last one. */
  dayInTwoRows: { flexGrow: 1, flexShrink: 0, flexBasis: "21%" },
  cell: {
    flexGrow: 1,
    minHeight: 72,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    borderRadius: radius.small,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundImage: tileFill,
  },
  last: {
    borderColor: colors.lockedLine,
    backgroundImage: `linear-gradient(to bottom, ${colors.lockedLine}, ${colors.tileBottom})`,
  },
  today: { borderColor: colors.warning },
  check: { height: ICON, justifyContent: "center" },
  amount: { alignItems: "center", gap: 4, maxWidth: "100%" },
  coin: { width: ICON, height: ICON, borderRadius: ICON / 2, backgroundColor: colors.warning },
  gem: {
    width: 9,
    height: 9,
    marginVertical: 2,
    borderRadius: 1.5,
    backgroundColor: colors.text,
    transform: [{ rotate: "45deg" }],
  },
  amountText: { ...type.small, color: colors.textDim, fontVariant: ["tabular-nums"] },
  bright: { color: colors.text },
  number: { ...type.small, color: colors.textDim, textAlign: "center" },
  numberToday: { color: colors.warning },
});
