/**
 * Lightweight 16 kHz Mono RIFF PCM WAV Recorder (Web Audio API)
 *
 * - Captures mono PCM via AudioContext / webkitAudioContext (works across iOS Safari, Android Chrome, Desktop).
 * - Downsamples to 16,000 Hz and encodes 16-bit PCM WAV (`audio/wav`) -> Base64.
 * - Strictly releases AudioContext, nodes, and MediaStreamTracks on Stop, Cancel, or error.
 */

export interface WavRecordingResult {
  base64: string;
  mimeType: 'audio/wav';
  durationSec: number;
}

export interface WavRecorderHandle {
  stop: () => Promise<WavRecordingResult>;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16000;
const MIN_DURATION_SEC = 0.3;
const SILENCE_RMS_THRESHOLD = 0.002;

export function isWebWavRecorderSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const AudioCtx =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Boolean(AudioCtx && navigator.mediaDevices?.getUserMedia);
}

function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === TARGET_SAMPLE_RATE) return input;
  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

function encodeWav16Bit(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function startWebWavRecorder(options?: {
  onVolume?: (level: number) => void;
  maxDurationMs?: number;
  onMaxDuration?: () => void;
}): Promise<WavRecorderHandle> {
  const AudioCtx =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Browser audio recording is not supported on this device.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  let released = false;

  const maxTimer =
    options?.maxDurationMs && options.onMaxDuration
      ? setTimeout(() => {
          options.onMaxDuration?.();
        }, options.maxDurationMs)
      : null;

  processor.onaudioprocess = (event) => {
    if (released) return;
    const channelData = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(channelData.length);
    copy.set(channelData);
    chunks.push(copy);
    totalSamples += copy.length;

    if (options?.onVolume) {
      let sumSq = 0;
      for (let i = 0; i < copy.length; i++) {
        sumSq += copy[i] * copy[i];
      }
      const rms = Math.sqrt(sumSq / copy.length);
      options.onVolume(Math.max(0.12, Math.min(1, rms * 9)));
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const releaseHardware = () => {
    if (released) return;
    released = true;
    if (maxTimer) clearTimeout(maxTimer);
    processor.onaudioprocess = null;
    try {
      source.disconnect();
    } catch {
      // ignore
    }
    try {
      processor.disconnect();
    } catch {
      // ignore
    }
    try {
      silentGain.disconnect();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    if (audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  };

  return {
    cancel: () => {
      releaseHardware();
      chunks.length = 0;
    },
    stop: async () => {
      const sampleRate = audioCtx.sampleRate || 44100;
      releaseHardware();

      const durationSec = totalSamples / sampleRate;
      if (durationSec < MIN_DURATION_SEC || totalSamples === 0) {
        chunks.length = 0;
        throw new Error('Recording was too short. Hold and speak clearly, then tap Stop.');
      }

      const merged = new Float32Array(totalSamples);
      let offset = 0;
      let sumSq = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.length;
        for (let i = 0; i < chunk.length; i++) {
          sumSq += chunk[i] * chunk[i];
        }
      }
      chunks.length = 0;

      const overallRms = Math.sqrt(sumSq / totalSamples);
      if (overallRms < SILENCE_RMS_THRESHOLD) {
        throw new Error('No audio input detected (silent clip). Check your microphone and try again.');
      }

      const pcm16k = downsampleTo16k(merged, sampleRate);
      const wavBuffer = encodeWav16Bit(pcm16k, TARGET_SAMPLE_RATE);
      const base64 = arrayBufferToBase64(wavBuffer);

      return {
        base64,
        mimeType: 'audio/wav',
        durationSec,
      };
    },
  };
}
