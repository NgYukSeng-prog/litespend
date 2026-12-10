import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';
import type { AvatarId } from '../types/domain';

export interface AvatarMeta {
  id: AvatarId;
  label: string;
  bgColor: string;
  ringColor: string;
}

export const AVATAR_OPTIONS: AvatarMeta[] = [
  { id: 'shiba', label: 'Mochi Shiba', bgColor: '#FEF3C7', ringColor: '#F59E0B' },
  { id: 'cat', label: 'Luna Cat', bgColor: '#FCE7F3', ringColor: '#EC4899' },
  { id: 'piggy', label: 'Penny Piggy', bgColor: '#FFE4E6', ringColor: '#FB7185' },
  { id: 'fox', label: 'Foxy Mint', bgColor: '#FFEDD5', ringColor: '#EA580C' },
  { id: 'bear', label: 'Cocoa Bear', bgColor: '#F5E6D8', ringColor: '#92400E' },
  { id: 'astronaut', label: 'Astro Lite', bgColor: '#DBEAFE', ringColor: '#2563EB' },
  { id: 'owl', label: 'Sage Owl', bgColor: '#D1FAE5', ringColor: '#059669' },
  { id: 'sparkle', label: 'Aurora Star', bgColor: '#EDE9FE', ringColor: '#7C3AED' },
];

export function getAvatarMeta(id: AvatarId): AvatarMeta {
  return AVATAR_OPTIONS.find((a) => a.id === id) ?? AVATAR_OPTIONS[0];
}

interface AnimatedAvatarProps {
  avatarId: AvatarId;
  size?: number;
  animate?: boolean;
}

function AvatarArtwork({ id, size }: { id: AvatarId; size: number }) {
  switch (id) {
    case 'shiba':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Path d="M14 24 L18 10 L28 19 Z" fill="#D97706" />
          <Path d="M50 24 L46 10 L36 19 Z" fill="#D97706" />
          <Circle cx="32" cy="34" r="18" fill="#F59E0B" />
          <Ellipse cx="32" cy="39" rx="14" ry="11" fill="#FEF3C7" />
          <Circle cx="25" cy="31" r="2.4" fill="#1F2937" />
          <Circle cx="39" cy="31" r="2.4" fill="#1F2937" />
          <Circle cx="32" cy="36" r="2.6" fill="#1F2937" />
          <Path d="M29 40 Q32 43 35 40" stroke="#1F2937" strokeWidth="2" fill="none" strokeLinecap="round" />
        </Svg>
      );
    case 'cat':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Path d="M15 26 L17 11 L29 20 Z" fill="#EC4899" />
          <Path d="M49 26 L47 11 L35 20 Z" fill="#EC4899" />
          <Circle cx="32" cy="35" r="17" fill="#F472B6" />
          <Circle cx="25" cy="33" r="2.5" fill="#1F2937" />
          <Circle cx="39" cy="33" r="2.5" fill="#1F2937" />
          <Path d="M30 37 L34 37 L32 40 Z" fill="#BE185D" />
          <Path d="M14 35 L21 36 M14 39 L21 38 M50 35 L43 36 M50 39 L43 38" stroke="#9D174D" strokeWidth="1.8" strokeLinecap="round" />
        </Svg>
      );
    case 'piggy':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="18" cy="20" r="6" fill="#FB7185" />
          <Circle cx="46" cy="20" r="6" fill="#FB7185" />
          <Circle cx="32" cy="35" r="18" fill="#FDA4AF" />
          <Ellipse cx="32" cy="38" rx="9" ry="6.5" fill="#FB7185" />
          <Circle cx="28.5" cy="38" r="1.6" fill="#881337" />
          <Circle cx="35.5" cy="38" r="1.6" fill="#881337" />
          <Circle cx="24" cy="30" r="2.2" fill="#1F2937" />
          <Circle cx="40" cy="30" r="2.2" fill="#1F2937" />
        </Svg>
      );
    case 'fox':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Path d="M14 25 L19 10 L30 20 Z" fill="#EA580C" />
          <Path d="M50 25 L45 10 L34 20 Z" fill="#EA580C" />
          <Circle cx="32" cy="35" r="17" fill="#F97316" />
          <Path d="M16 36 Q32 52 48 36 Q32 40 16 36 Z" fill="#FFF7ED" />
          <Circle cx="25" cy="32" r="2.3" fill="#1F2937" />
          <Circle cx="39" cy="32" r="2.3" fill="#1F2937" />
          <Circle cx="32" cy="40" r="2.5" fill="#1F2937" />
        </Svg>
      );
    case 'bear':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="17" cy="20" r="6.5" fill="#92400E" />
          <Circle cx="47" cy="20" r="6.5" fill="#92400E" />
          <Circle cx="32" cy="35" r="18" fill="#B45309" />
          <Ellipse cx="32" cy="40" rx="8.5" ry="6.5" fill="#FDE68A" />
          <Circle cx="25" cy="31" r="2.4" fill="#1F2937" />
          <Circle cx="39" cy="31" r="2.4" fill="#1F2937" />
          <Circle cx="32" cy="38" r="2.4" fill="#1F2937" />
        </Svg>
      );
    case 'astronaut':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="32" cy="34" r="19" fill="#E2E8F0" />
          <Rect x="18" y="24" width="28" height="19" rx="9" fill="#1E3A8A" />
          <Circle cx="26" cy="33" r="2.2" fill="#93C5FD" />
          <Circle cx="38" cy="33" r="2.2" fill="#93C5FD" />
          <Path d="M27 38 Q32 41 37 38" stroke="#93C5FD" strokeWidth="2" fill="none" strokeLinecap="round" />
        </Svg>
      );
    case 'owl':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="32" cy="34" r="18" fill="#059669" />
          <Circle cx="25" cy="31" r="6.5" fill="#ECFDF5" />
          <Circle cx="39" cy="31" r="6.5" fill="#ECFDF5" />
          <Circle cx="25" cy="31" r="2.6" fill="#064E3B" />
          <Circle cx="39" cy="31" r="2.6" fill="#064E3B" />
          <Path d="M29 37 L35 37 L32 42 Z" fill="#F59E0B" />
        </Svg>
      );
    case 'sparkle':
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="32" cy="32" r="18" fill="#7C3AED" />
          <Path
            d="M32 17 L35.5 27.5 L46 31 L35.5 34.5 L32 45 L28.5 34.5 L18 31 L28.5 27.5 Z"
            fill="#FDE047"
          />
          <Circle cx="45" cy="21" r="2.5" fill="#F9A8D4" />
        </Svg>
      );
  }
}

export function AnimatedAvatar({
  avatarId,
  size = 44,
  animate = true,
}: AnimatedAvatarProps) {
  const meta = getAvatarMeta(avatarId);
  const floatY = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (!animate) {
      floatY.value = 0;
      pulse.value = 1;
      return;
    }
    floatY.value = withRepeat(
      withSequence(
        withTiming(-2.5, { duration: 1200 }),
        withTiming(2, { duration: 1200 })
      ),
      -1,
      true
    );
    pulse.value = withRepeat(
      withSequence(
        withTiming(1.04, { duration: 1400 }),
        withTiming(0.98, { duration: 1400 })
      ),
      -1,
      true
    );
  }, [animate, floatY, pulse]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }, { scale: pulse.value }],
  }));

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: meta.bgColor,
          borderColor: meta.ringColor,
        },
      ]}
    >
      <Animated.View style={animStyle}>
        <AvatarArtwork id={avatarId} size={size * 0.86} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
