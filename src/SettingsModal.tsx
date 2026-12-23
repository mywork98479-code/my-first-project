import { ChangeEvent, useEffect, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Upload,
  RotateCcw,
  Volume2,
  Mic,
} from 'lucide-react';
import {
  CompanionGender,
  EdgeVoicePreset,
  PersonaId,
  ProviderConfig,
  ProviderId,
} from '../types';
import {
  DEFAULT_AVATAR_SVG,
  DEFAULT_MALE_AVATAR_SVG,
  EDGE_VOICE_PRESETS,
  PERSONA_PRESETS,
  PROVIDER_DEFAULTS,
} from '../lib/storage';
import { testProviderConnection } from '../lib/chatStream';
import { speakText } from '../lib/voice';
import { apiFetch } from '../lib/api';

interface SettingsModalProps {
  config: ProviderConfig;
  onSave: (next: ProviderConfig) => void;
  onClose: () => void;
}

type SettingsTab = 'avatar' | 'voice' | 'brain' | 'tools';

export function SettingsModal({ config, onSave, onClose }: SettingsModalProps) {
  const [draft, setDraft] = useState<ProviderConfig>(config);
  const [tab, setTab] = useState<SettingsTab>('avatar');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const meta = PROVIDER_DEFAULTS[draft.provider];

  const handleProviderChange = (provider: ProviderId) => {
    const defaults = PROVIDER_DEFAULTS[provider];
    setDraft((prev) => ({
      ...prev,
      provider,
      model: defaults.model,
      baseUrl: defaults.baseUrl,
    }));
    setTestResult(null);
  };

  const handlePersonaChange = (personaId: PersonaId) => {
    setDraft((prev) => ({
      ...prev,
      personaId,
      systemPrompt:
        personaId === 'custom'
          ? prev.systemPrompt
          : PERSONA_PRESETS[personaId].prompt,
    }));
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({ ...prev, avatarDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);

    const form = new FormData();
    form.append('file', file);
    apiFetch('/api/avatar/upload', { method: 'POST', body: form }).catch(() => {});
  };

  const handleVoiceSampleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await apiFetch('/api/voice/sample', { method: 'POST', body: form });
      if (res.ok) {
        setDraft((prev) => ({
          ...prev,
          voice: { ...prev.voice, voiceSampleName: file.name },
        }));
      }
    } catch {
      // ignore
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testProviderConnection(draft);
      setTestResult({
        ok: res.ok,
        message: res.ok
          ? `Connected! Sample reply: "${res.sample || 'ok'}"`
          : res.error || 'Connection failed',
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection failed',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div>
            <h2>Customize Sathi AI (Sathi AI)</h2>
            <p className="muted">
              One-click Photo Avatar, Neural Female Voice, Mood Slider, aur Sathi AI Tools
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </div>

        <div className="settings-nav">
          {(
            [
              ['avatar', 'Avatar & Persona'],
              ['voice', 'Voice & Clone'],
              ['brain', 'AI Brain'],
              ['tools', 'Sathi AI Tools'],
            ] as [SettingsTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`nav-pill ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="modal-body">
          {tab === 'avatar' && (
            <>
              <div className="avatar-upload-row">
                <img
                  src={draft.avatarDataUrl}
                  alt="Avatar preview"
                  className="avatar-preview"
                />
                <div className="avatar-upload-actions">
                  <label className="btn secondary small upload-label">
                    <Upload size={14} /> Upload / Change UI Avatar
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={handleAvatarUpload}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      apiFetch('/api/avatar/current', { method: 'DELETE' }).catch(() => {});
                      setDraft((prev) => ({
                        ...prev,
                        avatarDataUrl:
                          prev.gender === 'male'
                            ? DEFAULT_MALE_AVATAR_SVG
                            : DEFAULT_AVATAR_SVG,
                      }));
                    }}
                  >
                    <RotateCcw size={14} /> Delete / Reset Avatar
                  </button>
                  <p className="muted">
                    Preview updates the Sathi UI immediately. Stored locally in <code>.data/avatar.*</code>. Only upload images you own or have consent to use.
                  </p>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="companion-name">Companion Name</label>
                  <input
                    id="companion-name"
                    type="text"
                    value={draft.companionName}
                    onChange={(e) =>
                      setDraft({ ...draft, companionName: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="companion-gender">Voice &amp; Avatar Gender</label>
                  <select
                    id="companion-gender"
                    value={draft.gender}
                    onChange={(e) => {
                      const g = e.target.value as CompanionGender;
                      const nextPreset: EdgeVoicePreset =
                        g === 'male' ? 'madhur-warm' : 'swara-sweet';
                      const isUsingDefaultAvatar =
                        draft.avatarDataUrl === DEFAULT_AVATAR_SVG ||
                        draft.avatarDataUrl === DEFAULT_MALE_AVATAR_SVG;
                      setDraft({
                        ...draft,
                        gender: g,
                        avatarDataUrl: isUsingDefaultAvatar
                          ? g === 'male'
                            ? DEFAULT_MALE_AVATAR_SVG
                            : DEFAULT_AVATAR_SVG
                          : draft.avatarDataUrl,
                        voice: {
                          ...draft.voice,
                          edgePreset: nextPreset,
                          openaiVoice: g === 'male' ? 'onyx' : 'nova',
                        },
                      });
                    }}
                  >
                    <option value="female">Female (Sathi GF / Assistant)</option>
                    <option value="male">Male (Sathi AI / Male Companion)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="persona-select">Personality Preset</label>
                  <select
                    id="persona-select"
                    value={draft.personaId}
                    onChange={(e) =>
                      handlePersonaChange(e.target.value as PersonaId)
                    }
                  >
                    {(Object.keys(PERSONA_PRESETS) as PersonaId[]).map((id) => (
                      <option key={id} value={id}>
                        {PERSONA_PRESETS[id].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label>
                  Mood &amp; Warmth Slider ({Math.round(draft.moodWarmth * 100)}% —{' '}
                  {draft.moodWarmth >= 0.7
                    ? 'Caring & Expressive'
                    : draft.moodWarmth >= 0.4
                      ? 'Balanced'
                      : 'Strict Sathi AI'}
                  )
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={draft.moodWarmth}
                  onChange={(e) =>
                    setDraft({ ...draft, moodWarmth: Number(e.target.value) })
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="live-portrait-url">
                  Optional LivePortrait / MuseTalk GPU Server URL (for full lip-sync)
                </label>
                <input
                  id="live-portrait-url"
                  type="text"
                  placeholder="http://localhost:7860 (leave empty for lightweight CSS animation)"
                  value={draft.livePortraitUrl}
                  onChange={(e) =>
                    setDraft({ ...draft, livePortraitUrl: e.target.value })
                  }
                />
              </div>

              <div className="field">
                <label htmlFor="system-prompt">Behavior / System Prompt</label>
                <textarea
                  id="system-prompt"
                  rows={3}
                  value={draft.systemPrompt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      personaId: 'custom',
                      systemPrompt: e.target.value,
                    })
                  }
                />
              </div>
            </>
          )}

          {tab === 'voice' && (
            <>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.voice.enabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      voice: { ...draft.voice, enabled: e.target.checked },
                    })
                  }
                />
                <span>Speak replies aloud automatically (Voice-first mode)</span>
              </label>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="tts-mode">Voice Engine</label>
                  <select
                    id="tts-mode"
                    value={draft.voice.ttsMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: {
                          ...draft.voice,
                          ttsMode: e.target.value as 'edge' | 'browser' | 'openai' | 'voicestudio',
                        },
                      })
                    }
                  >
                    <option value="edge">Edge-TTS Neural Female (Free &amp; Realistic)</option>
                    <option value="voicestudio">VoiceStudio (Local OmniVoice / Voice Clone)</option>
                    <option value="browser">Browser Built-in Voice (Offline)</option>
                    <option value="openai">OpenAI TTS (requires OpenAI key)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="stt-lang">Mic Language (STT)</label>
                  <select
                    id="stt-lang"
                    value={draft.voice.sttLang}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: {
                          ...draft.voice,
                          sttLang: e.target.value as 'en-IN' | 'hi-IN' | 'en-US',
                        },
                      })
                    }
                  >
                    <option value="en-IN">Hinglish / English (India)</option>
                    <option value="hi-IN">Hindi (hi-IN)</option>
                    <option value="en-US">English (US)</option>
                  </select>
                </div>
              </div>

              {draft.voice.ttsMode === 'voicestudio' && (
                <div className="field">
                  <label htmlFor="voicestudio-url">VoiceStudio Local Server URL (debpalash/VoiceStudio)</label>
                  <input
                    id="voicestudio-url"
                    type="text"
                    value={draft.voice.voicestudioUrl || 'http://127.0.0.1:3900'}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, voicestudioUrl: e.target.value },
                      })
                    }
                    placeholder="http://127.0.0.1:3900"
                  />
                  <p className="muted">Use VoiceStudio's service root (default port 3900), not the /v1 URL. For remote servers, use HTTPS.</p>
                  <label htmlFor="voicestudio-profile">VoiceStudio voice profile ID</label>
                  <input
                    id="voicestudio-profile"
                    type="text"
                    value={draft.voice.voicestudioVoice || 'default'}
                    onChange={(e) => setDraft({ ...draft, voice: { ...draft.voice, voicestudioVoice: e.target.value } })}
                    placeholder="default or your voice profile ID"
                  />
                </div>
              )}

              <section className="field wakeword-settings">
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={draft.wakeWord?.enabled ?? false}
                    onChange={(e) => setDraft({ ...draft, wakeWord: { ...(draft.wakeWord || { phrase: 'Hey Sathi' }), enabled: e.target.checked } })}
                  />
                  <span>Enable hands-free wake word (microphone stays on while enabled)</span>
                </label>
                <label htmlFor="wake-phrase">Wake phrase</label>
                <input
                  id="wake-phrase"
                  type="text"
                  value={draft.wakeWord?.phrase || 'Hey Sathi'}
                  onChange={(e) => setDraft({ ...draft, wakeWord: { ...(draft.wakeWord || { enabled: false }), phrase: e.target.value } })}
                  maxLength={48}
                />
                <p className="muted">Opt-in only. Browser/OS speech recognition may process audio outside this app. Requires a browser with continuous SpeechRecognition; switch off here or revoke microphone permission to stop.</p>
              </section>

              {draft.voice.ttsMode === 'edge' && (
                <div className="field">
                  <label htmlFor="edge-preset">Neural Voice Preset ({draft.gender})</label>
                  <select
                    id="edge-preset"
                    value={draft.voice.edgePreset}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: {
                          ...draft.voice,
                          edgePreset: e.target.value as EdgeVoicePreset,
                        },
                      })
                    }
                  >
                    {(Object.keys(EDGE_VOICE_PRESETS) as EdgeVoicePreset[]).map(
                      (id) => (
                        <option key={id} value={id}>
                          {EDGE_VOICE_PRESETS[id].label}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}

              {draft.voice.ttsMode === 'browser' && (
                <div className="field">
                  <label htmlFor="browser-voice">Browser Voice Selection</label>
                  <select
                    id="browser-voice"
                    value={draft.voice.browserVoiceName}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, browserVoiceName: e.target.value },
                      })
                    }
                  >
                    <option value="">Auto-pick best female voice</option>
                    {voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {draft.voice.ttsMode === 'openai' && (
                <div className="field">
                  <label htmlFor="openai-voice">OpenAI Voice</label>
                  <select
                    id="openai-voice"
                    value={draft.voice.openaiVoice}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: {
                          ...draft.voice,
                          openaiVoice: e.target.value as ProviderConfig['voice']['openaiVoice'],
                        },
                      })
                    }
                  >
                    <option value="nova">Nova (Warm Female)</option>
                    <option value="shimmer">Shimmer (Expressive Female)</option>
                    <option value="onyx">Onyx (Deep Sathi AI Male)</option>
                    <option value="echo">Echo (Warm Male)</option>
                    <option value="alloy">Alloy</option>
                  </select>
                </div>
              )}

              <div className="field-row">
                <div className="field">
                  <label>Speed ({draft.voice.rate.toFixed(2)}x)</label>
                  <input
                    type="range"
                    min="0.75"
                    max="1.35"
                    step="0.05"
                    value={draft.voice.rate}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, rate: Number(e.target.value) },
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Pitch ({draft.voice.pitch.toFixed(2)})</label>
                  <input
                    type="range"
                    min="0.8"
                    max="1.35"
                    step="0.05"
                    value={draft.voice.pitch}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, pitch: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>

              <div className="avatar-upload-actions">
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() =>
                    speakText(
                      `Hey! Main ${draft.companionName || 'Sathi'} hoon. Bolo aaj kya kaam karna hai?`,
                      draft
                    )
                  }
                >
                  <Volume2 size={14} /> Test Voice
                </button>

                <label className="btn ghost small upload-label">
                  <Mic size={14} /> Upload 5–10s Voice Sample
                  <input
                    type="file"
                    accept="audio/*"
                    hidden
                    onChange={handleVoiceSampleUpload}
                  />
                </label>
                {draft.voice.voiceSampleName && (
                  <>
                    <span className="muted">Saved: {draft.voice.voiceSampleName}</span>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        apiFetch('/api/voice/sample', { method: 'DELETE' }).catch(() => {});
                        setDraft((prev) => ({
                          ...prev,
                          voice: { ...prev.voice, voiceSampleName: '' },
                        }));
                      }}
                    >
                      Delete Sample
                    </button>
                  </>
                )}
              </div>
              <p className="muted">
                STT runs locally via faster-whisper if installed, or via your chosen{' '}
                {draft.provider === 'gemini' || draft.provider === 'openai'
                  ? `${draft.provider} API key`
                  : 'local provider'}
                . Voice samples are stored locally in <code>.data/voice_sample.*</code>.
              </p>
            </>
          )}

          {tab === 'brain' && (
            <>
              <div className="field">
                <label>AI Provider</label>
                <div className="provider-tabs">
                  {(['gemini', 'openai', 'groq', 'ollama'] as ProviderId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`tab-btn ${draft.provider === id ? 'active' : ''}`}
                      onClick={() => handleProviderChange(id)}
                    >
                      {PROVIDER_DEFAULTS[id].label}
                    </button>
                  ))}
                </div>
              </div>

              {meta.needsKey && (
                <div className="field">
                  <label htmlFor="api-key">API Key (stored locally)</label>
                  <input
                    id="api-key"
                    type="password"
                    placeholder={`Enter your ${draft.provider} API key`}
                    value={draft.apiKey}
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  />
                </div>
              )}

              <div className="field-row">
                <div className="field">
                  <label htmlFor="model-name">Model</label>
                  <input
                    id="model-name"
                    type="text"
                    value={draft.model}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="base-url">Base URL</label>
                  <input
                    id="base-url"
                    type="text"
                    value={draft.baseUrl}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  />
                </div>
              </div>

              {testResult && (
                <div className={`status-banner ${testResult.ok ? 'ok' : 'err'}`}>
                  {testResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{testResult.message}</span>
                </div>
              )}
            </>
          )}

          {tab === 'tools' && (
            <div className="tools-list">
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.tools.memory}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tools: { ...draft.tools, memory: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>SQLite Long-Term Memory:</strong> Automatically remember facts about you
                </span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.tools.reminders}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tools: { ...draft.tools, reminders: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>Sathi AI Reminders:</strong> Create and track reminders via voice or chat
                </span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.tools.pcControl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tools: { ...draft.tools, pcControl: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>PC Control (Apps &amp; File Search):</strong> Open local apps &amp; search Desktop/Documents/Downloads
                </span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.tools.webSearch}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tools: { ...draft.tools, webSearch: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>Web Search:</strong> Free instant lookups using DuckDuckGo
                </span>
              </label>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={draft.tools.openUrl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      tools: { ...draft.tools, openUrl: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>Open Websites:</strong> Open requested HTTPS links in a new tab
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {tab === 'brain' && (
            <button
              type="button"
              className="btn secondary"
              onClick={handleTest}
              disabled={testing}
            >
              {testing ? <Loader2 size={15} className="spin" /> : null}
              Test Connection
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
