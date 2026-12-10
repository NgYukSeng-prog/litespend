import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  BarChart3,
  ChevronDown,
  Home,
  PieChart,
  Settings,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { AnimatedAvatar } from './AnimatedAvatar';

export type NavRouteKey = 'home' | 'analytics' | 'budgets' | 'settings';

const NAV_ITEMS: Array<{
  key: NavRouteKey;
  label: string;
  route: '/(tabs)' | '/(tabs)/analytics' | '/(tabs)/budgets' | '/(tabs)/settings';
  Icon: typeof Home;
}> = [
  { key: 'home', label: 'Home', route: '/(tabs)', Icon: Home },
  { key: 'analytics', label: 'Summary & Trends', route: '/(tabs)/analytics', Icon: BarChart3 },
  { key: 'budgets', label: 'Spending Limits', route: '/(tabs)/budgets', Icon: PieChart },
  { key: 'settings', label: 'Settings & Sync', route: '/(tabs)/settings', Icon: Settings },
];

export function TopNavMenu({ activeRoute }: { activeRoute: NavRouteKey }) {
  const { theme } = useTheme();
  const { authSession, avatarId } = useAppData();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const displayName = authSession ? authSession.user.name.split(' ')[0] : 'Menu';

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[
          styles.profilePill,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.radii.pill,
          },
        ]}
      >
        <AnimatedAvatar avatarId={authSession?.user.avatar_id ?? avatarId} size={28} />
        <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
          {displayName}
        </Text>
        <ChevronDown size={14} color={theme.colors.textMuted} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.dropdownCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            {NAV_ITEMS.map(({ key, label, route, Icon }) => {
              const isActive = key === activeRoute;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    setOpen(false);
                    if (!isActive) {
                      router.replace(route);
                    }
                  }}
                  style={[
                    styles.menuItem,
                    {
                      backgroundColor: isActive ? '#EAF6F0' : 'transparent',
                      borderRadius: 12,
                    },
                  ]}
                >
                  <Icon
                    size={16}
                    color={isActive ? '#3D9970' : theme.colors.textSecondary}
                  />
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: isActive ? '800' : '600',
                      color: isActive ? '#2D3436' : theme.colors.textPrimary,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function BackToHomeButton() {
  const { theme } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.replace('/(tabs)')}
      style={[
        styles.backBtn,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radii.pill,
        },
      ]}
    >
      <ArrowLeft size={14} color={theme.colors.textPrimary} />
      <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
        Home
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  profilePill: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 4,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20, 24, 28, 0.22)',
    alignItems: 'flex-end',
    paddingTop: 64,
    paddingRight: 16,
  },
  dropdownCard: {
    width: 224,
    borderWidth: 1,
    padding: 8,
    gap: 4,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  backBtn: {
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    alignSelf: 'flex-start',
  },
});
