import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import Animated, { FadeInDown, ReduceMotion } from "react-native-reanimated";

const STAGGERED = 8;
const STEP_MS = 55;

/** A calm entrance for cards and rows: fade + a short rise, staggered for the first few rows only;
 * rows further down (or scrolled into view later) appear at once, so a long list never lags. It follows the phone's "reduce motion" setting. Wrap a
 * child with it; the child's own behaviour is unchanged. */
export function Enter({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View
      entering={FadeInDown.delay(index < STAGGERED ? index * STEP_MS : 0).duration(320).reduceMotion(ReduceMotion.System)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}
