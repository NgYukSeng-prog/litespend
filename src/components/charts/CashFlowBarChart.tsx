import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import type { CashFlowBucket } from '../../domain/accounting/analyticsEngine';
import { useTheme } from '../../theme/ThemeContext';

interface CashFlowBarChartProps {
  buckets: CashFlowBucket[];
  height?: number;
}

export function CashFlowBarChart({ buckets, height = 170 }: CashFlowBarChartProps) {
  const { theme } = useTheme();

  const maxVal = Math.max(
    1,
    ...buckets.flatMap((b) => [b.incomeMinor, Math.max(0, b.netExpenseMinor)])
  );

  const chartWidth = Math.max(280, buckets.length * 46);
  const plotHeight = height - 30;
  const groupWidth = chartWidth / Math.max(1, buckets.length);
  const barWidth = Math.min(14, (groupWidth - 10) / 2);

  return (
    <View style={styles.container}>
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: theme.colors.income }]} />
          <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Income</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: theme.colors.expense }]} />
          <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Net Expense</Text>
        </View>
      </View>

      <Svg width="100%" height={height} viewBox={`0 0 ${chartWidth} ${height}`}>
        {buckets.map((bucket, idx) => {
          const xCenter = idx * groupWidth + groupWidth / 2;
          const incH = Math.max(2, (bucket.incomeMinor / maxVal) * (plotHeight - 10));
          const expH = Math.max(
            2,
            (Math.max(0, bucket.netExpenseMinor) / maxVal) * (plotHeight - 10)
          );

          return (
            <React.Fragment key={`${bucket.label}_${idx}`}>
              <Rect
                x={xCenter - barWidth - 2}
                y={plotHeight - incH}
                width={barWidth}
                height={incH}
                rx={4}
                fill={theme.colors.income}
              />
              <Rect
                x={xCenter + 2}
                y={plotHeight - expH}
                width={barWidth}
                height={expH}
                rx={4}
                fill={theme.colors.expense}
              />
              <SvgText
                x={xCenter}
                y={height - 8}
                fontSize={10}
                fill={theme.colors.textMuted}
                textAnchor="middle"
              >
                {bucket.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  legendRow: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
