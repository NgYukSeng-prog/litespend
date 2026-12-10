import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Cloud, Layers, Mic, PieChart, Sparkles } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeContext';
import { AppHeader } from '../../src/components/TopNavMenu';
import { BrandLogo } from '../../src/components/BrandLogo';

const DIFFERENCES = [
  {
    Icon: Mic,
    color: '#7CC4A8',
    title: 'Speak Naturally, Log Multiple at Once',
    body: 'Say multiple expenses in one sentence—AI extracts clean titles, amounts, and categories automatically.',
  },
  {
    Icon: Layers,
    color: '#F4977E',
    title: 'No Wallet-Juggling Friction',
    body: 'Focus on your real balance, cashflow, and spending breakdown without manually reconciling Cash, Bank, and E-Wallet balances.',
  },
  {
    Icon: PieChart,
    color: '#F6CA73',
    title: 'Calm Pastel Clarity',
    body: 'Interactive donut charts and clean daily logs built for quick daily check-ins, not bloated spreadsheets.',
  },
  {
    Icon: Cloud,
    color: '#B8C0FF',
    title: 'Seamless Cross-Device Sync',
    body: 'Log on mobile while out, review trends and export CSV on desktop anytime.',
  },
];

export default function AboutScreen() {
  const { theme } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scroll, { flexGrow: 1 }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader activeRoute="about" />

        {/* Hero Card */}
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BrandLogo size={46} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 20, fontWeight: '800', color: theme.colors.textPrimary }}>
                Meet LiteSpend
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: '#3D9970' }}>
                Heavy tracking, made lite.
              </Text>
            </View>
          </View>
          <Text style={{ fontSize: 14, color: theme.colors.textSecondary, lineHeight: 21 }}>
            LiteSpend is a calm, voice-first AI personal budget app designed to log everyday
            spending in seconds instead of minutes.
          </Text>
        </View>

        {/* How LiteSpend Is Different */}
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
          How LiteSpend Is Different
        </Text>
        <View style={{ gap: 10 }}>
          {DIFFERENCES.map(({ Icon, color, title, body }) => (
            <View
              key={title}
              style={[
                styles.diffCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              <View style={[styles.iconCircle, { backgroundColor: `${color}28` }]}>
                <Icon size={18} color={color} />
              </View>
              <View style={{ flex: 1, flexShrink: 1, gap: 3 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.textPrimary, flexShrink: 1 }}>
                  {title}
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, lineHeight: 19, flexShrink: 1 }}>
                  {body}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Built by LiteWork Group */}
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#7CC4A8" />
            <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
              Built by LiteWork Group
            </Text>
          </View>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary, lineHeight: 20 }}>
            LiteWork Group is a product-focused software studio building lightweight, practical AI
            tools that take the repetitive friction out of everyday personal and work
            routines—starting with effortless money management in LiteSpend.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 120, gap: 14 },
  card: { borderWidth: 1, padding: 16, gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  diffCard: {
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
