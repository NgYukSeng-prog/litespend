import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

export function computeRemainingBalancePercent(
  currentBalanceMinor: number,
  periodSpentMinor: number
): number {
  const safeSpent = Math.max(0, periodSpentMinor);
  const baseline = currentBalanceMinor + safeSpent;
  if (baseline <= 0 || currentBalanceMinor <= 0) {
    return 0;
  }
  const pct = (currentBalanceMinor / baseline) * 100;
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function getRemainingBarColor(percent: number): string {
  if (percent > 50) return '#7CC4A8';
  if (percent >= 20) return '#F59E0B';
  return '#E07A5F';
}

export function RemainingBalanceBar({
  currentBalanceMinor,
  periodExpenseMinor,
}: {
  currentBalanceMinor: number;
  periodExpenseMinor: number;
}) {
  const { theme } = useTheme();
  const remainingPct = computeRemainingBalancePercent(
    currentBalanceMinor,
    periodExpenseMinor
  );
  const barColor = getRemainingBarColor(remainingPct);

  const anim = useRef(new Animated.Value(remainingPct)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: remainingPct,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [anim, remainingPct]);

  const widthInterpolated = anim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.caption, { color: theme.colors.textMuted }]}>
          Remaining Balance
        </Text>
        <Text style={[styles.pctText, { color: barColor }]}>
          {remainingPct}% left
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: theme.colors.surfaceMuted }]}>
        <Animated.View
          style={[
            styles.fill,
            {
              backgroundColor: barColor,
              width: widthInterpolated,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 5,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  caption: {
    fontSize: 11,
    fontWeight: '700',
  },
  pctText: {
    fontSize: 11,
    fontWeight: '800',
  },
  track: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 999,
  },
});
