/**
 * Lightweight Native Audio Recorder Helper (Android & iOS via expo-audio + expo-file-system)
 *
 * - Requests microphone permission cleanly.
 * - Uses compact 16 kHz mono recording settings (.m4a / audio/mp4).
 * - Reads Base64 and deletes temporary cache files immediately on Stop or Cancel.
 */

import { AudioModule, RecordingPresets, type AudioRecorder, type RecordingOptions } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';

export interface NativeRecordingResult {
  base64: string;
  mimeType: 'audio/mp4' | 'audio/wav';
}

export const NATIVE_MAX_DURATION_MS = 20000;

export const MONO_VOICE_RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  isMeteringEnabled: true,
};

export async function requestNativeMicPermission(): Promise<boolean> {
  const perm = await AudioModule.requestRecordingPermissionsAsync();
  return Boolean(perm.granted);
}

export async function readAndDeleteNativeRecording(
  uri: string
): Promise<NativeRecordingResult | null> {
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: 'base64',
    });
    if (!base64) return null;
    const mimeType = uri.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mp4';
    return { base64, mimeType };
  } finally {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

export async function stopAndCleanupNativeRecorder(
  recorder: AudioRecorder
): Promise<NativeRecordingResult | null> {
  await recorder.stop();
  const uri = recorder.uri;
  if (!uri) return null;
  return readAndDeleteNativeRecording(uri);
}

export async function cancelNativeRecorder(
  recorder: AudioRecorder,
  isRecording: boolean
): Promise<void> {
  try {
    if (isRecording) {
      await recorder.stop();
    }
  } catch {
    // Ignore stop errors during cleanup
  }
  const uri = recorder.uri;
  if (uri) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}
