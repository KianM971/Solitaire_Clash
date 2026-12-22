import { ScrollView, StyleSheet, Text } from "react-native";
import { PressableScale } from "./PressableScale";
import { colors, maxScale, space, type } from "./theme";

interface FilterPillsProps<T extends string> {
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

/** One of a few choices. Scrolls sideways if they do not fit, up to the edges of the sheet. */
export function FilterPills<T extends string>({ options, value, onChange }: FilterPillsProps<T>) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
      accessibilityRole="tablist"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <PressableScale
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.pill, selected && styles.selected]}
          >
            <Text style={styles.label} maxFontSizeMultiplier={maxScale.label}>
              {option.label}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginHorizontal: -space.side },
  row: { paddingHorizontal: space.side, gap: 8 },
  pill: {
    minHeight: 42,
    minWidth: 44,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderRadius: 21,
  },
  selected: { backgroundColor: colors.surfaceRaised },
  label: { ...type.body, color: colors.text },
});
