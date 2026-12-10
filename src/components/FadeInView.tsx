import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

interface FadeInViewProps {
  children: React.ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
}

/** Smooth staggered slide-up + fade entrance for cards and list rows. */
export function FadeInView({ children, index = 0, style }: FadeInViewProps) {
  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index, 8) * 55).duration(380).springify().damping(18)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}
