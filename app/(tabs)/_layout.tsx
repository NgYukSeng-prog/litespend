import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import {
  BarChart3,
  Home,
  Mic,
  PieChart,
  Plus,
  Settings,
  Sparkles,
  Wallet,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../src/theme/ThemeContext';
import { useAppData } from '../../src/state/AppDataContext';
import { UndoToastBanner } from '../../src/components/UndoToastBanner';

export default function TabsLayout() {
  const { theme } = useTheme();
  const { entitlement } = useAppData();
  const router = useRouter();

  const openManualAdd = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push('/transaction-modal');
  };

  const openVoiceLogger = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    router.push('/voice-modal');
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.colors.tabBarActive,
          tabBarInactiveTintColor: theme.colors.tabBarInactive,
          tabBarStyle: {
            backgroundColor: theme.colors.tabBarBg,
            borderTopColor: theme.colors.tabBarBorder,
            borderTopWidth: 1,
            height: 68,
            paddingBottom: 10,
            paddingTop: 6,
          },
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '600',
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="accounts"
          options={{
            title: 'Accounts',
            tabBarIcon: ({ color, size }) => <Wallet size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="analytics"
          options={{
            title: 'Analytics',
            tabBarIcon: ({ color, size }) => <BarChart3 size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="budgets"
          options={{
            title: 'Budgets',
            tabBarIcon: ({ color, size }) => <PieChart size={size} color={color} />,
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Settings',
            tabBarIcon: ({ color, size }) => <Settings size={size} color={color} />,
          }}
        />
      </Tabs>

      {/* Thumb-friendly Floating Action Cluster: Manual (+) & AI Voice Batch Logger (Mic) */}
      <View pointerEvents="box-none" style={styles.fabCluster}>
        <Pressable
          onPress={openManualAdd}
          accessibilityLabel="Add manual transaction"
          style={({ pressed }) => [
            styles.fabSecondary,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Plus size={22} color={theme.colors.textPrimary} />
        </Pressable>

        <Pressable
          onPress={openVoiceLogger}
          accessibilityLabel="Speak expenses with AI Voice Logger"
          style={({ pressed }) => [
            styles.fabVoice,
            {
              backgroundColor: theme.colors.voiceMicBg,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Mic size={22} color={theme.colors.voiceMicIcon} />
          <Text style={[styles.fabVoiceLabel, { color: theme.colors.voiceMicIcon }]}>
            Voice
          </Text>
          {!entitlement.isPro && (
            <View style={styles.proPill}>
              <Sparkles size={10} color="#FDE047" />
              <Text style={styles.proPillText}>PRO</Text>
            </View>
          )}
        </Pressable>
      </View>

      <UndoToastBanner />
    </View>
  );
}

const styles = StyleSheet.create({
  fabCluster: {
    position: 'absolute',
    right: 16,
    bottom: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fabSecondary: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  fabVoice: {
    height: 52,
    paddingHorizontal: 16,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabVoiceLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(0,0,0,0.28)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    marginLeft: 2,
  },
  proPillText: {
    color: '#FDE047',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
