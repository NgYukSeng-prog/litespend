import React, { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  BarChart3,
  ChevronDown,
  Home,
  Info,
  Menu,
  PieChart,
  Settings,
  Sparkles,
} from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';
import { useAppData } from '../state/AppDataContext';
import { AnimatedAvatar } from './AnimatedAvatar';
import { BrandLogo } from './BrandLogo';

export type NavRouteKey = 'home' | 'analytics' | 'budgets' | 'plans' | 'about' | 'settings';

const NAV_ITEMS: Array<{
  key: NavRouteKey;
  label: string;
  route:
    | '/(tabs)'
    | '/(tabs)/analytics'
    | '/(tabs)/budgets'
    | '/plans-modal'
    | '/(tabs)/about'
    | '/(tabs)/settings';
  Icon: typeof Home;
  isModal?: boolean;
}> = [
  { key: 'home', label: 'Home', route: '/(tabs)', Icon: Home },
  { key: 'analytics', label: 'Summary & Trends', route: '/(tabs)/analytics', Icon: BarChart3 },
  { key: 'budgets', label: 'Spending Limits', route: '/(tabs)/budgets', Icon: PieChart },
  { key: 'plans', label: 'Manage My Plan', route: '/plans-modal', Icon: Sparkles, isModal: true },
  { key: 'about', label: 'About Us', route: '/(tabs)/about', Icon: Info },
  { key: 'settings', label: 'Settings', route: '/(tabs)/settings', Icon: Settings },
];

export function TopNavMenu({ activeRoute }: { activeRoute: NavRouteKey }) {
  const { theme } = useTheme();
  const { authSession, avatarId } = useAppData();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const displayName = authSession ? authSession.user.name.split(' ')[0] : 'Sign in';
  const isSettings = activeRoute === 'settings';

  return (
    <View style={styles.rightCluster}>
      {/* 1. Direct Profile / Settings Shortcut */}
      <Pressable
        onPress={() => {
          if (!authSession) {
            router.push('/auth-modal');
          } else if (!isSettings) {
            router.replace('/(tabs)/settings');
          }
        }}
        accessibilityLabel="Open Profile & Settings"
        style={[
          styles.profilePill,
          {
            backgroundColor: theme.colors.surface,
            borderColor: isSettings ? '#7CC4A8' : theme.colors.border,
            borderWidth: isSettings ? 1.5 : 1,
            borderRadius: theme.radii.pill,
          },
        ]}
      >
        <AnimatedAvatar avatarId={authSession?.user.avatar_id ?? avatarId} size={26} />
        <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
          {displayName}
        </Text>
      </Pressable>

      {/* 2. Hamburger Menu Button (≡) */}
      <Pressable
        onPress={() => setMenuOpen(true)}
        accessibilityLabel="Open navigation menu"
        style={[
          styles.hamburgerBtn,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          },
        ]}
      >
        <Menu size={18} color={theme.colors.textPrimary} />
      </Pressable>

      {menuOpen && (
        <Modal
          visible={menuOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setMenuOpen(false)}
        >
        <Pressable style={styles.backdrop} onPress={() => setMenuOpen(false)}>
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
            {NAV_ITEMS.map(({ key, label, route, Icon, isModal }) => {
              const isActive = key === activeRoute;
              return (
                <Pressable
                  key={key}
                  onPress={() => {
                    setMenuOpen(false);
                    if (isModal) {
                      router.push(route);
                    } else if (!isActive) {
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
      )}
    </View>
  );
}

export function AppHeader({
  activeRoute,
  subtitle,
  showSubtitleChevron,
  onSubtitlePress,
}: {
  activeRoute: NavRouteKey;
  subtitle?: string;
  showSubtitleChevron?: boolean;
  onSubtitlePress?: () => void;
}) {
  const { theme } = useTheme();
  const router = useRouter();

  return (
    <View
      style={[
        styles.headerRow,
        Platform.OS === 'web'
          ? ({
              paddingTop: 'max(12px, env(safe-area-inset-top))',
              backgroundColor: theme.colors.background,
            } as any)
          : { backgroundColor: theme.colors.background },
      ]}
    >
      <View style={styles.brandLeft}>
        <Pressable
          onPress={() => {
            if (activeRoute !== 'home') {
              router.replace('/(tabs)');
            }
          }}
          accessibilityLabel="Go to LiteSpend Home"
          style={styles.logoPressable}
        >
          <BrandLogo size={36} />
          <View>
            <Text style={[styles.brandTitle, { color: theme.colors.textPrimary }]}>
              LiteSpend
            </Text>
            {subtitle && !onSubtitlePress && (
              <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
                {subtitle}
              </Text>
            )}
          </View>
        </Pressable>

        {subtitle && onSubtitlePress && (
          <Pressable onPress={onSubtitlePress} style={styles.ledgerTrigger}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textMuted }}>
              {subtitle}
            </Text>
            {showSubtitleChevron && (
              <ChevronDown size={13} color={theme.colors.textMuted} />
            )}
          </Pressable>
        )}
      </View>

      <TopNavMenu activeRoute={activeRoute} />
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  logoPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  ledgerTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  profilePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 5,
    paddingRight: 11,
    paddingVertical: 4,
  },
  hamburgerBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
});
