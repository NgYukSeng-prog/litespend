import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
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
import {
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  Mic,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import { formatMoney, getCurrencyInfo, toMinorUnits } from '../src/domain/accounting/money';
import { getTodayIso } from '../src/utils/id';
import type { TransactionType } from '../src/types/domain';
import {
  buildDraftItemsFromVoiceResponse,
  draftsToCommitTransactions,
  parseTranscriptLocally,
  parseVoiceTransactions,
  VoiceApiError,
  type DraftTransactionItem,
} from '../src/features/voice/voiceParser';
import { isFreeLiveSttSupported } from '../src/features/voice/freeStt';
import {
  isWebWavRecorderSupported,
  startWebWavRecorder,
  type WavRecorderHandle,
} from '../src/features/voice/wavRecorder';
import {
  cancelNativeRecorder,
  MONO_VOICE_RECORDING_OPTIONS,
  NATIVE_MAX_DURATION_MS,
  requestNativeMicPermission,
  stopAndCleanupNativeRecorder,
} from '../src/features/voice/nativeRecorder';
import { VoiceWaveform } from '../src/features/voice/VoiceWaveform';
import { CategoryIcon } from '../src/components/CategoryIcon';
import { notify } from '../src/utils/notify';

type ModalStage = 'paywall' | 'recording' | 'parsing' | 'confirm';

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const TYPE_LABELS: Record<TransactionType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  reimbursement: 'Split Back',
};
const TYPE_CYCLE: TransactionType[] = ['expense', 'income', 'transfer', 'reimbursement'];

const SAMPLE_PHRASES: Array<{ icon: string; text: string }> = [
  {
    icon: '🍜',
    text: 'Spent 15.50 on lunch with e-wallet, and 42 for transport on credit card',
  },
  {
    icon: '☕',
    text: 'Coffee 6.50, groceries 38, and John paid me back 20 for dinner yesterday',
  },
];

