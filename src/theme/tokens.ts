/**
 * LiteSpend Dual Theme Engine
 *
 * Supports two curated aesthetics, each with verified high-contrast Light & Dark modes:
 * 1. "Soft Pastel" (Cute Mode)  -> warm cream/soft surfaces, pill-rounded cards, friendly palette
 * 2. "Crisp Minimal" (Pro Mode) -> clean fintech typography, sharp card hierarchy, muted neutrals
 */

import type { ThemeId, ThemeMode, ThemePreset } from '../types/domain';

export interface ThemeTokens {
  id: ThemeId;
  preset: ThemePreset;
  mode: ThemeMode;
  colors: {
    background: string;
    surface: string;
    surfaceElevated: string;
    surfaceMuted: string;
    border: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    accent: string;
    accentSoft: string;
    accentText: string;
    voiceMicBg: string;
    voiceMicIcon: string;
    expense: string;
    expenseSoft: string;
    income: string;
    incomeSoft: string;
    transfer: string;
    transferSoft: string;
    reimbursement: string;
    reimbursementSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
    tabBarBg: string;
    tabBarBorder: string;
    tabBarActive: string;
    tabBarInactive: string;
  };
  radii: {
    card: number;
    button: number;
    pill: number;
    input: number;
    sheet: number;
  };
  spacing: {
    cardPadding: number;
    sectionGap: number;
  };
}

export const THEMES: Record<ThemeId, ThemeTokens> = {
  'pastel-light': {
    id: 'pastel-light',
    preset: 'pastel',
    mode: 'light',
    colors: {
      background: '#FFF9F4',
      surface: '#FFFFFF',
      surfaceElevated: '#FFF3E8',
      surfaceMuted: '#F8EFE8',
      border: '#EFE2D6',
      textPrimary: '#2D2420',
      textSecondary: '#65554D',
      textMuted: '#8F7E75',
      accent: '#E07A5F',
      accentSoft: '#FCEAE4',
      accentText: '#FFFFFF',
      voiceMicBg: '#6C63FF',
      voiceMicIcon: '#FFFFFF',
      expense: '#D64550',
      expenseSoft: '#FDECEC',
      income: '#2B8A6E',
      incomeSoft: '#E6F6F0',
      transfer: '#4F7CAC',
      transferSoft: '#EAF2FA',
      reimbursement: '#8B5CF6',
      reimbursementSoft: '#F2ECFE',
      warning: '#C97B12',
      warningSoft: '#FEF4E2',
      danger: '#C8323E',
      dangerSoft: '#FDE8EA',
      tabBarBg: '#FFFFFF',
      tabBarBorder: '#EFE2D6',
      tabBarActive: '#E07A5F',
      tabBarInactive: '#9B8B82',
    },
    radii: {
      card: 24,
      button: 20,
      pill: 999,
      input: 18,
      sheet: 28,
    },
    spacing: {
      cardPadding: 18,
      sectionGap: 16,
    },
  },
  'pastel-dark': {
    id: 'pastel-dark',
    preset: 'pastel',
    mode: 'dark',
    colors: {
      background: '#1C1718',
      surface: '#272022',
      surfaceElevated: '#32292C',
      surfaceMuted: '#2E2528',
      border: '#3F3437',
      textPrimary: '#FDF6F0',
      textSecondary: '#D2C2BC',
      textMuted: '#9B8A84',
      accent: '#F29479',
      accentSoft: '#422B26',
      accentText: '#1C1718',
      voiceMicBg: '#8B83FF',
      voiceMicIcon: '#12101A',
      expense: '#F87171',
      expenseSoft: '#3D2226',
      income: '#4ADE80',
      incomeSoft: '#1D362A',
      transfer: '#7DD3FC',
      transferSoft: '#1E3140',
      reimbursement: '#C4B5FD',
      reimbursementSoft: '#2E2547',
      warning: '#FBBF24',
      warningSoft: '#3B2F18',
      danger: '#FB7185',
      dangerSoft: '#412028',
      tabBarBg: '#231D1F',
      tabBarBorder: '#3F3437',
      tabBarActive: '#F29479',
      tabBarInactive: '#9B8A84',
    },
    radii: {
      card: 24,
      button: 20,
      pill: 999,
      input: 18,
      sheet: 28,
    },
    spacing: {
      cardPadding: 18,
      sectionGap: 16,
    },
  },
  'minimal-light': {
    id: 'minimal-light',
    preset: 'minimal',
    mode: 'light',
    colors: {
      background: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceElevated: '#F1F5F9',
      surfaceMuted: '#EFF3F8',
      border: '#E2E8F0',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      accent: '#0F172A',
      accentSoft: '#E2E8F0',
      accentText: '#FFFFFF',
      voiceMicBg: '#2563EB',
      voiceMicIcon: '#FFFFFF',
      expense: '#DC2626',
      expenseSoft: '#FEE2E2',
      income: '#059669',
      incomeSoft: '#D1FAE5',
      transfer: '#2563EB',
      transferSoft: '#DBEAFE',
      reimbursement: '#7C3AED',
      reimbursementSoft: '#EDE9FE',
      warning: '#B45309',
      warningSoft: '#FEF3C7',
      danger: '#B91C1C',
      dangerSoft: '#FEE2E2',
      tabBarBg: '#FFFFFF',
      tabBarBorder: '#E2E8F0',
      tabBarActive: '#0F172A',
      tabBarInactive: '#64748B',
    },
    radii: {
      card: 12,
      button: 10,
      pill: 999,
      input: 10,
      sheet: 20,
    },
    spacing: {
      cardPadding: 16,
      sectionGap: 14,
    },
  },
  'minimal-dark': {
    id: 'minimal-dark',
    preset: 'minimal',
    mode: 'dark',
    colors: {
      background: '#090D16',
      surface: '#111827',
      surfaceElevated: '#1E293B',
      surfaceMuted: '#162032',
      border: '#263245',
      textPrimary: '#F8FAFC',
      textSecondary: '#CBD5E1',
      textMuted: '#94A3B8',
      accent: '#38BDF8',
      accentSoft: '#162F44',
      accentText: '#090D16',
      voiceMicBg: '#3B82F6',
      voiceMicIcon: '#FFFFFF',
      expense: '#F87171',
      expenseSoft: '#33191D',
      income: '#34D399',
      incomeSoft: '#113026',
      transfer: '#60A5FA',
      transferSoft: '#162844',
      reimbursement: '#A78BFA',
      reimbursementSoft: '#261D42',
      warning: '#FBBF24',
      warningSoft: '#332812',
      danger: '#F87171',
      dangerSoft: '#35181C',
      tabBarBg: '#0E1420',
      tabBarBorder: '#263245',
      tabBarActive: '#38BDF8',
      tabBarInactive: '#94A3B8',
    },
    radii: {
      card: 12,
      button: 10,
      pill: 999,
      input: 10,
      sheet: 20,
    },
    spacing: {
      cardPadding: 16,
      sectionGap: 14,
    },
  },
};

export function getThemeTokens(preset: ThemePreset, mode: ThemeMode): ThemeTokens {
  return THEMES[`${preset}-${mode}`];
}
