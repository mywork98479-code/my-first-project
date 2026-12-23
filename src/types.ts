export type ProviderId = 'openai' | 'gemini' | 'groq' | 'ollama';

export type PersonaId = 'gf-sathi' | 'sathi-pro' | 'funny-bestie' | 'custom';

export type EmotionState =
  | 'caring'
  | 'happy'
  | 'playful'
  | 'excited'
  | 'focused'
  | 'empathy'
  | 'neutral';

export type TtsMode = 'edge' | 'browser' | 'openai' | 'voicestudio';

export type CompanionGender = 'female' | 'male';

export type EdgeVoicePreset =
  | 'swara-sweet'
  | 'neerja-warm'
  | 'jenny-energetic'
  | 'aria-calm'
  | 'madhur-warm'
  | 'prabhat-calm'
  | 'guy-energetic'
  | 'ryan-sathi';

export interface VoiceConfig {
  enabled: boolean;
  ttsMode: TtsMode;
  voicestudioUrl?: string;
  voicestudioVoice?: string;
  edgePreset: EdgeVoicePreset;
  browserVoiceName: string;
  openaiVoice: 'nova' | 'shimmer' | 'alloy' | 'echo' | 'fable' | 'onyx';
  rate: number;
  pitch: number;
  sttLang: 'en-IN' | 'hi-IN' | 'en-US';
  voiceSampleName?: string;
}

export interface EnabledTools {
  memory: boolean;
  reminders: boolean;
  webSearch: boolean;
  openUrl: boolean;
  pcControl: boolean;
}

export interface ProviderConfig {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  companionName: string;
  gender: CompanionGender;
  personaId: PersonaId;
  moodWarmth: number;
  systemPrompt: string;
  avatarDataUrl: string;
  livePortraitUrl: string;
  memoryPaused: boolean;
  voice: VoiceConfig;
  wakeWord: { enabled: boolean; phrase: string };
  tools: EnabledTools;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolUsed?: string;
  createdAt: number;
}

export interface MemoryItem {
  id: string;
  fact: string;
  createdAt: number;
}

export interface ReminderItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
}
