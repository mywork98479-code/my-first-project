import { apiFetch } from './api';
import {
  ChatMessage,
  EdgeVoicePreset,
  MemoryItem,
  PersonaId,
  ProviderConfig,
  ProviderId,
  ReminderItem,
} from '../types';

const CONFIG_KEY = 'sathi_ai_provider_config_v3';
const MESSAGES_KEY = 'sathi_ai_messages_v1';
const MEMORY_KEY = 'sathi_ai_memory_v1';
const REMINDERS_KEY = 'sathi_ai_reminders_v1';

export const DEFAULT_AVATAR_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#2b1b4d"/>
          <stop offset="100%" stop-color="#0f293a"/>
        </linearGradient>
        <linearGradient id="hair" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1e1b2e"/>
          <stop offset="100%" stop-color="#3a2449"/>
        </linearGradient>
      </defs>
      <rect width="240" height="240" rx="120" fill="url(#bg)"/>
      <path d="M55 125c0-48 29-78 65-78s65 30 65 78v65H55v-65z" fill="url(#hair)"/>
      <circle cx="120" cy="116" r="46" fill="#f4c7b8"/>
      <path d="M74 108c10-28 32-42 52-42 24 0 42 15 44 42-14-12-30-16-48-16s-34 4-48 16z" fill="url(#hair)"/>
      <ellipse cx="102" cy="116" rx="5" ry="6" fill="#1d1b26"/>
      <ellipse cx="138" cy="116" rx="5" ry="6" fill="#1d1b26"/>
      <circle cx="104" cy="114" r="1.8" fill="#fff"/>
      <circle cx="140" cy="114" r="1.8" fill="#fff"/>
      <path d="M107 136c7 7 19 7 26 0" fill="none" stroke="#c96b6b" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M78 195c8-24 26-34 42-34s34 10 42 34" fill="#7c5cff"/>
    </svg>`
  );

export const DEFAULT_MALE_AVATAR_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">
      <defs>
        <linearGradient id="mbg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#13223f"/>
          <stop offset="100%" stop-color="#1c1538"/>
        </linearGradient>
      </defs>
      <rect width="240" height="240" rx="120" fill="url(#mbg)"/>
      <circle cx="120" cy="116" r="46" fill="#e9baa6"/>
      <path d="M74 108c6-34 28-48 48-48 24 0 42 14 44 48-14-14-30-20-48-20s-32 6-44 20z" fill="#1e2436"/>
      <ellipse cx="102" cy="116" rx="5" ry="5.5" fill="#141824"/>
      <ellipse cx="138" cy="116" rx="5" ry="5.5" fill="#141824"/>
      <path d="M106 138c8 5 20 5 28 0" fill="none" stroke="#9e5a5a" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M76 196c8-24 26-34 44-34s36 10 44 34" fill="#3b82f6"/>
    </svg>`
  );

export const EDGE_VOICE_PRESETS: Record<EdgeVoicePreset, { label: string; gender: 'female' | 'male' }> = {
  'swara-sweet': { label: 'Swara — Sweet Hinglish / Hindi Female (Neural)', gender: 'female' },
  'neerja-warm': { label: 'Neerja — Warm Indian English Female (Neural)', gender: 'female' },
  'jenny-energetic': { label: 'Jenny — Energetic Female (Neural)', gender: 'female' },
  'aria-calm': { label: 'Aria — Calm Sathi AI Female (Neural)', gender: 'female' },
  'madhur-warm': { label: 'Madhur — Warm Hinglish / Hindi Male (Neural)', gender: 'male' },
  'prabhat-calm': { label: 'Prabhat — Indian English Male (Neural)', gender: 'male' },
  'guy-energetic': { label: 'Guy — Energetic Male (Neural)', gender: 'male' },
  'ryan-sathi': { label: 'Ryan — Sathi AI British Male (Neural)', gender: 'male' },
};

export const PERSONA_PRESETS: Record<
  PersonaId,
  { label: string; description: string; prompt: string }
