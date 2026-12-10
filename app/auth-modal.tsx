import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import Svg, { Path } from 'react-native-svg';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  X,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import {
  getGoogleOAuthConfig,
  testNeonBackendHealth,
} from '../src/services/googleAuth';
import { AnimatedAvatar } from '../src/components/AnimatedAvatar';
import { AvatarPicker } from '../src/components/AvatarPicker';
import { BrandLogo } from '../src/components/BrandLogo';
import type { AvatarId } from '../src/types/domain';
import { notify } from '../src/utils/notify';

const CUSTOM_GOOGLE_CLIENT_ID_KEY = '@litespend/custom_google_web_client_id';

if (Platform.OS === 'web') {
  WebBrowser.maybeCompleteAuthSession();
}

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
  const safeDismiss = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState<AvatarId>(avatarId);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const [showServerBox, setShowServerBox] = useState(false);
  const [apiInput, setApiInput] = useState(backendApiUrl);
  const [googleClientInput, setGoogleClientInput] = useState(
    getGoogleOAuthConfig().webClientId
  );
  const [healthStatus, setHealthStatus] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(CUSTOM_GOOGLE_CLIENT_ID_KEY)
      .then((val) => {
        if (val) setGoogleClientInput(val);
      })
      .catch(() => {});
  }, []);

  const googleCfg = getGoogleOAuthConfig();
  const activeWebClientId = googleClientInput.trim() || googleCfg.webClientId;
  const googleReady = Boolean(
    activeWebClientId || googleCfg.iosClientId || googleCfg.androidClientId
  );

  const webRedirectUri =
    Platform.OS === 'web' && typeof window !== 'undefined'
      ? window.location.pathname.startsWith('/litespend')
        ? `${window.location.origin}/litespend/auth-modal`
        : `${window.location.origin}/auth-modal`
      : undefined;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: activeWebClientId || 'unconfigured',
    iosClientId: googleCfg.iosClientId || undefined,
    androidClientId: googleCfg.androidClientId || undefined,
    redirectUri: webRedirectUri,
    extraParams: {
      prompt: 'select_account',
    },
  });

  useEffect(() => {
    if (!response) return;

    if (response.type === 'success') {
      const idToken = response.authentication?.idToken ?? undefined;
      const accessToken = response.authentication?.accessToken ?? undefined;
      if (!idToken && !accessToken) {
        setGoogleSubmitting(false);
        setFeedback({
          kind: 'error',
          text: 'Google Sign-In did not return an authentication token. Please try again.',
        });
        return;
      }
      setGoogleSubmitting(true);
      void signInWithGoogle({ idToken, accessToken })
        .then(() => {
          safeDismiss();
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
          setFeedback({ kind: 'error', text: msg });
          notify('Google Sign-In Failed', msg);
        })
        .finally(() => {
          setGoogleSubmitting(false);
        });
    } else if (response.type === 'error') {
      setGoogleSubmitting(false);
      const msg = response.error?.message ?? 'Google OAuth sign-in was rejected.';
      setFeedback({ kind: 'error', text: msg });
    } else if (
      response.type === 'dismiss' ||
      response.type === 'cancel' ||
      response.type === 'locked'
    ) {
      setGoogleSubmitting(false);
      setFeedback({
        kind: 'info',
        text: 'Google Sign-In was cancelled or the popup was closed. Please try again and select your account.',
      });
    }
  }, [response, signInWithGoogle, router]);

  const handleSubmit = async () => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await loginWithEmail({
        mode,
        email,
        password,
        name: mode === 'register' ? name : undefined,
        avatarId: selectedAvatar,
      });
      safeDismiss();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      setFeedback({ kind: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGooglePress = async () => {
    if (googleSubmitting) return;
    setFeedback(null);
    if (!googleReady) {
      if (__DEV__) {
        setShowServerBox(true);
      }
      setFeedback({
        kind: 'info',
        text: 'Google Sign-In is not configured for this build. Please use Email Sign In above.',
      });
      return;
    }
    if (!request) {
      setFeedback({
        kind: 'info',
        text: 'Preparing Google OAuth session—please tap Continue with Google again in a second.',
      });
      return;
    }
    setGoogleSubmitting(true);
    try {
      const res = await promptAsync();
      if (res.type === 'dismiss' || res.type === 'cancel' || res.type === 'locked') {
        setGoogleSubmitting(false);
      }
    } catch (err) {
      setGoogleSubmitting(false);
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to open Google Sign-In popup. Please allow popups and try again.';
      setFeedback({ kind: 'error', text: msg });
    }
  };

  const handleSaveAndTestConfig = async () => {
    await saveBackendApiUrl(apiInput);
    const cleanedGoogleId = googleClientInput.trim();
    if (cleanedGoogleId) {
      await AsyncStorage.setItem(CUSTOM_GOOGLE_CLIENT_ID_KEY, cleanedGoogleId);
    } else {
      await AsyncStorage.removeItem(CUSTOM_GOOGLE_CLIENT_ID_KEY);
    }
    if (apiInput.trim()) {
      const res = await testNeonBackendHealth(apiInput);
      setHealthStatus(res.message);
    } else {
      setHealthStatus('Saved OAuth Client ID (using local device storage).');
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <BrandLogo size={34} />
          <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
            {mode === 'register' ? 'Create Account' : 'Sign In'}
          </Text>
        </View>
        <Pressable onPress={safeDismiss} hitSlop={10}>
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
            onPress={() => {
              setMode('register');
              setFeedback(null);
            }}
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
            onPress={() => {
              setMode('login');
              setFeedback(null);
            }}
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

        {/* Visible Inline Feedback Banner (Works on iOS, Android, and Mobile Web) */}
        {feedback && (
          <View
            style={[
              styles.feedbackBanner,
              {
                backgroundColor:
                  feedback.kind === 'error' ? theme.colors.dangerSoft : theme.colors.warningSoft,
                borderRadius: theme.radii.input,
              },
            ]}
          >
            <AlertCircle
              size={16}
              color={feedback.kind === 'error' ? theme.colors.danger : theme.colors.warning}
            />
            <Text
              style={{
                flex: 1,
                fontSize: 13,
                fontWeight: '600',
                color: feedback.kind === 'error' ? theme.colors.danger : theme.colors.warning,
              }}
            >
              {feedback.text}
            </Text>
          </View>
        )}

        {/* Animated Avatar Selection on Registration */}
        {mode === 'register' && (
          <View style={{ gap: 10 }}>
            <View style={styles.previewRow}>
              <AnimatedAvatar avatarId={selectedAvatar} size={62} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: theme.colors.textPrimary }}>
                  Choose Your Cartoon Animation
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
          onPress={() => void handleGooglePress()}
          disabled={googleSubmitting}
          style={({ pressed }) => [
            styles.googleBtn,
            {
              backgroundColor: '#FFFFFF',
              borderColor: '#DADCE0',
              borderRadius: theme.radii.button,
              opacity: pressed || googleSubmitting ? 0.78 : 1,
            },
          ]}
        >
          {googleSubmitting ? (
            <ActivityIndicator size="small" color="#1F1F1F" />
          ) : (
            <Svg width={18} height={18} viewBox="0 0 24 24">
              <Path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <Path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <Path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <Path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </Svg>
          )}
          <Text style={styles.googleBtnText}>
            {googleSubmitting
              ? 'Signing in with Google…'
              : googleReady
              ? 'Continue with Google'
              : 'Continue with Google (Setup Required)'}
          </Text>
        </Pressable>

        {/* NeonDB Backend & Google OAuth Setup (Dev Only) */}
        {__DEV__ && (
          <>
            <Pressable
              onPress={() => setShowServerBox((v) => !v)}
              style={styles.serverToggle}
            >
              <Database size={14} color={theme.colors.transfer} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary, flex: 1 }}>
                {backendApiUrl
                  ? `NeonDB API: ${backendApiUrl}`
                  : 'Connect NeonDB Server & Google OAuth'}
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
            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
              1. Google OAuth Web Client ID (for Google Sign-In)
            </Text>
            <TextInput
              value={googleClientInput}
              onChangeText={setGoogleClientInput}
              autoCapitalize="none"
              placeholder="123456789-xxxx.apps.googleusercontent.com"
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

            <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}>
              2. NeonDB API Server URL (for Cloud Sync)
            </Text>
            <TextInput
              value={apiInput}
              onChangeText={setApiInput}
              autoCapitalize="none"
              placeholder="http://localhost:8787 or https://your-api.vercel.app"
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
              onPress={() => void handleSaveAndTestConfig()}
              style={[
                styles.testBtn,
                { backgroundColor: theme.colors.transfer, borderRadius: theme.radii.button },
              ]}
            >
              <CheckCircle2 size={15} color="#FFFFFF" />
              <Text style={{ fontWeight: '700', color: '#FFFFFF', fontSize: 13 }}>
                Save & Test Connection
              </Text>
            </Pressable>
            {healthStatus && (
              <Text style={{ fontSize: 12, color: theme.colors.textPrimary }}>{healthStatus}</Text>
            )}
          </View>
            )}
          </>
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
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
  },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  primaryBtn: { paddingVertical: 14, alignItems: 'center' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { flex: 1, height: 1 },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    paddingVertical: 13,
    paddingHorizontal: 16,
  },
  googleBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1F1F1F',
  },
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
