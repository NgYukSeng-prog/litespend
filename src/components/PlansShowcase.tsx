import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Check, Sparkles } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';

interface TierDef {
  id: 'free' | 'plus' | 'pro';
  name: string;
  quotaLabel: string;
  badge?: string;
  features: string[];
  ctaLabel: string;
}

const TIERS: TierDef[] = [
  {
    id: 'free',
    name: 'Free',
    quotaLabel: '5 AI Voice parses / month',
    features: [
      'Manual logging & quick calculator',
      'Home donut stats, This Month & 7-Day summary',
      'Spending Limits & NeonDB cloud sync',
    ],
    ctaLabel: 'Current Plan',
  },
  {
    id: 'plus',
    name: 'Plus',
    quotaLabel: '50 AI Voice parses / month',
    badge: 'Most Popular',
    features: [
      'Everything in Free',
      'Full All-Time activity history',
      'Multi-item daily voice logging',
    ],
    ctaLabel: 'Choose Plus',
  },
  {
    id: 'pro',
    name: 'Pro',
    quotaLabel: '100 AI Voice parses / month',
    features: [
      'Everything in Plus',
      'CSV data export',
      'Highest monthly AI Voice allowance',
    ],
    ctaLabel: 'Choose Pro',
  },
];

export function PlansShowcase() {
  const { theme } = useTheme();
  const { entitlement } = useAppData();
  const { width } = useWindowDimensions();
  const isWide = width >= 840;
  const [upgradeNotice, setUpgradeNotice] = useState<string | null>(null);

  const activeTier = entitlement.planTier;
  const pctUsed =
    entitlement.isOwnerUnlimited || entitlement.monthlyLimit <= 0
      ? 100
      : Math.min(100, Math.round((entitlement.monthlyUsed / entitlement.monthlyLimit) * 100));

  return (
    <View style={{ gap: 14 }}>
      {/* Current Plan & Monthly Usage Card */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: '#7CC4A8',
            borderRadius: theme.radii.card,
          },
        ]}
      >
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Sparkles size={18} color="#7CC4A8" />
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary, flexShrink: 1 }}>
              Current Plan: {activeTier.toUpperCase()}
            </Text>
          </View>

          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: entitlement.isOwnerUnlimited ? '#EAF6F0' : theme.colors.surfaceMuted,
              },
            ]}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '800',
                color: entitlement.isOwnerUnlimited ? '#2F855A' : theme.colors.textSecondary,
              }}
            >
              {entitlement.isOwnerUnlimited
                ? 'Owner · Unlimited Testing'
                : `${activeTier.toUpperCase()} TIER`}
            </Text>
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary, flex: 1 }}>
              {entitlement.isOwnerUnlimited
                ? 'Unlimited Owner Testing active for this account'
                : `${entitlement.monthlyUsed} / ${entitlement.monthlyLimit} AI Voice parses used this month`}
            </Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceMuted }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${pctUsed}%`,
                  backgroundColor: '#7CC4A8',
                },
              ]}
            />
          </View>
        </View>
      </View>

      {upgradeNotice && (
        <View
          style={[
            styles.noticeBanner,
            { backgroundColor: '#EAF6F0', borderColor: '#7CC4A8', borderRadius: theme.radii.card },
          ]}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: '#2D3436', flex: 1 }}>
            {upgradeNotice}
          </Text>
        </View>
      )}

      {/* 3-Tier Comparison Cards */}
      <View style={[styles.tiersGrid, isWide && styles.tiersGridWide]}>
        {TIERS.map((tier) => {
          const isCurrent = activeTier === tier.id;
          const isPopular = Boolean(tier.badge);
          return (
            <View
              key={tier.id}
              style={[
                styles.tierCard,
                isWide && { flex: 1 },
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: isPopular ? '#7CC4A8' : theme.colors.border,
                  borderWidth: isPopular ? 1.5 : 1,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary }}>
                  {tier.name}
                </Text>
                {tier.badge && (
                  <View style={[styles.badgePill, { backgroundColor: '#EAF6F0' }]}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#2F855A' }}>
                      {tier.badge}
                    </Text>
                  </View>
                )}
              </View>

              <Text style={{ fontSize: 13, fontWeight: '800', color: '#3D9970' }}>
                {tier.quotaLabel}
              </Text>

              <View style={{ gap: 6, flex: 1 }}>
                {tier.features.map((feat) => (
                  <View key={feat} style={styles.featureRow}>
                    <Check size={14} color="#7CC4A8" />
                    <Text
                      style={{
                        fontSize: 12,
                        color: theme.colors.textSecondary,
                        flex: 1,
                        flexShrink: 1,
                        lineHeight: 17,
                      }}
                    >
                      {feat}
                    </Text>
                  </View>
                ))}
              </View>

              <Pressable
                disabled={isCurrent}
                onPress={() =>
                  setUpgradeNotice(
                    `${tier.name} plan upgrades are launching soon — beta access is currently active.`
                  )
                }
                style={[
                  styles.ctaBtn,
                  {
                    backgroundColor: isCurrent
                      ? theme.colors.surfaceMuted
                      : isPopular
                      ? '#7CC4A8'
                      : theme.colors.surfaceElevated,
                    borderColor: isCurrent ? theme.colors.border : isPopular ? '#7CC4A8' : theme.colors.border,
                    borderWidth: 1,
                    borderRadius: theme.radii.button,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '800',
                    color: isCurrent
                      ? theme.colors.textMuted
                      : isPopular
                      ? '#FFFFFF'
                      : theme.colors.textPrimary,
                  }}
                >
                  {isCurrent ? 'Current Plan' : tier.ctaLabel}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, padding: 16, gap: 12 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  noticeBanner: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tiersGrid: {
    flexDirection: 'column',
    gap: 12,
  },
  tiersGridWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tierCard: {
    padding: 16,
    gap: 10,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  ctaBtn: {
    marginTop: 4,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
