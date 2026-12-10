import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Google from 'expo-auth-session/providers/google';
import { CheckCircle2, ChevronDown, ChevronUp, Database, X } from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import {
  getGoogleOAuthConfig,
  isGoogleAuthConfigured,
  testNeonBackendHealth,
} from '../src/services/googleAuth';
import { AnimatedAvatar } from '../src/components/AnimatedAvatar';
import { AvatarPicker } from '../src/components/AvatarPicker';
import type { AvatarId } from '../src/types/domain';

export default function AuthModal() {
  const { theme } = useTheme();
  const {
    avatarId,
    backendApiUrl,
    loginWithEmail,
    signInWithGoogle,
    saveBackendApiUrl,
  } = useAppData();
  const router = useRouter();

  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState<AvatarId>(avatarId);
  const [submitting, setSubmitting] = useState(false);

  const [showServerBox, setShowServerBox] = useState(false);
  const [apiInput, setApiInput] = useState(backendApiUrl);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);

  const googleCfg = getGoogleOAuthConfig();
  const googleReady = isGoogleAuthConfigured();
  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: googleCfg.webClientId || 'unconfigured',
    iosClientId: googleCfg.iosClientId || undefined,
    androidClientId: googleCfg.androidClientId || undefined,
  });

  useEffect(() => {
    if (response?.type === 'success') {
      const idToken = response.authentication?.idToken ?? undefined;
      const accessToken = response.authentication?.accessToken ?? undefined;
      if (idToken || accessToken) {
        void signInWithGoogle({ idToken, accessToken })
          .then(() => router.back())
          .catch((err) =>
            Alert.alert('Google Sign-In Failed', err instanceof Error ? err.message : 'Error')
          );
      }
    }
  }, [response, signInWithGoogle, router]);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      await loginWithEmail({
        mode,
        email,
        password,
        name: mode === 'register' ? name : undefined,
        avatarId: selectedAvatar,
      });
      router.back();
    } catch (err) {
      Alert.alert('Account Error', err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestNeon = async () => {
    await saveBackendApiUrl(apiInput);
    const res = await testNeonBackendHealth(apiInput);
    setHealthStatus(res.message);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
          {mode === 'register' ? 'Create Account' : 'Sign In'}
        </Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <X size={22} color={theme.colors.textPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {/* Mode Switcher */}
        <View
          style={[
            styles.segmentBar,
            { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.pill },
          ]}
        >
          <Pressable
            onPress={() => setMode('register')}
            style={[
              styles.segmentBtn,
              {
                backgroundColor: mode === 'register' ? theme.colors.accent : 'transparent',
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text
              style={{
                fontWeight: '700',
                color: mode === 'register' ? theme.colors.accentText : theme.colors.textSecondary,
              }}
            >
              Create Account
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setMode('login')}
            style={[
              styles.segmentBtn,
              {
                backgroundColor: mode === 'login' ? theme.colors.accent : 'transparent',
                borderRadius: theme.radii.pill,
              },
            ]}
          >
            <Text
              style={{
                fontWeight: '700',
                color: mode === 'login' ? theme.colors.accentText : theme.colors.textSecondary,
              }}
            >
              Sign In
            </Text>
          </Pressable>
        </View>

        {/* Animated Avatar Selection on Registration */}
        {mode === 'register' && (
          <View style={{ gap: 10 }}>
            <View style={styles.previewRow}>
              <AnimatedAvatar avatarId={selectedAvatar} size={62} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                  Choose Your Animated Mascot
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>
                  Appears on your Home bar and syncs with your profile.
                </Text>
              </View>
            </View>
            <AvatarPicker selected={selectedAvatar} onSelect={setSelectedAvatar} />
          </View>
        )}

        {/* Email & Password Form */}
        <View style={{ gap: 10 }}>
          {mode === 'register' && (
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your Name (e.g. Ben)"
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />
          )}

          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="Email address"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                borderRadius: theme.radii.input,
              },
            ]}
          />

          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Password (min 6 characters)"
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                color: theme.colors.textPrimary,
                borderRadius: theme.radii.input,
              },
            ]}
          />

          <Pressable
            onPress={() => void handleSubmit()}
            disabled={submitting}
            style={[
              styles.primaryBtn,
              { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
            ]}
          >
            <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.accentText }}>
              {submitting
                ? 'Connecting…'
                : mode === 'register'
                ? 'Create Account & Continue'
                : 'Sign In'}
            </Text>
          </Pressable>
        </View>

        {/* Google Sign-In */}
        <View style={styles.orRow}>
          <View style={[styles.line, { backgroundColor: theme.colors.border }]} />
          <Text style={{ fontSize: 12, color: theme.colors.textMuted }}>OR</Text>
          <View style={[styles.line, { backgroundColor: theme.colors.border }]} />
        </View>

        <Pressable
          onPress={() => {
            if (!googleReady) {
              Alert.alert(
                'Google OAuth Client ID Needed',
                'Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env to enable Google pop-up sign-in, or sign in with Email & Password above.'
              );
              return;
            }
            void promptAsync();
          }}
          disabled={googleReady && !request}
          style={[
            styles.googleBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radii.button,
            },
          ]}
        >
          <Text style={{ fontWeight: '800', color: theme.colors.textPrimary }}>
            Continue with Google
          </Text>
        </Pressable>

        {/* NeonDB Backend Server URL Config */}
        <Pressable
          onPress={() => setShowServerBox((v) => !v)}
          style={styles.serverToggle}
        >
          <Database size={14} color={theme.colors.transfer} />
          <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary, flex: 1 }}>
            {backendApiUrl ? `NeonDB API: ${backendApiUrl}` : 'Connect NeonDB Backend Server (Optional)'}
          </Text>
          {showServerBox ? (
            <ChevronUp size={15} color={theme.colors.textMuted} />
          ) : (
            <ChevronDown size={15} color={theme.colors.textMuted} />
          )}
        </Pressable>

        {showServerBox && (
          <View
            style={[
              styles.serverCard,
              {
                backgroundColor: theme.colors.surfaceElevated,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
              Enter your deployed NeonDB API URL (or http://localhost:8787 when running `npm run api`). Leave blank for local device accounts.
            </Text>
            <TextInput
              value={apiInput}
              onChangeText={setApiInput}
              autoCapitalize="none"
              placeholder="https://your-litespend-api.vercel.app"
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />
            <Pressable
              onPress={() => void handleTestNeon()}
              style={[
                styles.testBtn,
                { backgroundColor: theme.colors.transfer, borderRadius: theme.radii.button },
              ]}
            >
              <CheckCircle2 size={15} color="#FFFFFF" />
              <Text style={{ fontWeight: '700', color: '#FFFFFF', fontSize: 13 }}>
                Save & Test NeonDB Connection
              </Text>
            </Pressable>
            {healthStatus && (
              <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>{healthStatus}</Text>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontSize: 22, fontWeight: '800' },
  scroll: { padding: 20, gap: 16, paddingBottom: 40 },
  segmentBar: { flexDirection: 'row', padding: 4 },
  segmentBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  primaryBtn: { paddingVertical: 14, alignItems: 'center' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { flex: 1, height: 1 },
  googleBtn: { borderWidth: 1, paddingVertical: 13, alignItems: 'center' },
  serverToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  serverCard: { borderWidth: 1, padding: 14, gap: 10 },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
});
