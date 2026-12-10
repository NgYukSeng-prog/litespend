import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { formatMoney } from '../domain/accounting/money';
import { useTheme } from '../theme/ThemeContext';
import type { Category, Transaction } from '../types/domain';

const PASTEL_PALETTE = ['#7CC4A8', '#F4977E', '#F6CA73', '#B8C0FF', '#A5B4C2'] as const;
const TRACK_COLOR = '#EAE4DC';

interface SliceItem {
  key: string;
  label: string;
  amountMinor: number;
  color: string;
  pct: number;
}

interface HomeStatRingProps {
  monthTransactions: Transaction[];
  categories: Category[];
  currency: string;
  moneyInMinor: number;
  moneyOutMinor: number;
  balanceMinor: number;
}

export function HomeStatRing({
  monthTransactions,
  categories,
  currency,
  moneyInMinor,
  moneyOutMinor,
  balanceMinor,
}: HomeStatRingProps) {
  const { theme } = useTheme();
  const [mode, setMode] = useState<'spending' | 'cashflow'>('spending');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const spendingSlices = useMemo<SliceItem[]>(() => {
    const byCat = new Map<string, number>();

    for (const tx of monthTransactions) {
      if (tx.status !== 'posted') continue;
      if (tx.type !== 'expense' && tx.type !== 'reimbursement') continue;
      const catName = (tx.categoryId && categoryMap.get(tx.categoryId)) || 'Other';
      const delta = tx.type === 'expense' ? tx.amountMinor : -tx.amountMinor;
      byCat.set(catName, (byCat.get(catName) ?? 0) + delta);
    }

    const sorted = Array.from(byCat.entries())
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1]);

    const total = sorted.reduce((acc, [, amt]) => acc + amt, 0);
    if (total <= 0) return [];

    const top = sorted.slice(0, 4);
    const restTotal = sorted.slice(4).reduce((acc, [, amt]) => acc + amt, 0);
    const combined = restTotal > 0 ? [...top, ['Other', restTotal] as [string, number]] : top;

    return combined.map(([label, amountMinor], idx) => ({
      key: `spend_${label}`,
      label,
      amountMinor,
      color: PASTEL_PALETTE[idx % PASTEL_PALETTE.length],
      pct: Math.round((amountMinor / total) * 100),
    }));
  }, [monthTransactions, categoryMap]);

  const cashflowSlices = useMemo<SliceItem[]>(() => {
    if (moneyInMinor <= 0 && moneyOutMinor <= 0) return [];

    if (moneyInMinor === 0 && moneyOutMinor > 0) {
      const remaining = Math.max(0, balanceMinor);
      const totalPool = moneyOutMinor + remaining;
      const spentPct = totalPool > 0 ? Math.round((moneyOutMinor / totalPool) * 100) : 100;
      return [
        {
          key: 'cf_out',
          label: 'Money Out',
          amountMinor: moneyOutMinor,
          color: '#F4977E',
          pct: spentPct,
        },
        ...(remaining > 0
          ? [
              {
                key: 'cf_rem',
                label: 'Remaining',
                amountMinor: remaining,
                color: TRACK_COLOR,
                pct: Math.max(0, 100 - spentPct),
              },
            ]
          : []),
      ];
    }

    const total = moneyInMinor + moneyOutMinor;
    const inPct = Math.round((moneyInMinor / total) * 100);
    return [
      {
        key: 'cf_in',
        label: 'Money In',
        amountMinor: moneyInMinor,
        color: '#7CC4A8',
        pct: inPct,
      },
      {
        key: 'cf_out',
        label: 'Money Out',
        amountMinor: moneyOutMinor,
        color: '#F4977E',
        pct: Math.max(0, 100 - inPct),
      },
    ];
  }, [moneyInMinor, moneyOutMinor, balanceMinor]);

  const activeSlices = mode === 'spending' ? spendingSlices : cashflowSlices;
  const activeSliceTotal = activeSlices.reduce((acc, s) => acc + s.amountMinor, 0);
  const selectedSlice =
    mode === 'spending' ? activeSlices.find((s) => s.key === selectedKey) ?? null : null;

  // Center readout
  let centerTitle = 'No activity yet';
  let centerPrimary = formatMoney(0, currency);
  let centerSub: string | null = null;

  if (mode === 'spending') {
    if (selectedSlice) {
      centerTitle = selectedSlice.label;
      centerPrimary = `${selectedSlice.pct}%`;
      centerSub = formatMoney(selectedSlice.amountMinor, currency);
    } else if (activeSliceTotal > 0) {
      centerTitle = 'Spent';
      centerPrimary = formatMoney(activeSliceTotal, currency);
    }
  } else {
    if (moneyInMinor === 0 && moneyOutMinor > 0) {
      const totalPool = moneyOutMinor + Math.max(0, balanceMinor);
      const pctSpent = totalPool > 0 ? Math.round((moneyOutMinor / totalPool) * 100) : 100;
      centerTitle = 'of balance spent';
      centerPrimary = `${pctSpent}%`;
    } else if (moneyInMinor > 0 || moneyOutMinor > 0) {
      const net = moneyInMinor - moneyOutMinor;
      centerTitle = 'Net';
      centerPrimary = `${net >= 0 ? '+' : '-'}${formatMoney(Math.abs(net), currency)}`;
    }
  }

  // SVG Ring geometry
  const size = 132;
  const strokeWidth = 15;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const gapLen = activeSlices.length > 1 ? 6 : 0;

  let cumulativeOffset = 0;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      {/* Header + Mode Toggle */}
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
          Spending & Cashflow
        </Text>
        <View
          style={[
            styles.togglePill,
            { backgroundColor: theme.colors.surfaceElevated, borderColor: theme.colors.border },
          ]}
        >
          {(['spending', 'cashflow'] as const).map((tab) => {
            const active = mode === tab;
            return (
              <Pressable
                key={tab}
                onPress={() => {
                  setMode(tab);
                  setSelectedKey(null);
                }}
                style={[
                  styles.toggleBtn,
                  active && { backgroundColor: theme.colors.surface },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: active ? '800' : '600',
                    color: active ? theme.colors.textPrimary : theme.colors.textMuted,
                  }}
                >
                  {tab === 'spending' ? 'Spending' : 'Cashflow'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Donut + Legend */}
      <View style={styles.bodyRow}>
        <View style={styles.ringWrap}>
          <Svg width={size} height={size}>
            <G rotation="-90" origin={`${size / 2}, ${size / 2}`}>
              {activeSlices.length === 0 ? (
                <Circle
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  stroke={TRACK_COLOR}
                  strokeWidth={strokeWidth}
                  fill="none"
                />
              ) : (
                activeSlices.map((slice) => {
                  const rawLen = (slice.amountMinor / activeSliceTotal) * circumference;
                  const arcLen = Math.max(4, rawLen - gapLen);
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += rawLen;

                  const isSelected = selectedSlice?.key === slice.key;
                  const dimmed = Boolean(selectedSlice && !isSelected);

                  return (
                    <Circle
                      key={slice.key}
                      cx={size / 2}
                      cy={size / 2}
                      r={radius}
                      stroke={slice.color}
                      strokeWidth={isSelected ? strokeWidth + 3 : strokeWidth}
                      strokeDasharray={`${arcLen} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap={activeSlices.length > 1 ? 'round' : 'butt'}
                      strokeOpacity={dimmed ? 0.35 : 1}
                      fill="none"
                      onPress={() => {
                        if (mode !== 'spending') return;
                        setSelectedKey((prev) => (prev === slice.key ? null : slice.key));
                      }}
                    />
                  );
                })
              )}
            </G>
          </Svg>

          <View style={styles.centerOverlay} pointerEvents="none">
            <Text
              numberOfLines={1}
              style={[
                styles.centerValue,
                {
                  color:
                    mode === 'cashflow' && moneyInMinor > 0
                      ? moneyInMinor - moneyOutMinor >= 0
                        ? theme.colors.income
                        : theme.colors.expense
                      : theme.colors.textPrimary,
                },
              ]}
            >
              {centerPrimary}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.centerLabel, { color: theme.colors.textMuted }]}
            >
              {centerTitle}
            </Text>
            {centerSub && (
              <Text
                numberOfLines={1}
                style={[styles.centerSub, { color: theme.colors.textSecondary }]}
              >
                {centerSub}
              </Text>
            )}
          </View>
        </View>

        {/* Legend */}
        <View style={styles.legendCol}>
          {activeSlices.length === 0 ? (
            <Text style={{ fontSize: 12, color: theme.colors.textMuted, lineHeight: 17 }}>
              Log an expense or income to see your monthly breakdown here.
            </Text>
          ) : (
            activeSlices.map((slice) => {
              const isSelected = selectedSlice?.key === slice.key;
              return (
                <Pressable
                  key={slice.key}
                  onPress={() => {
                    if (mode !== 'spending') return;
                    setSelectedKey((prev) => (prev === slice.key ? null : slice.key));
                  }}
                  style={[
                    styles.legendRow,
                    isSelected && {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderRadius: 8,
                    },
                  ]}
                >
                  <View style={styles.legendLeft}>
                    <View style={[styles.dot, { backgroundColor: slice.color }]} />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.legendName,
                        {
                          color: theme.colors.textPrimary,
                          fontWeight: isSelected ? '800' : '600',
                        },
                      ]}
                    >
                      {slice.label}
                    </Text>
                  </View>
                  <View style={styles.legendRight}>
                    <Text style={[styles.legendAmt, { color: theme.colors.textPrimary }]}>
                      {formatMoney(slice.amountMinor, currency)}
                    </Text>
                    <Text style={[styles.legendPct, { color: theme.colors.textMuted }]}>
                      {slice.pct}%
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
  },
  togglePill: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 999,
    padding: 2,
    gap: 2,
  },
  toggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  ringWrap: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerOverlay: {
    position: 'absolute',
    width: 92,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerValue: {
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  centerLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 1,
  },
  centerSub: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 1,
  },
  legendCol: {
    flex: 1,
    gap: 5,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 3,
    gap: 6,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendName: {
    fontSize: 12,
    flexShrink: 1,
  },
  legendRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendAmt: {
    fontSize: 12,
    fontWeight: '700',
  },
  legendPct: {
    fontSize: 11,
    fontWeight: '600',
    minWidth: 28,
    textAlign: 'right',
  },
});
