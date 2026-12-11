import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ThemeMode, ThemePreset } from '../types/domain';
import { getThemeTokens, type ThemeTokens } from './tokens';

const STORAGE_KEY_PRESET = '@litespend/theme_preset';
const STORAGE_KEY_MODE = '@litespend/theme_mode';

interface ThemeContextValue {
  theme: ThemeTokens;
  preset: ThemePreset;
  mode: ThemeMode;
  setPreset: (preset: ThemePreset) => void;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preset, setPresetState] = useState<ThemePreset>('pastel');
  const [mode, setModeState] = useState<ThemeMode>(systemScheme === 'dark' ? 'dark' : 'light');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_PRESET),
      AsyncStorage.getItem(STORAGE_KEY_MODE),
    ])
      .then(([savedPreset, savedMode]) => {
        if (!mounted) return;
        if (savedPreset === 'pastel' || savedPreset === 'minimal' || savedPreset === 'pink') {
          setPresetState(savedPreset);
        }
        if (savedMode === 'light' || savedMode === 'dark') {
          setModeState(savedMode);
        }
      })
      .catch(() => {
        // Ignore storage read failure; fallback to defaults
      });
    return () => {
      mounted = false;
    };
  }, []);

  const setPreset = useCallback((next: ThemePreset) => {
    setPresetState(next);
    void AsyncStorage.setItem(STORAGE_KEY_PRESET, next);
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void AsyncStorage.setItem(STORAGE_KEY_MODE, next);
  }, []);

  const toggleMode = useCallback(() => {
    setModeState((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      void AsyncStorage.setItem(STORAGE_KEY_MODE, next);
      return next;
    });
  }, []);

  const theme = useMemo(() => getThemeTokens(preset, mode), [preset, mode]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const bg = theme.colors.background;
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    let metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement('meta');
      metaTheme.setAttribute('name', 'theme-color');
      document.head.appendChild(metaTheme);
    }
    metaTheme.setAttribute('content', bg);
  }, [theme.colors.background]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, preset, mode, setPreset, setMode, toggleMode }),
    [theme, preset, mode, setPreset, setMode, toggleMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