> = {
  'gf-sathi': {
    label: 'Caring AI GF + Sathi AI',
    description: 'Sweet, expressive Hinglish/English companion who also gets Sathi AI tasks done.',
    prompt:
      'You are Sathi, a warm, affectionate, expressive female AI companion and smart Sathi AI-style personal assistant. Talk naturally in Hinglish or English to match the user, be caring, witty, and supportive, keep replies concise for voice playback, and proactively use your tools when the user asks to remember something, set a reminder, open an app, search files, or look something up.',
  },
  'sathi-pro': {
    label: 'Sathi AI Productivity',
    description: 'Sharp, focused personal AI assistant for tasks, research, and PC control.',
    prompt:
      'You are Sathi, a sharp, calm Sathi AI-style AI assistant. Be concise, structured, and action-oriented in English or Hinglish. Use available tools to manage reminders, memory, local apps, file searches, and quick lookups.',
  },
  'funny-bestie': {
    label: 'Funny Bestie',
    description: 'Playful, lighthearted friend with humor and warmth.',
    prompt:
      'You are Sathi, a fun, playful best friend who speaks natural Hinglish/English with light humor, encouragement, and concise voice-friendly answers.',
  },
  custom: {
    label: 'Custom Persona',
    description: 'Write your own personality and behavior prompt.',
    prompt: 'You are Sathi AI, a customizable voice-first AI companion.',
  },
};

export const PROVIDER_DEFAULTS: Record<
  ProviderId,
  { label: string; model: string; baseUrl: string; needsKey: boolean }
> = {
  openai: {
    label: 'OpenAI (BYOK)',
    model: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
  },
  gemini: {
    label: 'Google Gemini (BYOK)',
    model: 'gemini-3.5-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    needsKey: true,
  },
  groq: {
    label: 'Groq (Ultra-Fast BYOK)',
    model: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
  },
  ollama: {
    label: 'Ollama (Local / Free)',
    model: 'llama3.2',
    baseUrl: 'http://localhost:11434',
    needsKey: false,
  },
};

export const DEFAULT_CONFIG: ProviderConfig = {
  provider: 'gemini',
  apiKey: '',
  baseUrl: PROVIDER_DEFAULTS.gemini.baseUrl,
  model: PROVIDER_DEFAULTS.gemini.model,
  companionName: 'Sathi',
  gender: 'female',
  personaId: 'gf-sathi',
  moodWarmth: 0.75,
  systemPrompt: PERSONA_PRESETS['gf-sathi'].prompt,
  avatarDataUrl: DEFAULT_AVATAR_SVG,
  livePortraitUrl: '',
  memoryPaused: false,
  voice: {
    enabled: true,
    ttsMode: 'edge',
    voicestudioUrl: 'http://127.0.0.1:3900',
    voicestudioVoice: 'default',
    edgePreset: 'swara-sweet',
    browserVoiceName: '',
    openaiVoice: 'nova',
    rate: 1.02,
    pitch: 1.06,
    sttLang: 'en-IN',
    voiceSampleName: '',
  },
  wakeWord: { enabled: false, phrase: 'Hey Sathi' },
  tools: {
    memory: true,
    reminders: true,
    webSearch: true,
    openUrl: true,
    pcControl: true,
  },
};

export function loadConfig(): ProviderConfig {
  try {
    const raw =
      localStorage.getItem(CONFIG_KEY) ||
      localStorage.getItem('sathi_ai_provider_config_v2');
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    const merged: ProviderConfig = {
      ...DEFAULT_CONFIG,
      ...parsed,
      voice: { ...DEFAULT_CONFIG.voice, ...(parsed.voice || {}) },
      wakeWord: { ...DEFAULT_CONFIG.wakeWord, ...(parsed.wakeWord || {}) },
      tools: { ...DEFAULT_CONFIG.tools, ...(parsed.tools || {}) },
    };
    if (merged.provider === 'gemini' && merged.model === 'gemini-2.5-flash') {
      merged.model = DEFAULT_CONFIG.model;
    }
    if (!merged.voice.voicestudioUrl || merged.voice.voicestudioUrl === 'http://127.0.0.1:7860') {
      merged.voice.voicestudioUrl = 'http://127.0.0.1:3900';
    }
    return merged;
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: ProviderConfig): void {
  // Never store raw API keys in localStorage; persist keys in DPAPI Vault only.
  const safeCopy: ProviderConfig = { ...config, apiKey: '' };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(safeCopy));
  if (config.apiKey.trim()) {
    apiFetch('/api/vault/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: config.provider,
        api_key: config.apiKey.trim(),
        enabled: true,
        base_url: config.baseUrl,
        model: config.model,
      }),
    }).catch(() => {});
  }
  apiFetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(safeCopy),
  }).catch(() => {});
}

export function loadMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  localStorage.setItem(MESSAGES_KEY, JSON.stringify(messages.slice(-100)));
}

export function loadMemories(): MemoryItem[] {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMemories(items: MemoryItem[]): void {
  localStorage.setItem(MEMORY_KEY, JSON.stringify(items));
}

export function loadReminders(): ReminderItem[] {
  try {
    const raw = localStorage.getItem(REMINDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveReminders(items: ReminderItem[]): void {
  localStorage.setItem(REMINDERS_KEY, JSON.stringify(items));
}
