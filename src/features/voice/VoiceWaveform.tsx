import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

interface VoiceWaveformProps {
  isRecording: boolean;
  /** Normalized metering level 0..1 */
  level: number;
  color: string;
}

const BAR_COUNT = 17;

function WaveformBar({
  index,
  isRecording,
  level,
  color,
}: {
  index: number;
  isRecording: boolean;
  level: number;
  color: string;
}) {
  const heightVal = useSharedValue(8);

  useEffect(() => {
    if (!isRecording) {
      heightVal.value = withSpring(8);
      return;
    }
    const centerBias = 1 - Math.abs(index - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
    const dynamicPeak = 14 + (level * 42 + 12) * (0.45 + centerBias * 0.55);
    heightVal.value = withRepeat(
      withSequence(
        withTiming(dynamicPeak, { duration: 180 + (index % 5) * 45 }),
        withTiming(10 + centerBias * 10, { duration: 200 + (index % 4) * 40 })
      ),
      -1,
      true
    );
  }, [isRecording, level, index, heightVal]);

  const animStyle = useAnimatedStyle(() => ({
    height: heightVal.value,
  }));

  return <Animated.View style={[styles.bar, { backgroundColor: color }, animStyle]} />;
}

export function VoiceWaveform({ isRecording, level, color }: VoiceWaveformProps) {
  return (
    <View style={styles.row}>
      {Array.from({ length: BAR_COUNT }).map((_, i) => (
        <WaveformBar
          key={i}
          index={i}
          isRecording={isRecording}
          level={level}
          color={color}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  bar: {
    width: 4,
    borderRadius: 999,
  },
});
