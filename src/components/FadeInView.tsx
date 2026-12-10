import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

interface FadeInViewProps {
  children: React.ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Calm, zero-bounce cubic ease-out micro-entrance (6px rise + soft opacity fade).
 */
export function FadeInView({ children, index = 0, style }: FadeInViewProps) {
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(6);

  useEffect(() => {
    const delayMs = Math.min(index, 5) * 25;
    const timing = { duration: 220, easing: Easing.out(Easing.cubic) };
    opacity.value = withDelay(delayMs, withTiming(1, timing));
    translateY.value = withDelay(delayMs, withTiming(0, timing));
  }, [index, opacity, translateY]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animStyle]}>{children}</Animated.View>;
}