export default function VoiceModal() {
  const { theme } = useTheme();
  const {
    activeLedger,
    accounts,
    categories,
    entitlement,
    authSession,
    backendApiUrl,
    toggleDevPro,
    recordVoiceTrialUse,
    commitBatch,
  } = useAppData();
  const router = useRouter();

  const canUseVoice = entitlement.isPro || entitlement.trialRemaining > 0;
  const [stage, setStage] = useState<ModalStage>(
    canUseVoice ? 'recording' : 'paywall'
  );
  const [transcriptInput, setTranscriptInput] = useState('');
  const [originalTranscript, setOriginalTranscript] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftTransactionItem[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [meterLevel, setMeterLevel] = useState(0.35);
  const [isLiveListening, setIsLiveListening] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [categoryPickerDraftId, setCategoryPickerDraftId] = useState<string | null>(null);
  const [transcriptFocused, setTranscriptFocused] = useState(false);

  const audioRecorder = useAudioRecorder(MONO_VOICE_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(audioRecorder, 150);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxRecordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestTranscriptRef = useRef<string>('');
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const wavRecorderRef = useRef<WavRecorderHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const freeSttAvailable = isFreeLiveSttSupported();
  const canUseOnlineWavRecorder =
    Platform.OS === 'web' &&
    Boolean(authSession?.mode === 'neondb' && backendApiUrl) &&
    isWebWavRecorderSupported();
  const currency = activeLedger?.currency ?? 'USD';

  useEffect(() => {
    if (entitlement.isPro && stage === 'paywall') {
      setStage('recording');
    }
  }, [entitlement.isPro, stage]);

  useEffect(() => {
    if (recorderState.isRecording) {
      const db = recorderState.metering ?? -30;
      const normalized = Math.max(0.1, Math.min(1, (db + 55) / 55));
      setMeterLevel(normalized);
    }
  }, [recorderState.metering, recorderState.isRecording]);

  const clearAllTimers = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (maxRecordTimerRef.current) {
      clearTimeout(maxRecordTimerRef.current);
      maxRecordTimerRef.current = null;
    }
  };

  const cleanupSpeechRecognition = () => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
  };

  const releaseWebMediaResources = () => {
    if (wavRecorderRef.current) {
      wavRecorderRef.current.cancel();
      wavRecorderRef.current = null;
    }
    if (Platform.OS !== 'web') {
      void cancelNativeRecorder(audioRecorder, recorderState.isRecording);
    }
  };

  const cleanupAllCapture = () => {
    clearAllTimers();
    cleanupSpeechRecognition();
    releaseWebMediaResources();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLiveListening(false);
  };

  const safeDismiss = () => {
    cleanupAllCapture();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const handleResetRetry = () => {
    cleanupAllCapture();
    latestTranscriptRef.current = '';
    setTranscriptInput('');
    setOriginalTranscript('');
    setDrafts([]);
    setWarnings([]);
    setStatusError(null);
    setElapsedSec(0);
    setStage('recording');
  };

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const onPageHide = () => cleanupAllCapture();
      const onVisChange = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          cleanupAllCapture();
        }
      };
      window.addEventListener('pagehide', onPageHide);
      document.addEventListener('visibilitychange', onVisChange);
      return () => {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onVisChange);
        cleanupAllCapture();
      };
    }
    return () => {
      cleanupAllCapture();
    };
  }, []);

  const beginTimer = () => {
    setElapsedSec(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
  };

  const resetSilenceAutoSubmit = (capturedText: string) => {
    latestTranscriptRef.current = capturedText;
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    if (!capturedText.trim()) return;
    silenceTimerRef.current = setTimeout(() => {
      void stopAndParse(latestTranscriptRef.current);
    }, 2200);
  };

  const handleStartRecording = () => {
    setStatusError(null);
    latestTranscriptRef.current = '';
    clearAllTimers();
    cleanupSpeechRecognition();
    releaseWebMediaResources();

    if (Platform.OS === 'web') {
      // Primary path: 16kHz Mono WAV Recorder + Gemini Native Audio (auto-detects EN / 中文 / BM / Manglish)
      if (canUseOnlineWavRecorder) {
        setIsLiveListening(true);
        beginTimer();
        void startWebWavRecorder({
          onVolume: (lvl) => setMeterLevel(lvl),
          maxDurationMs: 20000,
          onMaxDuration: () => {
            void stopAndParse();
          },
        })
          .then((handle) => {
            wavRecorderRef.current = handle;
          })
          .catch((err) => {
            cleanupAllCapture();
            const msg =
              err instanceof Error && err.name === 'NotAllowedError'
                ? 'Microphone permission denied. Allow mic access in browser settings or type below.'
                : err instanceof Error
                ? err.message
                : 'Could not access microphone. Please allow mic permission or type below.';
            setStatusError(msg);
          });
        return;
      }

      // Offline / unauthenticated fallback: Browser Web Speech API
      if (freeSttAvailable) {
        try {
          const SpeechRecCtor =
            (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
          const rec: BrowserSpeechRecognition = new SpeechRecCtor();
          const isIosWebKit =
            typeof navigator !== 'undefined' &&
            /iPad|iPhone|iPod|Safari/i.test(navigator.userAgent) &&
            !/Chrome|CriOS|Edg/i.test(navigator.userAgent);

          rec.lang = 'en-MY';
          rec.continuous = !isIosWebKit;
          rec.interimResults = true;

          rec.onstart = () => {
            setIsLiveListening(true);
          };
          rec.onresult = (event: any) => {
            let text = '';
            for (let i = 0; i < event.results.length; i++) {
              text += event.results[i][0]?.transcript ?? '';
            }
            const trimmed = text.trim();
            setTranscriptInput(trimmed);
            setMeterLevel(0.45 + Math.random() * 0.45);
            resetSilenceAutoSubmit(trimmed);
          };
          rec.onerror = (event: any) => {
            const code = String(event?.error ?? '');
            cleanupAllCapture();
            if (code === 'not-allowed' || code === 'service-not-allowed') {
              setStatusError(
                'Microphone permission blocked in browser. Allow mic access or type below.'
              );
            } else if (code === 'no-speech') {
              setStatusError('No speech detected. Tap Speak and talk clearly.');
            } else if (code === 'audio-capture') {
              setStatusError('No microphone detected or mic is in use by another app.');
            } else if (code && code !== 'aborted') {
              setStatusError(`Speech recognition error (${code}). Try again or type below.`);
            }
          };
          rec.onend = () => {
            setIsLiveListening(false);
            if (latestTranscriptRef.current.trim()) {
              clearAllTimers();
              void stopAndParse(latestTranscriptRef.current);
            }
          };

          recognitionRef.current = rec;
          rec.start();
          setIsLiveListening(true);
          beginTimer();
          return;
        } catch {
          cleanupAllCapture();
        }
      }

      setStatusError(
        'Live microphone speech is not supported in this browser. Type your expenses below or tap an example.'
      );
      return;
    }

    // Native iOS / Android via nativeRecorder.ts (expo-audio)
    void (async () => {
      try {
        const granted = await requestNativeMicPermission();
        if (!granted) {
          setStatusError(
            'Microphone permission denied. Enable it in Settings or type your expenses below.'
          );
          return;
        }
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
        setIsLiveListening(true);
        beginTimer();
        maxRecordTimerRef.current = setTimeout(() => {
          void stopAndParse();
        }, NATIVE_MAX_DURATION_MS);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      } catch {
        setStatusError('Microphone unavailable. You can type or tap an example below.');
      }
    })();
  };

  const stopAndParse = async (overrideText?: string) => {
    setStatusError(null);
    clearAllTimers();
    cleanupSpeechRecognition();
    setIsLiveListening(false);

    let audioBase64: string | undefined;
    let audioMimeType = 'audio/m4a';

    if (Platform.OS === 'web' && wavRecorderRef.current) {
      const activeWav = wavRecorderRef.current;
      wavRecorderRef.current = null;
      try {
        const recorded = await activeWav.stop();
        audioBase64 = recorded.base64;
        audioMimeType = recorded.mimeType;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not capture audio. Please speak clearly and try again.';
        setStatusError(msg);
        return;
      }
    } else if (Platform.OS !== 'web' && recorderState.isRecording) {
      try {
        const recorded = await stopAndCleanupNativeRecorder(audioRecorder);
        if (recorded) {
          audioBase64 = recorded.base64;
          audioMimeType = recorded.mimeType;
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not read native audio recording. Please try again.';
        setStatusError(msg);
        return;
      }
    }

    const spokenText = (overrideText ?? transcriptInput).trim();
    if (!spokenText && !audioBase64) {
      setStatusError(
        'Nothing recorded or typed yet. Speak into your mic, type expenses above, or tap a sample phrase.'
      );
      return;
    }

    setStage('parsing');

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 25000);

    try {
      const parsePromise = parseVoiceTransactions({
        audioBase64,
        audioMimeType,
        transcript: spokenText || undefined,
        categories,
        accounts,
        defaultCurrency: currency,
        currentDateIso: getTodayIso(),
      });

      const abortPromise = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(new Error('Voice request timed out or was cancelled. Please try again.'));
        });
      });

      const { response, source } = await Promise.race([parsePromise, abortPromise]);

      let finalResponse = response;
      const resolvedTranscript = (finalResponse.original_transcript || spokenText).trim();
      if (finalResponse.transactions.length === 0 && resolvedTranscript) {
        const localFallback = parseTranscriptLocally({
          transcript: resolvedTranscript,
          categories,
          accounts,
          defaultCurrency: currency,
          currentDateIso: getTodayIso(),
        });
        if (localFallback.transactions.length > 0) {
          finalResponse = localFallback;
        }
      }

      if (!entitlement.isPro && source === 'edge_gemini' && finalResponse.transactions.length > 0) {
        await recordVoiceTrialUse();
      }

      if (finalResponse.transactions.length === 0) {
        setStage('recording');
        setStatusError(
          finalResponse.warnings[0] ||
            'Could not detect any expense amounts. Try saying something like "Spent 12 on coffee and 25 on lunch".'
        );
        return;
      }

      if (resolvedTranscript) {
        setTranscriptInput(resolvedTranscript);
      }
      setOriginalTranscript(resolvedTranscript);
      setWarnings(finalResponse.warnings);
      const nextDrafts = buildDraftItemsFromVoiceResponse(
        finalResponse,
        accounts,
        categories,
        currency
      );
      if (nextDrafts.length === 0) {
        setStage('recording');
        setStatusError(
          'Could not map parsed items to draft cards. Please try again.'
        );
        return;
      }
      setDrafts(nextDrafts);
      setStage('confirm');
    } catch (err) {
      if (err instanceof VoiceApiError && err.code === 'TRIAL_EXHAUSTED') {
        setStage('paywall');
        return;
      }
      setStage('recording');
      setStatusError(
        err instanceof Error ? err.message : 'Unable to parse your voice recording.'
      );
    } finally {
      clearTimeout(timeoutId);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsLiveListening(false);
    }
  };

  const checkedDrafts = useMemo(() => drafts.filter((d) => d.selected), [drafts]);
  const totalCheckedMinor = useMemo(
    () =>
      checkedDrafts.reduce(
        (sum, d) => sum + toMinorUnits(Math.max(0, d.amount), d.currency),
        0
      ),
    [checkedDrafts]
  );

  const updateDraft = (draftId: string, patch: Partial<DraftTransactionItem>) => {
    setDrafts((prev) =>
      prev.map((d) => (d.draftId === draftId ? { ...d, ...patch } : d))
    );
  };

  const cycleAccount = (draft: DraftTransactionItem) => {
    if (accounts.length <= 1) return;
    const idx = accounts.findIndex((a) => a.id === draft.accountId);
    const next = accounts[(idx + 1) % accounts.length];
    updateDraft(draft.draftId, {
      accountId: next.id,
      accountName: next.name,
      isAccountAutoSelected: false,
    });
  };

  const toggleDraftType = (draft: DraftTransactionItem) => {
    const nextType: DraftTransactionItem['type'] =
      draft.type === 'income' ? 'expense' : 'income';
    const targetKind = nextType === 'income' ? 'income' : 'expense';
    const currentCat = categories.find((c) => c.id === draft.categoryId);
    const nextCat =
      currentCat && currentCat.kind === targetKind
        ? currentCat
        : categories.find((c) => c.kind === targetKind) ?? null;
    updateDraft(draft.draftId, {
      type: nextType,
      categoryId: nextCat?.id ?? null,
      categoryName: nextCat?.name ?? (nextType === 'income' ? 'Other Income' : 'Other'),
    });
  };

  const pickerDraft = useMemo(
    () => drafts.find((d) => d.draftId === categoryPickerDraftId) ?? null,
    [drafts, categoryPickerDraftId]
  );
  const pickerCategories = useMemo(
    () =>
      pickerDraft
        ? categories.filter(
            (c) => c.kind === (pickerDraft.type === 'income' ? 'income' : 'expense')
          )
        : [],
    [categories, pickerDraft]
  );

  const handleConfirmAll = async () => {
    if (checkedDrafts.length === 0) return;
    setCommitting(true);
    try {
      const toCommit = draftsToCommitTransactions(
        checkedDrafts,
        activeLedger?.id ?? 'ledger_personal'
      );
      await commitBatch(
        toCommit,
        `Added ${toCommit.length} voice item${toCommit.length > 1 ? 's' : ''} (${formatMoney(
          totalCheckedMinor,
          currency
        )})`
      );
      safeDismiss();
    } catch (err) {
      notify('Commit Failed', err instanceof Error ? err.message : 'Error saving batch');
    } finally {
      setCommitting(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const hasTranscriptText = transcriptInput.trim().length > 0;
  const isRecordingActive = isLiveListening || recorderState.isRecording;

  return (
    <View style={styles.backdrop}>
      <Pressable
        onPress={safeDismiss}
        accessibilityLabel="Dismiss voice logger"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor:
              theme.mode === 'dark' ? 'rgba(0, 0, 0, 0.65)' : 'rgba(15, 23, 42, 0.42)',
          },
        ]}
      />
      <SafeAreaView
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.background,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderTopColor: theme.colors.border,
            borderLeftColor: theme.colors.border,
            borderRightColor: theme.colors.border,
            borderWidth: 1,
            borderBottomWidth: 0,
          },
        ]}
        edges={['bottom']}
      >
        {/* Subtle Centered Top Drag Handle */}
        <View style={[styles.dragHandle, { backgroundColor: theme.colors.border }]} />

        {/* Sheet Header */}
        <View style={styles.sheetHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[styles.headerBadge, { backgroundColor: theme.colors.accentSoft }]}>
              <Sparkles size={17} color={theme.colors.accent} />
            </View>
            <View>
              <Text style={[styles.sheetTitle, { color: theme.colors.textPrimary }]}>
                AI Voice Logger
              </Text>
              <Text style={{ fontSize: 11, fontWeight: '600', color: theme.colors.textMuted }}>
                EN · 中文 · BM auto-detect
              </Text>
            </View>
          </View>
          <Pressable
            onPress={safeDismiss}
            hitSlop={10}
            accessibilityLabel="Close voice logger"
            style={[styles.closeCircle, { backgroundColor: theme.colors.surfaceMuted }]}
          >
            <X size={17} color={theme.colors.textPrimary} />
          </Pressable>
        </View>

        {/* PAYWALL GATE (Free Trial Exhausted) */}
        {stage === 'paywall' && (
          <View style={styles.centerBox}>
            <View style={[styles.micCircle, { backgroundColor: theme.colors.voiceMicBg }]}>
              <Mic size={32} color="#FFFFFF" />
            </View>
            <Text style={[styles.heroTitle, { color: theme.colors.textPrimary }]}>
              Upgrade to LiteSpend Pro
            </Text>
            <Text style={[styles.heroSub, { color: theme.colors.textSecondary }]}>
              You’ve used all 5 free AI Voice parses. Pro unlocks unlimited multi-expense voice splitting, self-corrections, and priority Gemini Flash processing.
            </Text>
            {entitlement.devToggleAllowed ? (
              <Pressable
                onPress={() => void toggleDevPro(true)}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.colors.voiceMicBg, borderRadius: theme.radii.button },
                ]}
              >
                <Text style={styles.primaryBtnText}>Enable Pro (Dev Build Only)</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => {
                  safeDismiss();
                  router.push('/support');
                }}
                style={[
                  styles.primaryBtn,
                  { backgroundColor: theme.colors.voiceMicBg, borderRadius: theme.radii.button },
                ]}
              >
                <Text style={styles.primaryBtnText}>Pro Subscriptions Launching Soon</Text>
              </Pressable>
            )}
            <Pressable onPress={safeDismiss} style={{ paddingVertical: 10 }}>
              <Text style={{ color: theme.colors.textMuted, fontWeight: '600' }}>Maybe Later</Text>
            </Pressable>
          </View>
        )}

        {/* VOICE RECORDING STAGE */}
        {stage === 'recording' && (
          <ScrollView contentContainerStyle={styles.recordingBody} keyboardShouldPersistTaps="handled">
            {!entitlement.isPro && (
              <View
                style={[
                  styles.trialStrip,
                  { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radii.pill },
                ]}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                  Free AI Voice Trial: {entitlement.trialRemaining} of 5 parses remaining
                </Text>
              </View>
            )}
            {statusError && (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: theme.colors.dangerSoft, borderRadius: theme.radii.input },
                ]}
              >
                <AlertCircle size={16} color={theme.colors.danger} />
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: theme.colors.danger }}>
                  {statusError}
                </Text>
                <Pressable onPress={() => setStatusError(null)} hitSlop={8}>
                  <X size={15} color={theme.colors.danger} />
                </Pressable>
              </View>
            )}

            {/* Hero Voice Stage Card */}
            <View
              style={[
                styles.voiceStageCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: isRecordingActive ? '#F4977E' : theme.colors.border,
                },
              ]}
            >
              <VoiceWaveform
                isRecording={isRecordingActive}
                level={meterLevel}
                color={isRecordingActive ? '#F4977E' : '#7CC4A8'}
              />

              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: isRecordingActive
                      ? 'rgba(239, 68, 68, 0.12)'
                      : theme.colors.surfaceMuted,
                  },
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: isRecordingActive ? '#EF4444' : '#7CC4A8' },
                  ]}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '800',
                    color: isRecordingActive ? '#EF4444' : theme.colors.textSecondary,
                  }}
                >
                  {isRecordingActive
                    ? `Listening… ${formatTimer(elapsedSec)}`
                    : 'Ready to listen'}
                </Text>
              </View>
            </View>

            {/* Refined Transcript / Manual Input Box */}
            <View
              style={[
                styles.transcriptWrap,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: transcriptFocused ? theme.colors.accent : theme.colors.border,
                },
              ]}
            >
              <TextInput
                value={transcriptInput}
                onChangeText={setTranscriptInput}
                onFocus={() => setTranscriptFocused(true)}
                onBlur={() => setTranscriptFocused(false)}
                multiline
                placeholder={
                  isRecordingActive
                    ? "Recording your voice... Tap Stop when you're done."
                    : 'Type an expense (e.g. Coffee 6.50, lunch 15.50) or tap Speak...'
                }
                placeholderTextColor={theme.colors.textMuted}
                style={[styles.transcriptBox, { color: theme.colors.textPrimary }]}
              />
              {hasTranscriptText && (
                <Pressable
                  onPress={() => setTranscriptInput('')}
                  hitSlop={8}
                  accessibilityLabel="Clear transcript"
                  style={[styles.clearTextBtn, { backgroundColor: theme.colors.surfaceMuted }]}
                >
                  <X size={13} color={theme.colors.textMuted} />
                </Pressable>
              )}
            </View>

            {/* Primary Action Area */}
            <View style={styles.controlsRow}>
              {!isRecordingActive ? (
                <>
                  <Pressable
                    onPress={handleStartRecording}
                    style={[styles.recordBtn, styles.speakBtnElevation, { backgroundColor: '#7CC4A8' }]}
                  >
                    <Mic size={18} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Speak</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void stopAndParse()}
                    style={[
                      styles.recordBtn,
                      {
                        backgroundColor: hasTranscriptText
                          ? theme.colors.accentSoft
                          : theme.colors.surface,
                        borderColor: hasTranscriptText
                          ? theme.colors.accent
                          : theme.colors.border,
                        borderWidth: 1,
                        opacity: hasTranscriptText ? 1 : 0.6,
                      },
                    ]}
                  >
                    <Sparkles
                      size={16}
                      color={hasTranscriptText ? theme.colors.accent : theme.colors.textMuted}
                    />
                    <Text
                      style={{
                        fontWeight: '800',
                        fontSize: 15,
                        color: hasTranscriptText ? theme.colors.accent : theme.colors.textPrimary,
                      }}
                    >
                      Extract
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  {(canUseOnlineWavRecorder || Platform.OS !== 'web') && (
                    <Pressable
                      onPress={() => void stopAndParse()}
                      style={[styles.recordBtn, styles.speakBtnElevation, { backgroundColor: '#EF4444' }]}
                    >
                      <Text style={styles.primaryBtnText}>Stop</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={cleanupAllCapture}
                    style={[
                      styles.cancelListeningBtn,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                      },
                    ]}
                  >
                    <Text style={{ fontWeight: '700', color: theme.colors.textSecondary }}>
                      Cancel
                    </Text>
                  </Pressable>
                </>
              )}
            </View>

            {/* Sleek Quick-Try Examples */}
            <View style={{ gap: 6, marginTop: 2 }}>
              <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.5, color: theme.colors.textMuted }}>
                OR TRY AN EXAMPLE
              </Text>
              {SAMPLE_PHRASES.map((item, i) => (
                <Pressable
                  key={i}
                  onPress={() => {
                    setTranscriptInput(item.text);
                    void stopAndParse(item.text);
                  }}
                  style={[
                    styles.exampleChip,
                    {
                      backgroundColor: theme.colors.surfaceElevated,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 14 }}>{item.icon}</Text>
                  <Text style={{ flex: 1, fontSize: 12, color: theme.colors.textSecondary }}>
                    “{item.text}”
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        )}

        {/* PARSING STAGE */}
        {stage === 'parsing' && (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.voiceMicBg} />
            <Text style={[styles.heroTitle, { color: theme.colors.textPrimary }]}>
              Extracting items…
            </Text>
            <Text style={[styles.heroSub, { color: theme.colors.textSecondary }]}>
              Detecting amounts, categories, wallets, and dates.
            </Text>
            <Pressable
              onPress={handleResetRetry}
              style={[
                styles.backMiniBtn,
                { borderColor: theme.colors.border, borderRadius: theme.radii.button, marginTop: 8 },
              ]}
            >
              <Text style={{ fontWeight: '700', color: theme.colors.textSecondary }}>
                Cancel & Retry
              </Text>
            </Pressable>
          </View>
        )}

        {/* REDESIGNED MOBILE-SAFE BATCH CONFIRMATION SHEET */}
        {stage === 'confirm' && (
          <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.confirmScroll}>
              {/* Summary Banner */}
              <View
                style={[
                  styles.summaryStrip,
                  { backgroundColor: theme.colors.surfaceElevated, borderRadius: theme.radii.input },
                ]}
              >
                <Text style={{ fontSize: 13, fontWeight: '800', color: theme.colors.textPrimary }}>
                  Review {checkedDrafts.length} of {drafts.length} item{drafts.length > 1 ? 's' : ''}
                </Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: theme.colors.accent }}>
                  Total {formatMoney(totalCheckedMinor, currency)}
                </Text>
              </View>

              {originalTranscript ? (
                <Text
                  style={{ fontSize: 12, color: theme.colors.textMuted, paddingHorizontal: 2 }}
                  numberOfLines={2}
                >
                  Heard: “{originalTranscript}”
                </Text>
              ) : null}

              {warnings.length > 0 && (
                <View
                  style={[
                    styles.warningBox,
                    { backgroundColor: theme.colors.warningSoft, borderRadius: theme.radii.input },
                  ]}
                >
                  <AlertTriangle size={15} color={theme.colors.warning} />
                  <View style={{ flex: 1, gap: 2 }}>
                    {warnings.map((w, i) => (
                      <Text key={i} style={{ fontSize: 12, color: theme.colors.warning }}>
                        {w}
                      </Text>
                    ))}
                  </View>
                </View>
              )}

              {drafts.map((draft) => {
                const cat = categories.find((c) => c.id === draft.categoryId);
                const currInfo = getCurrencyInfo(draft.currency);
                const typeColor =
                  draft.type === 'expense'
                    ? theme.colors.expense
                    : draft.type === 'income'
                    ? theme.colors.income
                    : draft.type === 'transfer'
                    ? theme.colors.transfer
                    : theme.colors.reimbursement;

                return (
                  <View
                    key={draft.draftId}
                    style={[
                      styles.draftCard,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: draft.selected ? theme.colors.accent : theme.colors.border,
                        opacity: draft.selected ? 1 : 0.5,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    {/* Row 1: Checkbox + Category Icon + Clean Title + Properly Padded Amount Box */}
                    <View style={styles.draftRowTop}>
                      <Pressable
                        onPress={() =>
                          updateDraft(draft.draftId, { selected: !draft.selected })
                        }
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: draft.selected
                              ? theme.colors.accent
                              : 'transparent',
                            borderColor: draft.selected
                              ? theme.colors.accent
                              : theme.colors.border,
                          },
                        ]}
                      >
                        {draft.selected && <Check size={13} color={theme.colors.accentText} />}
                      </Pressable>

                      <View
                        style={[
                          styles.catBadge,
                          { backgroundColor: `${cat?.color ?? theme.colors.accent}20` },
                        ]}
                      >
                        <CategoryIcon
                          name={cat?.icon ?? 'tag'}
                          size={15}
                          color={cat?.color ?? theme.colors.accent}
                        />
                      </View>

                      <TextInput
                        value={draft.merchantOrNote}
                        onChangeText={(val) =>
                          updateDraft(draft.draftId, { merchantOrNote: val })
                        }
                        placeholder="Item title"
                        placeholderTextColor={theme.colors.textMuted}
                        style={[
                          styles.noteTitleInput,
                          { color: theme.colors.textPrimary },
                        ]}
                      />

                      <View
                        style={[
                          styles.amountPillBox,
                          {
                            backgroundColor: theme.colors.surfaceElevated,
                            borderColor: `${typeColor}55`,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: typeColor,
                          }}
                        >
                          {currInfo.symbol}
                        </Text>
                        <TextInput
                          value={draft.amountText ?? String(draft.amount)}
                          onChangeText={(val) => {
                            const sanitized = val.replace(/[^0-9.]/g, '');
                            const parsed = Number(sanitized);
                            updateDraft(draft.draftId, {
                              amountText: sanitized,
                              amount: Number.isFinite(parsed) ? parsed : 0,
                            });
                          }}
                          keyboardType="decimal-pad"
                          style={[styles.amountInput, { color: typeColor }]}
                        />
                      </View>
                    </View>

                    {/* Row 2: Clean Tappable Metadata Pills */}
                    <View style={styles.metaRow}>
                      <Pressable
                        onPress={() => toggleDraftType(draft)}
                        style={[styles.metaPill, { backgroundColor: `${typeColor}1E` }]}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: typeColor }}>
                          {TYPE_LABELS[draft.type]}
                        </Text>
                      </Pressable>

                      {draft.type !== 'transfer' && (
                        <Pressable
                          onPress={() => setCategoryPickerDraftId(draft.draftId)}
                          style={[
                            styles.metaPill,
                            { backgroundColor: theme.colors.surfaceMuted },
                          ]}
                        >
                          <CategoryIcon
                            name={cat?.icon ?? 'tag'}
                            size={12}
                            color={cat?.color ?? theme.colors.accent}
                          />
                          <Text
                            style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}
                          >
                            {draft.categoryName}
                          </Text>
                          <ChevronDown size={12} color={theme.colors.textMuted} />
                        </Pressable>
                      )}

                      <TextInput
                        value={draft.dateIso}
                        onChangeText={(val) => updateDraft(draft.draftId, { dateIso: val })}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={theme.colors.textMuted}
                        maxLength={10}
                        style={[
                          styles.datePill,
                          {
                            backgroundColor: theme.colors.surfaceMuted,
                            color: theme.colors.textSecondary,
                          },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            {/* Sticky Bottom CTA */}
            <View
              style={[
                styles.stickyFooter,
                {
                  backgroundColor: theme.colors.surface,
                  borderTopColor: theme.colors.border,
                },
              ]}
            >
              <Pressable
                onPress={handleResetRetry}
                style={[
                  styles.backMiniBtn,
                  { borderColor: theme.colors.border, borderRadius: theme.radii.button },
                ]}
              >
                <Text style={{ fontWeight: '700', color: theme.colors.textSecondary }}>Re-try</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleConfirmAll()}
                disabled={checkedDrafts.length === 0 || committing}
                style={[
                  styles.primaryBtn,
                  {
                    flex: 1,
                    backgroundColor:
                      checkedDrafts.length > 0 ? theme.colors.accent : theme.colors.border,
                    borderRadius: theme.radii.button,
                  },
                ]}
              >
                <Text style={{ color: theme.colors.accentText, fontSize: 14, fontWeight: '800' }}>
                  {committing
                    ? 'Saving…'
                    : `Confirm & Add (${checkedDrafts.length})`}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {pickerDraft && (
          <Modal
            visible
            transparent
            animationType="none"
            onRequestClose={() => setCategoryPickerDraftId(null)}
          >
            <Pressable
              style={{
                flex: 1,
                backgroundColor: 'rgba(0,0,0,0.45)',
                justifyContent: 'flex-end',
              }}
              onPress={() => setCategoryPickerDraftId(null)}
            >
              <Pressable
                onPress={(e) => e.stopPropagation()}
                style={{
                  backgroundColor: theme.colors.surface,
                  borderTopLeftRadius: theme.radii.sheet,
                  borderTopRightRadius: theme.radii.sheet,
                  padding: 18,
                  maxHeight: '60%',
                  gap: 12,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary }}>
                    Select Category
                  </Text>
                  <Pressable onPress={() => setCategoryPickerDraftId(null)} hitSlop={8}>
                    <X size={20} color={theme.colors.textPrimary} />
                  </Pressable>
                </View>
                <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 16 }}>
                  {pickerCategories.map((c) => {
                    const active = c.id === pickerDraft.categoryId;
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() => {
                          updateDraft(pickerDraft.draftId, {
                            categoryId: c.id,
                            categoryName: c.name,
                          });
                          setCategoryPickerDraftId(null);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          borderRadius: 999,
                          borderWidth: 1,
                          backgroundColor: active ? `${c.color}24` : theme.colors.surfaceMuted,
                          borderColor: active ? c.color : theme.colors.border,
                        }}
                      >
                        <CategoryIcon name={c.icon} size={14} color={c.color} />
                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary }}>
                          {c.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxHeight: '92%',
    minHeight: '60%',
    paddingTop: 10,
    zIndex: 1,
  },
  dragHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  headerBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTitle: { fontSize: 17, fontWeight: '800' },
  centerBox: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  micCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  heroSub: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  recordingBody: { paddingHorizontal: 18, paddingBottom: 22, gap: 12 },
  trialStrip: {
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  errorBox: { flexDirection: 'row', gap: 8, padding: 10, alignItems: 'center' },
  voiceStageCard: {
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 10,
    alignItems: 'center',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  transcriptWrap: {
    borderWidth: 1.5,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 10,
    gap: 8,
  },
  transcriptBox: {
    flex: 1,
    minHeight: 58,
    fontSize: 16,
    textAlignVertical: 'top',
    padding: 0,
  },
  clearTextBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  controlsRow: { flexDirection: 'row', gap: 10 },
  recordBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 999,
  },
  speakBtnElevation: {
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  cancelListeningBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  exampleChip: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryBtn: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  confirmScroll: { paddingHorizontal: 16, paddingBottom: 20, gap: 10 },
  summaryStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  warningBox: { flexDirection: 'row', gap: 8, padding: 10, alignItems: 'flex-start' },
  draftCard: { borderWidth: 1.5, padding: 12, gap: 10 },
  draftRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  catBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  noteTitleInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    fontWeight: '800',
    paddingVertical: 4,
    paddingRight: 4,
  },
  amountPillBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 96,
    maxWidth: 124,
    flexShrink: 0,
  },
  amountInput: {
    flex: 1,
    minWidth: 40,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'right',
    padding: 0,
  },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  datePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 16,
    fontWeight: '700',
    width: 132,
    textAlign: 'center',
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  backMiniBtn: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderWidth: 1,
  },
});
