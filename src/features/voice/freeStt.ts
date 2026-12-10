/**
 * Free Real-Time Speech-to-Text (Web Speech API)
 *
 * Uses the browser's built-in SpeechRecognition / webkitSpeechRecognition engine
 * for 100% free, zero-API-key, streaming live transcription on Web (Chrome, Edge, Safari, Android WebView).
 * Gracefully reports availability on native iOS/Android where expo-audio + backend handles audio.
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

export interface LiveSttController {
  stop: () => void;
}

export function startFreeLiveStt(callbacks: {
  lang?: string;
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
