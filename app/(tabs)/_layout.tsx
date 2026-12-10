import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Mic, Plus } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeContext';
import { UndoToastBanner } from '../../src/components/UndoToastBanner';
import { PressableScale } from '../../src/components/PressableScale';

export default function TabsLayout() {
  const { theme } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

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
          animation: 'shift',
          tabBarStyle: { display: 'none' },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="accounts" options={{ href: null, title: 'Wallets' }} />
        <Tabs.Screen name="analytics" options={{ title: 'Summary' }} />
        <Tabs.Screen name="budgets" options={{ title: 'Limits' }} />
        <Tabs.Screen name="about" options={{ href: null, title: 'About Us' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>

      {/* Clean Bottom-Right Floating Action Dock */}
      <View
        pointerEvents="box-none"
        style={[styles.fabCluster, { bottom: Math.max(20, insets.bottom + 14) }]}
      >
        <PressableScale
          onPress={openManualAdd}
          accessibilityLabel="Add manual transaction"
          style={[
            styles.fabSecondary,
            {
              backgroundColor: '#FAF6F2',
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Plus size={20} color="#2D3436" />
        </PressableScale>

        <PressableScale
          onPress={openVoiceLogger}
          accessibilityLabel="Speak expenses with AI Voice Logger"
          style={[
            styles.fabVoice,
            {
              backgroundColor: '#7CC4A8',
            },
          ]}
        >
          <Mic size={19} color="#FFFFFF" />
          <Text style={[styles.fabVoiceLabel, { color: '#FFFFFF' }]}>
            Speak
          </Text>
        </PressableScale>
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
