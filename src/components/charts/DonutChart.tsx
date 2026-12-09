import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import type { CategorySlice } from '../../domain/accounting/analyticsEngine';
import { formatMoney } from '../../domain/accounting/money';
import { useTheme } from '../../theme/ThemeContext';

interface DonutChartProps {
  slices: CategorySlice[];
  totalMinor: number;
  currency: string;
  size?: number;
  strokeWidth?: number;
}

export function DonutChart({
  slices,
  totalMinor,
  currency,
  size = 188,
  strokeWidth = 26,
}: DonutChartProps) {
  const { theme } = useTheme();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  const activeSlice = slices.find((s) => s.categoryId === selectedId) ?? null;

  let cumulativePercent = 0;

  return (
    <View style={styles.wrapper}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size}>
          <G rotation={-90} origin={`${center}, ${center}`}>
            <Circle
              cx={center}
              cy={center}
              r={radius}
              stroke={theme.colors.surfaceMuted}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            {slices.map((slice) => {
              const frac = slice.percentage / 100;
              const dashLength = Math.max(0, frac * circumference - 2);
              const dashOffset = -cumulativePercent * circumference;
              cumulativePercent += frac;
              const isSelected = slice.categoryId === selectedId;

              return (
                <Circle
                  key={slice.categoryId}
                  cx={center}
                  cy={center}
                  r={radius}
                  stroke={slice.color}
                  strokeWidth={isSelected ? strokeWidth + 5 : strokeWidth}
                  strokeDasharray={`${dashLength} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="butt"
                  fill="transparent"
                />
              );
            })}
          </G>
        </Svg>

        <View style={styles.centerOverlay} pointerEvents="none">
          <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
            {activeSlice ? activeSlice.categoryName : 'Net Spend'}
          </Text>
          <Text
            style={{ fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary, marginTop: 2 }}
            numberOfLines={1}
          >
            {formatMoney(activeSlice ? activeSlice.netSpendMinor : totalMinor, currency)}
          </Text>
          {activeSlice && (
            <Text style={{ fontSize: 11, fontWeight: '700', color: activeSlice.color }}>
              {activeSlice.percentage.toFixed(1)}%
            </Text>
          )}
        </View>
      </View>

      {/* Interactive Legend */}
      <View style={styles.legend}>
        {slices.map((slice) => {
          const isSelected = slice.categoryId === selectedId;
          return (
            <Pressable
              key={slice.categoryId}
              onPress={() =>
                setSelectedId((prev) => (prev === slice.categoryId ? null : slice.categoryId))
              }
              style={[
                styles.legendRow,
                {
                  backgroundColor: isSelected ? theme.colors.surfaceElevated : 'transparent',
                  borderRadius: 10,
                },
              ]}
            >
              <View style={[styles.dot, { backgroundColor: slice.color }]} />
              <Text
                style={{ flex: 1, fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary }}
                numberOfLines={1}
              >
                {slice.categoryName}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textMuted, marginRight: 8 }}>
                {slice.percentage.toFixed(0)}%
              </Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>
                {formatMoney(slice.netSpendMinor, currency)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', gap: 16 },
  centerOverlay: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: 115,
  },
  legend: { width: '100%', gap: 6 },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
