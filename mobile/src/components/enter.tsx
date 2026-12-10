import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";

/** A calm entrance for cards and rows: fade + a short rise, staggered by position (capped, so a
 * long list never makes anyone wait). It follows the phone's "reduce motion" setting. Wrap a
 * child with it; the child's own behaviour is unchanged. */
export function Enter({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index, 8) * 55).duration(320).reduceMotion(ReduceMotion.System)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}
