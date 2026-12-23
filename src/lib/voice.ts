import { apiFetch } from './api';
import { ProviderConfig, VoiceConfig } from '../types';

let currentAudio: HTMLAudioElement | null = null;
let currentTtsAbort: AbortController | null = null;
let ttsQueue: Array<{
  text: string;
  config: ProviderConfig;
  onFirstAudioMs?: (ms: number) => void;
  onPlayStart?: (ms: number) => void;
}> = [];
let ttsPlaying = false;
let queueCallbacks: { onStart?: () => void; onEnd?: () => void } = {};

export function stopSpeaking(): void {
  ttsQueue = [];
  ttsPlaying = false;
  if (currentTtsAbort) {
    currentTtsAbort.abort();
    currentTtsAbort = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  queueCallbacks.onEnd?.();
}

export function enqueueSpeech(
  sentence: string,
  config: ProviderConfig,
  onStart?: () => void,
  onEnd?: () => void,
  onFirstAudioMs?: (ms: number) => void,
  onPlayStart?: (ms: number) => void
): void {
  const clean = sentence.replace(/\[TOOL:[^\]]+\]/g, '').replace(/\[EMOTION:[^\]]+\]/gi, '').trim();
  if (!clean || !config.voice.enabled) return;
  queueCallbacks = { onStart, onEnd };
  ttsQueue.push({ text: clean, config, onFirstAudioMs, onPlayStart });
  if (!ttsPlaying) {
    void drainTtsQueue();
  }
}

async function drainTtsQueue(): Promise<void> {
  if (ttsPlaying) return;
  ttsPlaying = true;
  while (ttsQueue.length > 0) {
    const item = ttsQueue.shift();
    if (!item) break;
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      void speakText(
        item.text,
        item.config,
        () => {
          item.onPlayStart?.(Math.round(performance.now() - t0));
          queueCallbacks.onStart?.();
        },
        () => resolve(),
        (firstMs) => item.onFirstAudioMs?.(firstMs)
      );
    });
  }
  ttsPlaying = false;
  queueCallbacks.onEnd?.();
}

export function pickPreferredFemaleVoice(
  voices: SpeechSynthesisVoice[],
  preferredName?: string
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const femaleHints = [
    'swara',
    'neerja',
    'heera',
    'kalpana',
    'priya',
    'jenny',
    'aria',
    'samantha',
    'victoria',
    'google हिन्दी',
    'google uk english female',
    'google us english',
    'female',
    'zira',
  ];

  const lower = (s: string) => s.toLowerCase();
  for (const hint of femaleHints) {
    const match = voices.find((v) => lower(v.name).includes(hint));
    if (match) return match;
  }

  return (
    voices.find((v) => v.lang.startsWith('en-IN') || v.lang.startsWith('hi')) ||
    voices.find((v) => v.lang.startsWith('en')) ||
    voices[0]
  );
}

export async function speakText(
  text: string,
  config: ProviderConfig,
  onStart?: () => void,
  onEnd?: () => void,
  onFirstAudioMs?: (ms: number) => void
): Promise<void> {
  const clean = text.replace(/\[TOOL:[^\]]+\]/g, '').trim();
  if (!clean || !config.voice.enabled) {
    onEnd?.();
    return;
  }

  // Primary: Edge-TTS Neural Voices (free) or OpenAI TTS
  if (
    config.voice.ttsMode === 'edge' ||
    config.voice.ttsMode === 'voicestudio' ||
    (config.voice.ttsMode === 'openai' && config.apiKey.trim())
  ) {
    try {
      const tReq = performance.now();
      currentTtsAbort = new AbortController();
      const res = await apiFetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: currentTtsAbort.signal,
        body: JSON.stringify({
          text: clean,
          mode: config.voice.ttsMode,
          preset: config.voice.ttsMode === 'voicestudio'
            ? (config.voice.voicestudioVoice || 'default')
            : (config.voice.edgePreset || 'swara-sweet'),
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          openaiVoice: config.voice.openaiVoice,
          voicestudioUrl: config.voice.voicestudioUrl || 'http://127.0.0.1:7860',
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        onFirstAudioMs?.(Math.round(performance.now() - tReq));
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.playbackRate = config.voice.rate;
        currentAudio = audio;
        audio.onplay = () => onStart?.();
        audio.onended = () => {
          URL.revokeObjectURL(url);
          currentAudio = null;
          onEnd?.();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          currentAudio = null;
          onEnd?.();
        };
        await audio.play();
        return;
      }
    } catch {
      // Fallback gracefully to browser TTS unless aborted
      if (currentTtsAbort?.signal.aborted) {
        onEnd?.();
        return;
      }
    }
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return;
  }

  const utterance = new SpeechSynthesisUtterance(clean);
  const voices = window.speechSynthesis.getVoices();
  const chosen = pickPreferredFemaleVoice(voices, config.voice.browserVoiceName);
  if (chosen) utterance.voice = chosen;
  utterance.rate = config.voice.rate;
  utterance.pitch = config.voice.pitch;

  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();

  window.speechSynthesis.speak(utterance);
}

