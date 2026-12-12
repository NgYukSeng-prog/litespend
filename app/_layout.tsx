import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useTheme } from '../src/theme/ThemeContext';
import { AppDataProvider, useAppData } from '../src/state/AppDataContext';

function RootNavigator() {
  const { theme } = useTheme();
  const { isReady, hasCompletedOnboarding } = useAppData();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!isReady) return;
    const rootSegment = segments[0];
    const isPublicOrOnboarding =
      rootSegment === 'onboarding' ||
      rootSegment === 'privacy' ||
      rootSegment === 'support';
    if (!hasCompletedOnboarding && !isPublicOrOnboarding) {
      router.replace('/onboarding');
    }
  }, [isReady, hasCompletedOnboarding, segments, router]);

  if (!isReady) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors.background,
        }}
      >
        <ActivityIndicator size="large" color={theme.colors.accent} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'none',
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'none' }} />
        <Stack.Screen
          name="transaction-modal"
          options={{ presentation: 'modal', animation: 'none' }}
        />
        <Stack.Screen
          name="account-modal"
          options={{ presentation: 'modal', animation: 'none' }}
        />
        <Stack.Screen
          name="voice-modal"
          options={{
            presentation: 'transparentModal',
            animation: 'none',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen
          name="auth-modal"
          options={{ presentation: 'modal', animation: 'none' }}
        />
        <Stack.Screen
          name="plans-modal"
          options={{ presentation: 'modal', animation: 'none' }}
        />
        <Stack.Screen name="privacy" options={{ animation: 'none' }} />
        <Stack.Screen name="support" options={{ animation: 'none' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppDataProvider>
            <RootNavigator />
          </AppDataProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
