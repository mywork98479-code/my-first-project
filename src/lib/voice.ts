import { apiFetch } from './api';
import { lipSyncEngine } from './lipSync';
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
  lipSyncEngine.stop();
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
          preset: config.voice.edgePreset || 'swara-sweet',
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          openaiVoice: config.voice.openaiVoice,
          voicestudioUrl: config.voice.voicestudioUrl || 'http://localhost:3900',
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        onFirstAudioMs?.(Math.round(performance.now() - tReq));
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.playbackRate = config.voice.rate;
        currentAudio = audio;
        audio.onplay = () => {
          lipSyncEngine.startFromText(clean, audio);
          onStart?.();
        };
        audio.onended = () => {
          lipSyncEngine.stop();
          URL.revokeObjectURL(url);
          currentAudio = null;
          onEnd?.();
        };
        audio.onerror = () => {
          lipSyncEngine.stop();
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

  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    lipSyncEngine.stop();
    onEnd?.();
  };
  const safetyTimer = window.setTimeout(finishOnce, Math.min(30000, Math.max(4000, clean.length * 110)));

  utterance.onstart = () => {
    lipSyncEngine.startFromText(clean);
    onStart?.();
  };
  utterance.onboundary = (e: SpeechSynthesisEvent) => {
    if (e.name === 'word') {
      const word = clean.slice(e.charIndex, e.charIndex + (e.charLength || 6));
      lipSyncEngine.pulseWord(word);
    }
  };
  utterance.onend = () => {
    window.clearTimeout(safetyTimer);
    finishOnce();
  };
  utterance.onerror = () => {
    window.clearTimeout(safetyTimer);
    finishOnce();
  };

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
        let vadTimer = 0;
        let vadCtx: AudioContext | null = null;
        let speechDetected = false;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = async () => {
          if (vadTimer) window.clearInterval(vadTimer);
          if (vadCtx) {
            void vadCtx.close().catch(() => {});
            vadCtx = null;
          }
          stream?.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
          if (blob.size < 200 || !speechDetected) {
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

        // Adaptive sensitive VAD silence detection -> auto-send on 950ms pause after speech
        try {
          vadCtx = new AudioContext();
          const src = vadCtx.createMediaStreamSource(mediaStream);
          const analyser = vadCtx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          let noiseFloor = 0.002;
          let samples = 0;
          let lastSpeechAt = performance.now();
          const startedAt = performance.now();

          vadTimer = window.setInterval(() => {
            if (stopped || !recorder || recorder.state === 'inactive') return;
            analyser.getByteTimeDomainData(buf);
            let sumSq = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / buf.length);
            const now = performance.now();
            samples++;
            if (samples <= 4 && !speechDetected) {
              noiseFloor = (noiseFloor * (samples - 1) + rms) / samples;
            }
            const threshold = Math.max(0.0045, Math.min(0.015, noiseFloor * 2.4));

            if (rms > threshold) {
              if (!speechDetected) {
                speechDetected = true;
                onInterim('Voice detected... (bolte hi auto-send hoga)');
              }
              lastSpeechAt = now;
            }
            if ((speechDetected && now - lastSpeechAt >= 950) || now - startedAt >= 12000) {
              stopped = true;
              recorder.stop();
            }
          }, 80);
        } catch {
          // Fallback if AudioContext is blocked
          speechDetected = true;
        }

        recorder.start(200);
        onInterim('Listening... (boliye, main sun rahi hoon)');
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

export function startWakeWordRecognition(
  lang: string,
  phrase: string,
  onWake: (command?: string) => void,
  onError: (msg: string) => void
): SpeechRecognizerHandle | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = lang || 'en-IN';
  rec.continuous = true;
  rec.interimResults = true;
  const target = phrase.trim().toLowerCase();

  rec.onresult = (event: SpeechRecognitionEventLike) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const txt = (event.results[i][0]?.transcript || '').trim();
      const lower = txt.toLowerCase();
      if (target && lower.includes(target)) {
        const after = txt.slice(lower.indexOf(target) + target.length).trim();
        try { rec.stop(); } catch { /* ignore */ }
        onWake(after || undefined);
        return;
      }
    }
  };
  rec.onerror = (event: { error?: string }) => {
    if (event.error && event.error !== 'aborted' && event.error !== 'no-speech') {
      onError(`Wake word error: ${event.error}`);
    }
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return {
    stop: () => {
      try { rec.stop(); } catch { /* ignore */ }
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