export interface SpeechRecognizerHandle {
  stop: () => void;
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const hasMedia = Boolean(navigator.mediaDevices?.getUserMedia);
  const w = window as unknown as Record<string, unknown>;
  return hasMedia || Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startListening(
  voice: VoiceConfig,
  onInterim: (text: string) => void,
  onFinal: (text: string) => void,
  onError: (msg: string) => void,
  onEnd: () => void,
  providerConfig?: ProviderConfig
): SpeechRecognizerHandle | null {
  if (typeof window === 'undefined') return null;

  stopSpeaking();

  const isElectron = navigator.userAgent.toLowerCase().includes('electron');
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  const Ctor = !isElectron ? w.SpeechRecognition || w.webkitSpeechRecognition : undefined;

  // Reliable MediaRecorder -> /api/voice/stt path for Electron & fallback
  if (!Ctor && navigator.mediaDevices?.getUserMedia) {
    let recorder: MediaRecorder | null = null;
    let stream: MediaStream | null = null;
    const chunks: Blob[] = [];
    let stopped = false;

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((mediaStream) => {
        if (stopped) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;
        recorder = new MediaRecorder(mediaStream);
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = async () => {
          stream?.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
          if (blob.size < 200) {
            onEnd();
            return;
          }
          onInterim('Transcribing...');
          try {
            const form = new FormData();
            form.append('file', blob, 'speech.webm');
            form.append('language', voice.sttLang.slice(0, 2));
            if (providerConfig) {
              form.append('provider', providerConfig.provider);
              form.append('apiKey', providerConfig.apiKey);
              form.append('baseUrl', providerConfig.baseUrl);
              form.append('model', providerConfig.model);
            }
            const res = await apiFetch('/api/voice/stt', { method: 'POST', body: form });
            const data = await res.json();
            if (data.ok && data.text) {
              onFinal(data.text);
            } else if (data.error) {
              onError(data.error);
            }
          } catch (err) {
            onError(err instanceof Error ? err.message : 'Mic transcription failed');
          } finally {
            onEnd();
          }
        };
        recorder.start();
        onInterim('Recording... tap Mic again to send');
      })
      .catch((err) => {
        onError(`Mic permission error: ${err instanceof Error ? err.message : String(err)}`);
        onEnd();
      });

    return {
      stop: () => {
        stopped = true;
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          stream?.getTracks().forEach((t) => t.stop());
          onEnd();
        }
      },
    };
  }

  if (!Ctor) {
    onError('Microphone is not supported in this environment.');
    onEnd();
    return null;
  }

  const rec = new Ctor();
  rec.lang = voice.sttLang;
  rec.interimResults = true;
  rec.continuous = false;

  let finalText = '';

  rec.onresult = (event: SpeechRecognitionEventLike) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText += transcript + ' ';
      } else {
        interim += transcript;
      }
    }
    if (interim) onInterim(interim.trim());
  };

  rec.onerror = (event: { error?: string }) => {
    if (event.error && event.error !== 'aborted' && event.error !== 'no-speech') {
      onError(`Mic error: ${event.error}`);
    }
  };

  rec.onend = () => {
    const trimmed = finalText.trim();
    if (trimmed) onFinal(trimmed);
    onEnd();
  };

  rec.start();
  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    },
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript?: string };
  }>;
}

/**
 * Opt-in hands-free wake phrase detection using the browser/OS SpeechRecognition API.
 * This API may send audio to the browser vendor's recognition service. It is never
 * started unless the user enables it in Settings.
 */
export function startWakeWordRecognition(
  language: string,
  phrase: string,
  onWake: (command: string) => void,
  onError: (message: string) => void
): SpeechRecognizerHandle | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const wakePhrase = phrase.trim();
  if (!wakePhrase) return null;
  const recognition = new Ctor();
  let stopped = false;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  recognition.lang = language;
  recognition.continuous = true;
  recognition.interimResults = false;

  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (!result?.isFinal) continue;
      const transcript = result[0]?.transcript?.trim() || '';
      const lowerText = transcript.toLocaleLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
      const lowerPhrase = wakePhrase.toLocaleLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
      const phraseAt = lowerText.indexOf(lowerPhrase);
      if (phraseAt < 0) continue;
      const command = `${lowerText.slice(0, phraseAt)} ${lowerText.slice(phraseAt + lowerPhrase.length)}`.trim();
      stopped = true;
      recognition.stop();
      onWake(command);
      return;
    }
  };
  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      stopped = true;
      onError('Wake word needs microphone permission and browser SpeechRecognition support.');
    }
  };
  recognition.onend = () => {
    if (stopped) return;
    restartTimer = setTimeout(() => {
      if (!stopped) {
        try { recognition.start(); } catch { /* Browser may still be shutting down the previous session. */ }
      }
    }, 500);
  };
  try {
    recognition.start();
  } catch {
    return null;
  }

  return {
    stop: () => {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      recognition.stop();
    },
  };
}
