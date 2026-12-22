import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { haptic } from "../../lib/haptics";
import { Chip } from "../../ui/Chip";
import { PressableScale } from "../../ui/PressableScale";
import { colors, maxScale, modeColors, space, type } from "../../ui/theme";
import { CHIP_SIZES, chipOffset, chipSize, DESIGN_WIDTH, dragPosition, snapIndex } from "./dock";
import { ModeSymbol } from "./ModeSymbol";
import { MODES, type Mode } from "./modes";

interface ModeDockProps {
  /** An index into `MODES`. */
  readonly selected: number;
  readonly onSelect: (index: number) => void;
  readonly onPlay: (mode: Mode) => void;
}

const LARGE = CHIP_SIZES[0];
/** With Reduce Motion the system setting makes this a jump. */
const SNAP = { damping: 22, stiffness: 240, mass: 0.8 };

/** The ways to play as a row of chips. Swipe or tap to select one, tap the large one to play. */
export function ModeDock({ selected, onSelect, onPlay }: ModeDockProps) {
  // Narrower phones get smaller chips. Wider screens keep the size.
  const scale = Math.min(useWindowDimensions().width / DESIGN_WIDTH, 1);
  const position = useSharedValue(selected);
  const start = useSharedValue(selected);

  const select = (index: number) => {
    if (index < 0 || index >= MODES.length) return;
    position.value = withSpring(index, SNAP);
    if (index !== selected) onSelect(index);
  };
  const settled = (index: number) => {
    if (index === selected) return;
    haptic("pickup");
    onSelect(index);
  };

  const pan = usePanGesture({
    // Sideways only, so the screen still scrolls, and not from the edge, where iOS goes back.
    activeOffsetX: [-10, 10],
    failOffsetY: [-12, 12],
    hitSlop: { left: -24 },
    onActivate: () => {
      "worklet";
      start.value = position.value;
    },
    onUpdate: (event) => {
      "worklet";
      position.value = dragPosition(start.value, event.translationX / scale, MODES.length);
    },
    onDeactivate: (event) => {
      "worklet";
      const speed = event.canceled ? 0 : event.velocityX / scale;
      const index = snapIndex(position.value, speed, MODES.length);
      position.value = withSpring(index, SNAP);
      scheduleOnRN(settled, index);
    },
  });

  const mode = MODES[selected];
  return (
    <GestureDetector gesture={pan}>
      <View style={styles.dock}>
        <View style={styles.pointer} />
        <View style={[styles.chips, { height: LARGE * scale }]}>
          {MODES.map((item, index) => (
            <ModeChip
              key={item.id}
              mode={item}
              index={index}
              position={position}
              scale={scale}
              selected={index === selected}
              onPress={() => (index === selected ? onPlay(item) : select(index))}
              onStep={(step) => select(index + step)}
            />
          ))}
        </View>
        {/* Each chip already says all of this to a screen reader. */}
        <View
          style={styles.texts}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={styles.name} maxFontSizeMultiplier={maxScale.large}>
            {mode?.name}
          </Text>
          <Text style={styles.detail}>{mode?.detail}</Text>
          <Text style={styles.action}>{mode?.ready ? "Tap the chip to play" : "Coming soon"}</Text>
        </View>
      </View>
    </GestureDetector>
  );
}

interface ModeChipProps {
  readonly mode: Mode;
  readonly index: number;
  readonly position: SharedValue<number>;
  readonly scale: number;
  readonly selected: boolean;
  readonly onPress: () => void;
  /** To the next mode (1) or the one before (-1). */
  readonly onStep: (step: 1 | -1) => void;
}

function ModeChip({ mode, index, position, scale, selected, onPress, onStep }: ModeChipProps) {
  const place = useAnimatedStyle(() => {
    const distance = index - position.value;
    return {
      transform: [
        { translateX: chipOffset(distance) * scale },
        { scale: (chipSize(distance) / LARGE) * scale },
      ],
    };
  });
  return (
    <Animated.View style={[styles.chip, { top: (LARGE * (scale - 1)) / 2 }, place]}>
      <PressableScale
        onPress={onPress}
        disabled={selected && !mode.ready}
        // The small chips shrink with their touch area, and need the room around them.
        hitSlop={selected ? 0 : 10}
        accessibilityLabel={`${mode.name}. ${mode.detail}${mode.ready ? "" : ". Coming soon"}`}
        accessibilityHint={selected ? (mode.ready ? "Plays this mode" : undefined) : "Selects"}
        accessibilityState={{ selected, disabled: selected && !mode.ready }}
        // The chip two modes on can be off the screen, so VoiceOver also steps with a flick up or
        // down on the selected one.
        accessibilityRole={selected ? "adjustable" : "button"}
        accessibilityActions={selected ? STEPS : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "increment") onStep(1);
          if (nativeEvent.actionName === "decrement") onStep(-1);
        }}
        style={!mode.ready && styles.notReady}
      >
        <Chip color={modeColors[mode.id]} size={LARGE}>
          <ModeSymbol id={mode.id} />
        </Chip>
      </PressableScale>
    </Animated.View>
  );
}

const STEPS = [{ name: "increment" }, { name: "decrement" }];

const styles = StyleSheet.create({
  dock: { alignItems: "center", gap: 18 },
  /** A triangle that points at the large chip. */
  pointer: {
    borderTopWidth: 9,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderTopColor: colors.text,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  chips: { width: "100%" },
  chip: { position: "absolute", left: "50%", marginLeft: -LARGE / 2 },
  notReady: { opacity: 0.45 },
  texts: { alignItems: "center", gap: 4, paddingHorizontal: space.side },
  name: { ...type.title, color: colors.text, textAlign: "center" },
  detail: { ...type.body, color: colors.textDim, textAlign: "center" },
  action: { ...type.small, color: colors.textDim, textAlign: "center", marginTop: 6 },
});
