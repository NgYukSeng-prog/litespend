import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { PlansShowcase } from '../src/components/PlansShowcase';

export default function PlansModal() {
  const { theme } = useTheme();
  const router = useRouter();
  const safeDismiss = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };
  const { reason } = useLocalSearchParams<{ reason?: string }>();

  const reasonBanner =
    reason === 'history'
      ? 'Full All-Time activity history is included in Plus and Pro.'
      : reason === 'csv'
      ? 'CSV transaction export is included in Pro.'
      : null;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            LiteSpend Plans
          </Text>
          <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
            Compare monthly AI Voice tiers
          </Text>
        </View>
        <Pressable
          onPress={safeDismiss}
          style={[
            styles.closeBtn,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <X size={18} color={theme.colors.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {reasonBanner && (
          <View
            style={{
              backgroundColor: '#EAF6F0',
              borderColor: '#7CC4A8',
              borderWidth: 1,
              borderRadius: theme.radii.card,
              padding: 12,
              marginBottom: 14,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: '#2D3436' }}>
              {reasonBanner}
            </Text>
          </View>
        )}
        <PlansShowcase />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  title: { fontSize: 22, fontWeight: '800' },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: 16, paddingBottom: 40 },
});
