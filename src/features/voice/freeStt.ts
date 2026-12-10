/**
 * Free Real-Time Speech-to-Text + Web Audio Recorder
 *
 * 1. Uses the browser's built-in SpeechRecognition / webkitSpeechRecognition (100% free, zero API keys).
 *    Starts synchronously inside the tap handler so iOS Safari & Chrome allow microphone access.
 * 2. Provides a Web MediaRecorder fallback using FileReader (never relying on expo-file-system blob reads).
 */

import { Platform } from 'react-native';

interface WebSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface WebSpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((ev: WebSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type WebSpeechCtor = new () => WebSpeechRecognitionInstance;

function getSpeechCtor(): WebSpeechCtor | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: WebSpeechCtor;
    webkitSpeechRecognition?: WebSpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isFreeLiveSttSupported(): boolean {
  return getSpeechCtor() !== null;
}

export function isWebAudioRecorderSupported(): boolean {
  return (
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export interface LiveSttController {
  stop: () => void;
}

export function startFreeLiveStt(callbacks: {
  lang?: string;
  onStart?: () => void;
  onTranscript: (fullTranscript: string, isFinal: boolean) => void;
  onError?: (reason: string) => void;
  onEnd?: () => void;
}): LiveSttController | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) return null;

  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = callbacks.lang ?? 'en-US';

  let finalizedText = '';

  recognition.onstart = () => {
    callbacks.onStart?.();
  };

  recognition.onresult = (event: WebSpeechRecognitionEvent) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0]?.transcript ?? '';
      if (result.isFinal) {
        finalizedText = `${finalizedText} ${text}`.trim();
      } else {
        interim = `${interim} ${text}`.trim();
      }
    }
    const combined = `${finalizedText} ${interim}`.trim();
    callbacks.onTranscript(combined, interim.length === 0);
  };

  recognition.onerror = (ev) => {
    callbacks.onError?.(ev.error ?? 'speech_error');
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  // Must be called synchronously within the user gesture handler for iOS Safari
  recognition.start();

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore if already stopped
      }
    },
  };
}

export interface WebAudioRecorderHandle {
  stopAndReadBase64: () => Promise<{ base64: string; mimeType: string } | null>;
}

export async function startWebMediaRecorder(): Promise<WebAudioRecorderHandle | null> {
  if (!isWebAudioRecorderSupported()) return null;

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = MediaRecorder.isTypeSupported('audio/webm')
    ? 'audio/webm'
    : MediaRecorder.isTypeSupported('audio/mp4')
    ? 'audio/mp4'
    : '';
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.start();

  return {
    stopAndReadBase64: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size === 0) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onloadend = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const base64 = result.includes(',') ? result.split(',')[1] : '';
            resolve(base64 ? { base64, mimeType: blob.type || 'audio/webm' } : null);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          resolve(null);
        }
      }),
  };
}
