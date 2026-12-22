import type { ReactNode } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { haptic } from "../lib/haptics";

interface PressableScaleProps extends Omit<PressableProps, "style" | "children" | "onPress"> {
  readonly onPress: () => void;
  readonly children: ReactNode;
  /** Of the part that shrinks. */
  readonly style?: StyleProp<ViewStyle>;
  /** Of the area that takes touches, for its place in a layout. */
  readonly outerStyle?: StyleProp<ViewStyle>;
  /** Off for buttons whose action has a vibration of its own. */
  readonly withHaptic?: boolean;
}

/** Gives in a little under the finger. With Reduce Motion the size changes at once. */
export function PressableScale({
  onPress,
  children,
  style,
  outerStyle,
  withHaptic = true,
  disabled,
  ...rest
}: PressableScaleProps) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      accessibilityState={{ disabled: disabled === true, ...rest.accessibilityState }}
      disabled={disabled}
      style={outerStyle}
      onPressIn={() => {
        scale.value = withTiming(0.97, { duration: 120 });
      }}
      onPressOut={() => {
        scale.value = withTiming(1, { duration: 120 });
      }}
      onPress={() => {
        if (withHaptic) haptic("pickup");
        onPress();
      }}
    >
      <Animated.View style={[style, animated]}>{children}</Animated.View>
    </Pressable>
  );
}
