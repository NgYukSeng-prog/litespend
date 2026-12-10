import React, { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from '../src/utils/notify';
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
import {
  AudioModule,
  RecordingPresets,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  Check,
  Mic,
  Sparkles,
  Square,
  X,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeContext';
import { useAppData } from '../src/state/AppDataContext';
import { formatMoney, toMinorUnits } from '../src/domain/accounting/money';
import { getTodayIso } from '../src/utils/id';
import type { TransactionType } from '../src/types/domain';
import {
  buildDraftItemsFromVoiceResponse,
  draftsToCommitTransactions,
  parseVoiceTransactions,
  type DraftTransactionItem,
} from '../src/features/voice/voiceParser';
import {
  isFreeLiveSttSupported,
  startFreeLiveStt,
  type LiveSttController,
} from '../src/features/voice/freeStt';
import { VoiceWaveform } from '../src/features/voice/VoiceWaveform';
import { CategoryIcon } from '../src/components/CategoryIcon';

type ModalStage = 'paywall' | 'recording' | 'parsing' | 'confirm';

const TYPE_CYCLE: TransactionType[] = ['expense', 'income', 'transfer', 'reimbursement'];

export default function VoiceModal() {
  const { theme } = useTheme();
  const {
    activeLedger,
    accounts,
    categories,
    entitlement,
    toggleDevPro,
    commitBatch,
  } = useAppData();
  const router = useRouter();

  const [stage, setStage] = useState<ModalStage>(
    entitlement.isPro ? 'recording' : 'paywall'
  );
  const [transcriptInput, setTranscriptInput] = useState('');
  const [originalTranscript, setOriginalTranscript] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<DraftTransactionItem[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [meterLevel, setMeterLevel] = useState(0.35);
  const [isLiveListening, setIsLiveListening] = useState(false);
  const [committing, setCommitting] = useState(false);

  const audioRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(audioRecorder, 150);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sttControllerRef = useRef<LiveSttController | null>(null);
  const freeSttAvailable = isFreeLiveSttSupported();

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

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      sttControllerRef.current?.stop();
    };
  }, []);

  const startRecording = async () => {
    // 1. On Web (Chrome/Edge/Safari), start 100% Free Live Web Speech STT immediately
    if (Platform.OS === 'web' && freeSttAvailable) {
      const controller = startFreeLiveStt({
        onTranscript: (fullText) => {
          setTranscriptInput(fullText);
          setMeterLevel(0.45 + Math.random() * 0.45);
        },
        onError: () => {
          setIsLiveListening(false);
        },
        onEnd: () => {
          setIsLiveListening(false);
        },
      });
      if (controller) {
        sttControllerRef.current = controller;
        setIsLiveListening(true);
        setElapsedSec(0);
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = setInterval(() => {
          setElapsedSec((s) => s + 1);
        }, 1000);
        return;
      }
    }

    // 2. Native iOS / Android: use expo-audio recorder
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        notify(
          'Microphone Permission Required',
          'Enable microphone access or type/paste your spoken note below.'
        );
        return;
      }
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsLiveListening(true);
      setElapsedSec(0);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      timerRef.current = setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch {
      notify(
        'Audio Recorder Unavailable',
        'You can still type or paste a multi-expense transcript below to test AI splitting.'
      );
    }
  };

  const stopAndParse = async () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (sttControllerRef.current) {
      sttControllerRef.current.stop();
      sttControllerRef.current = null;
    }
    setIsLiveListening(false);

    let audioBase64: string | undefined;
    if (recorderState.isRecording) {
      try {
        await audioRecorder.stop();
        const uri = audioRecorder.uri;
        if (uri) {
          audioBase64 = await FileSystem.readAsStringAsync(uri, {
            encoding: 'base64',
          });
        }
      } catch {
        // Proceed with transcript if audio read fails
      }
    }

    const fallbackSample =
      transcriptInput.trim() ||
      (!audioBase64
        ? 'First, I spent 15.50 on lunch using my e-wallet. Second, I paid 42 for transport with my credit card.'
        : '');

    setStage('parsing');

    try {
      const { response } = await parseVoiceTransactions({
        audioBase64,
        audioMimeType: 'audio/m4a',
        transcript: fallbackSample,
        categories,
        accounts,
        defaultCurrency: currency,
        currentDateIso: getTodayIso(),
      });

      setOriginalTranscript(response.original_transcript || fallbackSample);
      setWarnings(response.warnings);
      const nextDrafts = buildDraftItemsFromVoiceResponse(
        response,
        accounts,
        categories,
        currency
      );
      setDrafts(nextDrafts);
      setStage('confirm');
    } catch (err) {
      notify(
        'Parsing Failed',
        err instanceof Error ? err.message : 'Unable to parse voice recording.'
      );
      setStage('recording');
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

  const cycleCategory = (draft: DraftTransactionItem) => {
    const pool = categories.filter(
      (c) => c.kind === (draft.type === 'income' ? 'income' : 'expense')
    );
    if (pool.length === 0) return;
    const idx = pool.findIndex((c) => c.id === draft.categoryId);
    const next = pool[(idx + 1) % pool.length];
    updateDraft(draft.draftId, { categoryId: next.id, categoryName: next.name });
  };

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
      router.back();
    } catch (err) {
      notify('Commit Failed', err instanceof Error ? err.message : 'Error saving batch');
    } finally {
      setCommitting(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <View style={styles.backdrop}>
      <SafeAreaView
        style={[
          styles.sheet,
          {
            backgroundColor: theme.colors.background,
            borderTopLeftRadius: theme.radii.sheet,
            borderTopRightRadius: theme.radii.sheet,
          },
        ]}
        edges={['bottom']}
      >
        {/* Sheet Header */}
        <View style={styles.sheetHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color={theme.colors.voiceMicBg} />
            <Text style={[styles.sheetTitle, { color: theme.colors.textPrimary }]}>
              AI Voice Batch Logger
            </Text>
          </View>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <X size={22} color={theme.colors.textPrimary} />
          </Pressable>
        </View>

        {/* PAYWALL GATE (Free Tier) */}
        {stage === 'paywall' && (
          <View style={styles.centerBox}>
            <View style={[styles.micCircle, { backgroundColor: theme.colors.voiceMicBg }]}>
              <Mic size={32} color="#FFFFFF" />
            </View>
            <Text style={[styles.heroTitle, { color: theme.colors.textPrimary }]}>
              Speak 10 Expenses in 10 Seconds
            </Text>
            <Text style={[styles.heroSub, { color: theme.colors.textSecondary }]}>
              LiteSpend Pro splits natural speech into separate, editable transaction cards—with relative dates, self-corrections, and one-tap batch commit. Zero ads, ever.
            </Text>
            <Pressable
              onPress={() => void toggleDevPro(true)}
              style={[
                styles.primaryBtn,
                { backgroundColor: theme.colors.voiceMicBg, borderRadius: theme.radii.button },
              ]}
            >
              <Text style={styles.primaryBtnText}>Unlock Pro (Dev Pro Toggle)</Text>
            </Pressable>
            <Pressable onPress={() => router.back()} style={{ paddingVertical: 10 }}>
              <Text style={{ color: theme.colors.textMuted, fontWeight: '600' }}>Maybe Later</Text>
            </Pressable>
          </View>
        )}

        {/* VOICE RECORDING STAGE */}
        {stage === 'recording' && (
          <ScrollView contentContainerStyle={styles.recordingBody}>
            <View
              style={[
                styles.hintCard,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.accent }}>
                TRY SAYING:
              </Text>
              <Text style={{ fontSize: 13, color: theme.colors.textPrimary, lineHeight: 20 }}>
                “First, I spent 12 on coffee by e-wallet. Second, 45 for groceries on my credit card. Yesterday John paid me back 20 for dinner.”
              </Text>
            </View>

            <VoiceWaveform
              isRecording={isLiveListening || recorderState.isRecording}
              level={meterLevel}
              color={theme.colors.voiceMicBg}
            />

            <Text style={[styles.timerText, { color: theme.colors.textPrimary }]}>
              {isLiveListening || recorderState.isRecording
                ? `Listening (Free Live STT) · ${formatTimer(elapsedSec)}`
                : freeSttAvailable
                ? 'Free Live Speech-to-Text Ready'
                : 'Ready to Record or Type'}
            </Text>

            {/* Live Transcript Preview / Editable Fallback */}
            <TextInput
              value={transcriptInput}
              onChangeText={setTranscriptInput}
              multiline
              placeholder="Live transcript appears here as you speak (or type/paste a note)…"
              placeholderTextColor={theme.colors.textMuted}
              style={[
                styles.transcriptBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  color: theme.colors.textPrimary,
                  borderRadius: theme.radii.input,
                },
              ]}
            />

            <View style={styles.controlsRow}>
              <Pressable
                onPress={() => router.back()}
                style={[
                  styles.cancelBtn,
                  { borderColor: theme.colors.border, borderRadius: theme.radii.button },
                ]}
              >
                <Text style={{ fontWeight: '700', color: theme.colors.textSecondary }}>Cancel</Text>
              </Pressable>

              {!isLiveListening && !recorderState.isRecording ? (
                <>
                  <Pressable
                    onPress={() => void startRecording()}
                    style={[
                      styles.recordBtn,
                      { backgroundColor: theme.colors.voiceMicBg, borderRadius: theme.radii.button },
                    ]}
                  >
                    <Mic size={18} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Record</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void stopAndParse()}
                    style={[
                      styles.recordBtn,
                      { backgroundColor: theme.colors.accent, borderRadius: theme.radii.button },
                    ]}
                  >
                    <Sparkles size={17} color={theme.colors.accentText} />
                    <Text style={{ fontWeight: '800', color: theme.colors.accentText }}>Parse</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  onPress={() => void stopAndParse()}
                  style={[
                    styles.recordBtn,
                    { backgroundColor: theme.colors.danger, borderRadius: theme.radii.button },
                  ]}
                >
                  <Square size={16} color="#FFFFFF" fill="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Stop & Parse</Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        )}

        {/* PARSING STAGE */}
        {stage === 'parsing' && (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.voiceMicBg} />
            <Text style={[styles.heroTitle, { color: theme.colors.textPrimary }]}>
              Splitting your expenses…
            </Text>
            <Text style={[styles.heroSub, { color: theme.colors.textSecondary }]}>
              Matching categories, accounts, relative dates, and self-corrections.
            </Text>
          </View>
        )}

        {/* EDITABLE BATCH CONFIRMATION SHEET */}
        {stage === 'confirm' && (
          <View style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.confirmScroll}>
              {originalTranscript ? (
                <View
                  style={[
                    styles.quoteBox,
                    { backgroundColor: theme.colors.surfaceMuted, borderRadius: theme.radii.input },
                  ]}
                >
                  <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                    “{originalTranscript}”
                  </Text>
                </View>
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
                return (
                  <View
                    key={draft.draftId}
                    style={[
                      styles.draftCard,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: draft.selected
                          ? theme.colors.voiceMicBg
                          : theme.colors.border,
                        opacity: draft.selected ? 1 : 0.55,
                        borderRadius: theme.radii.card,
                      },
                    ]}
                  >
                    <View style={styles.draftTopRow}>
                      {/* Selection Checkbox */}
                      <Pressable
                        onPress={() =>
                          updateDraft(draft.draftId, { selected: !draft.selected })
                        }
                        style={[
                          styles.checkbox,
                          {
                            backgroundColor: draft.selected
                              ? theme.colors.voiceMicBg
                              : 'transparent',
                            borderColor: draft.selected
                              ? theme.colors.voiceMicBg
                              : theme.colors.border,
                          },
                        ]}
                      >
                        {draft.selected && <Check size={14} color="#FFFFFF" />}
                      </Pressable>

                      {/* Tappable Type Pill */}
                      <Pressable
                        onPress={() => {
                          const nextType =
                            TYPE_CYCLE[(TYPE_CYCLE.indexOf(draft.type) + 1) % TYPE_CYCLE.length];
                          updateDraft(draft.draftId, { type: nextType });
                        }}
                        style={[
                          styles.typePill,
                          {
                            backgroundColor:
                              draft.type === 'expense'
                                ? theme.colors.expenseSoft
                                : draft.type === 'income'
                                ? theme.colors.incomeSoft
                                : draft.type === 'transfer'
                                ? theme.colors.transferSoft
                                : theme.colors.reimbursementSoft,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            textTransform: 'capitalize',
                            color:
                              draft.type === 'expense'
                                ? theme.colors.expense
                                : draft.type === 'income'
                                ? theme.colors.income
                                : draft.type === 'transfer'
                                ? theme.colors.transfer
                                : theme.colors.reimbursement,
                          }}
                        >
                          {draft.type}
                        </Text>
                      </Pressable>

                      {/* Inline Editable Amount */}
                      <View style={styles.inlineAmount}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.textMuted }}>
                          {draft.currency}
                        </Text>
                        <TextInput
                          value={String(draft.amount)}
                          onChangeText={(val) =>
                            updateDraft(draft.draftId, { amount: Number(val) || 0 })
                          }
                          keyboardType="decimal-pad"
                          style={[
                            styles.amountInput,
                            { color: theme.colors.textPrimary },
                          ]}
                        />
                      </View>
                    </View>

                    {/* Editable Merchant / Note */}
                    <TextInput
                      value={draft.merchantOrNote}
                      onChangeText={(val) =>
                        updateDraft(draft.draftId, { merchantOrNote: val })
                      }
                      style={[
                        styles.noteInput,
                        {
                          color: theme.colors.textPrimary,
                          backgroundColor: theme.colors.surfaceMuted,
                          borderRadius: theme.radii.input,
                        },
                      ]}
                    />

                    {/* Tappable Category, Account (with Auto-selected pill), and Date */}
                    <View style={styles.metaRow}>
                      {draft.type !== 'transfer' && (
                        <Pressable
                          onPress={() => cycleCategory(draft)}
                          style={[
                            styles.metaPill,
                            { backgroundColor: theme.colors.surfaceElevated },
                          ]}
                        >
                          <CategoryIcon
                            name={cat?.icon ?? 'tag'}
                            size={13}
                            color={cat?.color ?? theme.colors.accent}
                          />
                          <Text
                            style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}
                          >
                            {draft.categoryName}
                          </Text>
                        </Pressable>
                      )}

                      <Pressable
                        onPress={() => cycleAccount(draft)}
                        style={[
                          styles.metaPill,
                          { backgroundColor: theme.colors.surfaceElevated },
                        ]}
                      >
                        <Text
                          style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary }}
                        >
                          {draft.accountName}
                        </Text>
                        {draft.isAccountAutoSelected && (
                          <View style={[styles.autoPill, { backgroundColor: theme.colors.accentSoft }]}>
                            <Text style={{ fontSize: 9, fontWeight: '800', color: theme.colors.accent }}>
                              Auto-selected
                            </Text>
                          </View>
                        )}
                      </Pressable>

                      <TextInput
                        value={draft.dateIso}
                        onChangeText={(val) => updateDraft(draft.draftId, { dateIso: val })}
                        style={[
                          styles.datePill,
                          {
                            backgroundColor: theme.colors.surfaceElevated,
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
                onPress={() => void handleConfirmAll()}
                disabled={checkedDrafts.length === 0 || committing}
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor:
                      checkedDrafts.length > 0 ? theme.colors.voiceMicBg : theme.colors.border,
                    borderRadius: theme.radii.button,
                  },
                ]}
              >
                <Text style={styles.primaryBtnText}>
                  {committing
                    ? 'Saving Batch…'
                    : `Confirm & Add All (${checkedDrafts.length} items · Total ${formatMoney(
                        totalCheckedMinor,
                        currency
                      )})`}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '90%',
    minHeight: '62%',
    paddingTop: 16,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800' },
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
  recordingBody: { paddingHorizontal: 20, paddingBottom: 24, gap: 16 },
  hintCard: { borderWidth: 1, padding: 14, gap: 6 },
  timerText: { textAlign: 'center', fontSize: 15, fontWeight: '700' },
  transcriptBox: {
    borderWidth: 1,
    padding: 12,
    minHeight: 74,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  controlsRow: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
  },
  primaryBtn: {
    width: '100%',
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  confirmScroll: { paddingHorizontal: 16, paddingBottom: 20, gap: 12 },
  quoteBox: { padding: 10 },
  warningBox: { flexDirection: 'row', gap: 8, padding: 10, alignItems: 'flex-start' },
  draftCard: { borderWidth: 1.5, padding: 14, gap: 10 },
  draftTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  inlineAmount: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  amountInput: {
    fontSize: 17,
    fontWeight: '800',
    minWidth: 56,
    textAlign: 'right',
    paddingVertical: 2,
  },
  noteInput: { paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, fontWeight: '600' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  metaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  autoPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999 },
  datePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '700',
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
});
