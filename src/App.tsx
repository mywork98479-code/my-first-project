import { useEffect, useRef, useState } from 'react';
import {
  Settings,
  Send,
  Square,
  Trash2,
  Sparkles,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Brain,
  History,
  ShieldAlert,
  RefreshCw,
  FileSpreadsheet,
} from 'lucide-react';
import { ChatMessage, EmotionState, MemoryItem, ProviderConfig, ReminderItem } from './types';
import {
  loadConfig,
  loadMemories,
  loadMessages,
  loadReminders,
  PERSONA_PRESETS,
  PROVIDER_DEFAULTS,
  saveConfig,
  saveMemories,
  saveMessages,
  saveReminders,
} from './lib/storage';
import { streamChat } from './lib/chatStream';
import { apiFetch } from './lib/api';
import {
  buildCompanionSystemPrompt,
  PendingToolCall,
  processAssistantTools,
} from './lib/tools';
import {
  enqueueSpeech,
  isSpeechRecognitionSupported,
  speakText,
  SpeechRecognizerHandle,
  startListening,
  startWakeWordRecognition,
  stopSpeaking,
} from './lib/voice';
import { SettingsModal } from './components/SettingsModal';
import { AvatarStage } from './components/AvatarStage';
import { MemoryPanel } from './components/MemoryPanel';
import { SathiHarnessDrawer } from './components/SathiHarnessDrawer';
import { ActivityPanel } from './components/ActivityPanel';
import { WorkflowsPanel } from './components/WorkflowsPanel';
import { HoloHud } from './components/HoloHud';

const STARTERS = [
  'Hey Sathi! Aaj mera mood thoda off hai, kuch sweet aur motivating bolo.',
  'Yaad rakhna mujhe evening 7 baje coding practice karni hai — reminder set karo.',
  'Sathi AI Mode: aaj ke top 3 productivity tips do Hinglish me.',
];

export function App() {
  const [config, setConfig] = useState<ProviderConfig>(() => loadConfig());
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadMessages());
  const [memories, setMemories] = useState<MemoryItem[]>(() => loadMemories());
  const [reminders, setReminders] = useState<ReminderItem[]>(() => loadReminders());

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [dreaming, setDreaming] = useState(false);
  const [callMode, setCallMode] = useState(true);
  const [emotion, setEmotion] = useState<EmotionState>('caring');
  const [showHud, setShowHud] = useState(true);
  const [taskProgress, setTaskProgress] = useState<{
    label: string;
    pct: number;
    logs: string[];
    done?: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [showWorkflows, setShowWorkflows] = useState(false);
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineMode, setOfflineMode] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [pendingTools, setPendingTools] = useState<PendingToolCall[]>([]);
  const [lastPrompt, setLastPrompt] = useState<string>('');
  const [latencyStats, setLatencyStats] = useState<{
    sttMs?: number;
    ttftMs?: number;
    ttsMs?: number;
    playMs?: number;
  }>({});
  const sessionAllowRef = useRef<Set<string>>(new Set());
  const micToggleRef = useRef<() => void>(() => {});
  const wakeHandleRef = useRef<SpeechRecognizerHandle | null>(null);
  const sendRef = useRef<(text: string) => void>(() => {});

  const abortRef = useRef<AbortController | null>(null);
  const recRef = useRef<SpeechRecognizerHandle | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveMessages(messages);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    saveMemories(memories);
  }, [memories]);

  useEffect(() => {
    saveReminders(reminders);
  }, [reminders]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => setBackendOk(r.ok))
      .catch(() => setBackendOk(false));
    fetch('/api/avatar/current')
      .then((res) => {
        if (res.ok) {
          setConfig((prev) => ({ ...prev, avatarDataUrl: '/api/avatar/current' }));
        }
      })
      .catch(() => {});

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        micToggleRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const handleSaveConfig = (next: ProviderConfig) => {
    setConfig(next);
    saveConfig(next);
    setError(null);
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || streaming) return;

    const needsKey = PROVIDER_DEFAULTS[config.provider].needsKey;
    if (needsKey && !config.apiKey.trim()) {
      // Key may be stored securely in DPAPI Vault on backend; check vault summary before blocking
      const vaultRes: Record<string, { has_key?: boolean }> = await apiFetch('/api/vault/keys')
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
      if (!vaultRes?.[config.provider]?.has_key) {
        setError(
          `Please add your ${config.provider} API key in Settings (or switch to local Ollama).`
        );
        setShowSettings(true);
        return;
      }
    }

    stopSpeaking();
    setSpeaking(false);
    setError(null);
    setLastPrompt(text);
    if (!overrideText) setInput('');

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };

    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
    };

    const history = [...messages, userMsg];
    setMessages([...history, assistantMsg]);
    setStreaming(true);
    setTaskProgress({
      label: 'Thinking & drafting...',
      pct: 30,
      logs: [`Prompt: "${text.slice(0, 60)}${text.length > 60 ? '...' : ''}"`],
    });

    const controller = new AbortController();
    abortRef.current = controller;

    let rawReply = '';
    let spokenCursor = 0;
    const tChatStart = performance.now();
    let gotFirstToken = false;
    const enrichedSystemPrompt = buildCompanionSystemPrompt(
      config,
      memories,
      reminders
    );

    try {
      // Fast deterministic Sathi AI intent check (instant local PC/memory/media actions)
      const intentRes = await apiFetch('/api/sathi/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, memoryPaused: config.memoryPaused }),
      })
        .then((r) => (r.ok ? r.json() : { handled: false }))
        .catch(() => ({ handled: false }));

      if (intentRes?.handled && intentRes.reply) {
        if (intentRes.emotion) setEmotion(intentRes.emotion);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: intentRes.reply, toolUsed: intentRes.tool }
              : m
          )
        );
        if (config.voice.enabled) {
          setTaskProgress({ label: 'Speaking reply...', pct: 95, logs: [`Executed: ${intentRes.tool}`] });
          await speakText(
            intentRes.reply,
            config,
            () => setSpeaking(true),
            () => {
              setSpeaking(false);
              setTaskProgress(null);
              if (callMode) setTimeout(() => micToggleRef.current(), 250);
            }
          );
        } else {
          setTaskProgress(null);
        }
        return;
      }

      // Cap context to last 8 turns to keep TTFT low
      const recentTurns = history.slice(-8).map((m) => ({ role: m.role, content: m.content }));
      await streamChat(
        config,
        recentTurns,
        (token) => {
          if (!gotFirstToken) {
            gotFirstToken = true;
            const ttft = Math.round(performance.now() - tChatStart);
            setLatencyStats((s) => ({ ...s, ttftMs: ttft }));
            console.info(`[Sathi Latency] LLM TTFT: ${ttft}ms`);
          }
          rawReply += token;
          const display = rawReply
            .replace(/\[TOOL:[^\]]*\]?/g, '')
            .replace(/\[EMOTION:[^\]]*\]?/gi, '')
            .trim();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: display } : m
            )
          );

          // Sentence-level streaming TTS queue
          if (config.voice.enabled && display.length > spokenCursor) {
            const unspoken = display.slice(spokenCursor);
            const boundary = unspoken.search(/([.!?।\n]|(?:\S+\s+){10,})/);
            if (boundary !== -1) {
              const endIdx = unspoken.search(/[.!?।\n]/);
              const cut = endIdx !== -1 ? endIdx + 1 : unspoken.length;
              const clause = unspoken.slice(0, cut).trim();
              if (clause.length >= 4) {
                spokenCursor += cut;
                enqueueSpeech(
                  clause,
                  config,
                  () => setSpeaking(true),
                  () => {
                    setSpeaking(false);
                    if (callMode) setTimeout(() => micToggleRef.current(), 250);
                  },
                  (ttsMs) => setLatencyStats((s) => ({ ...s, ttsMs })),
                  (playMs) => setLatencyStats((s) => ({ ...s, playMs }))
                );
              }
            }
          }
        },
        controller.signal,
        enrichedSystemPrompt
      );

      setTaskProgress((prev) => ({
        label: 'Selecting & running tools...',
        pct: 65,
        logs: [...(prev?.logs || []), 'Analyzing intent & executing tools...'],
      }));
      const toolResult = await processAssistantTools(
        rawReply,
        config,
        (label, pct, detail) =>
          setTaskProgress((prev) => ({
            label,
            pct,
            logs: detail ? [...(prev?.logs || []).slice(-4), detail] : prev?.logs || [],
          })),
        sessionAllowRef.current
      );
      if (toolResult.pendingApprovals.length > 0) {
        setPendingTools((prev) => [...prev, ...toolResult.pendingApprovals]);
      }
      if (toolResult.emotion) {
        setEmotion(toolResult.emotion);
      }
      if (toolResult.newMemories.length > 0) {
        setMemories((prev) => [
          ...prev,
          ...toolResult.newMemories.map((fact) => ({
            id: crypto.randomUUID(),
            fact,
            createdAt: Date.now(),
          })),
        ]);
      }
      if (toolResult.newReminders.length > 0) {
        setReminders((prev) => [
          ...prev,
          ...toolResult.newReminders.map((t) => ({
            id: crypto.randomUUID(),
            text: t,
            done: false,
            createdAt: Date.now(),
          })),
        ]);
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: toolResult.cleanedText,
                toolUsed: toolResult.usedLabels.join(' · ') || undefined,
              }
            : m
        )
      );

      if (config.voice.enabled && toolResult.cleanedText) {
        const remaining = toolResult.cleanedText.slice(spokenCursor).trim();
        if (remaining) {
          enqueueSpeech(
            remaining,
            config,
            () => setSpeaking(true),
            () => {
              setSpeaking(false);
              setTaskProgress((prev) =>
                prev && prev.logs.length > 1
                  ? { ...prev, label: 'Work complete', pct: 100, done: true }
                  : null
              );
              if (callMode) setTimeout(() => micToggleRef.current(), 250);
            },
            (ttsMs) => setLatencyStats((s) => ({ ...s, ttsMs })),
            (playMs) => setLatencyStats((s) => ({ ...s, playMs }))
          );
        }
      } else {
        setTaskProgress((prev) =>
          prev && prev.logs.length > 1
            ? { ...prev, label: 'Work complete', pct: 100, done: true }
            : null
        );
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Failed to get response';
        setError(msg);
        setMessages((prev) =>
          prev.filter((m) => !(m.id === assistantId && m.content === ''))
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setTaskProgress((prev) => (prev?.label === 'Speaking reply...' ? prev : null));
    }
  };

  const handleToggleMic = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }

    stopSpeaking();
    setSpeaking(false);
    setError(null);
    setListening(true);

    const tMicStart = performance.now();
    recRef.current = startListening(
      config.voice,
      (interim) => setInput(interim),
      (finalTranscript) => {
        const sttMs = Math.round(performance.now() - tMicStart);
        setLatencyStats((s) => ({ ...s, sttMs }));
        console.info(`[Sathi Latency] STT: ${sttMs}ms`);
        setInput('');
        handleSend(finalTranscript);
      },
      (msg) => setError(msg),
      () => setListening(false),
      config
    );
  };

  micToggleRef.current = handleToggleMic;

  useEffect(() => {
    if (!callMode) {
      if (listening) {
        recRef.current?.stop();
        setListening(false);
      }
      return;
    }
    if (listening || streaming || speaking || showSettings || !isSpeechRecognitionSupported()) {
      return;
    }
    const timer = window.setTimeout(() => {
      micToggleRef.current();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [callMode, listening, streaming, speaking, showSettings]);
  sendRef.current = (text) => { void handleSend(text); };

  useEffect(() => {
    wakeHandleRef.current?.stop();
    wakeHandleRef.current = null;
    if (!config.wakeWord?.enabled || !config.wakeWord.phrase.trim() || streaming || speaking || listening || showSettings) {
      return;
    }
    const wakeHandle = startWakeWordRecognition(
      config.voice.sttLang,
      config.wakeWord.phrase,
      (command) => {
        wakeHandleRef.current?.stop();
        wakeHandleRef.current = null;
        if (command) sendRef.current(command);
        else micToggleRef.current();
      },
      (message) => setError(message)
    );
    wakeHandleRef.current = wakeHandle;
    if (!wakeHandle) setError('Wake phrase is unavailable in this browser. Use Chrome/Edge with SpeechRecognition, or turn wake word off.');
    return () => {
      wakeHandle?.stop();
      if (wakeHandleRef.current === wakeHandle) wakeHandleRef.current = null;
    };
  }, [config.wakeWord?.enabled, config.wakeWord?.phrase, config.voice.sttLang, streaming, speaking, listening, showSettings]);

  return (
    <div className="app-shell">
      {showHud ? (
        <HoloHud
          config={config}
          messages={messages}
          input={input}
          onInputChange={setInput}
          onSend={handleSend}
          onStopStream={() => abortRef.current?.abort()}
          onToggleMic={handleToggleMic}
          streaming={streaming}
          speaking={speaking}
          listening={listening}
          isOnline={isOnline}
          backendOk={backendOk}
          emotion={emotion}
          onOpenSettings={() => setShowSettings(true)}
          onOpenMemory={() => setShowMemory(true)}
          onOpenActivity={() => setShowActivity(true)}
          onOpenWorkflows={() => setShowWorkflows(true)}
          micSupported={isSpeechRecognitionSupported()}
          siriMode={callMode}
          onToggleSiriMode={() => setCallMode((v) => !v)}
          offlineMode={offlineMode}
          onToggleOfflineMode={() => {
            setOfflineMode((prev) => {
              const next = !prev;
              if (next) {
                handleSaveConfig({
                  ...config,
                  provider: 'ollama',
                  model: 'llama3.2',
                  baseUrl: 'http://localhost:11434',
                  voice: { ...config.voice, ttsMode: 'browser' },
                });
              }
              return next;
            });
          }}
        />
      ) : (
      <>
      <header className="topbar">
        <AvatarStage
          name={config.companionName || 'Sathi'}
          avatarDataUrl={config.avatarDataUrl}
          speaking={speaking}
          listening={listening}
          thinking={streaming}
          dreaming={dreaming}
          emotion={emotion}
          personaLabel={PERSONA_PRESETS[config.personaId]?.label || 'Custom'}
          onStopSpeaking={() => {
            stopSpeaking();
            setSpeaking(false);
          }}
        />

        <div className="topbar-actions">
          <button
            className={`btn small ${showHud ? 'primary' : 'secondary'}`}
            onClick={() => setShowHud((v) => !v)}
            title="Toggle Sathi AI HUD"
          >
            HUD
          </button>
          <button
            className="btn secondary small"
            onClick={() =>
              handleSaveConfig({
                ...config,
                voice: { ...config.voice, enabled: !config.voice.enabled },
              })
            }
            title={config.voice.enabled ? 'Mute voice' : 'Enable voice'}
          >
            {config.voice.enabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          <button
            className="btn secondary small"
            onClick={() => setShowMemory(true)}
            title="Editable Memory & Reminders"
          >
            <Brain size={15} />
            <span>{memories.length + reminders.filter((r) => !r.done).length}</span>
          </button>

          {messages.length > 0 && (
            <button
              className="btn ghost small"
              onClick={() => setMessages([])}
              disabled={streaming}
              title="Clear chat"
            >
              <Trash2 size={15} />
            </button>
          )}

          <button
            className="btn secondary small"
            onClick={() => setShowActivity(true)}
            title="Activity Log & Undo"
          >
            <History size={15} />
          </button>

          <button
            className="btn secondary small"
            onClick={() => setShowWorkflows(true)}
            title="Excel & Teach/Replay Workflows"
          >
            <FileSpreadsheet size={15} />
          </button>

          <button
            className="btn secondary small"
            onClick={() => setShowSettings(true)}
          >
            <Settings size={15} />
            <span>Settings</span>
          </button>
        </div>
      </header>

      <div className="status-strip">
        <span>
          Provider: <strong>{config.provider}</strong> ({config.model})
        </span>
        <span>
          {isOnline ? 'Online' : 'Offline'} · Backend:{' '}
          {backendOk === null ? '...' : backendOk ? 'Healthy' : 'Unavailable'}
        </span>
        <span>
          {latencyStats.ttftMs != null
            ? `TTFT:${latencyStats.ttftMs}ms`
            : 'Alt+M (Mic)'}
          {latencyStats.ttsMs != null ? ` · TTS:${latencyStats.ttsMs}ms` : ''}
          {latencyStats.sttMs != null ? ` · STT:${latencyStats.sttMs}ms` : ''}
        </span>
      </div>

      {showHud && (
        <SathiHarnessDrawer
          memoriesCount={memories.length}
          remindersCount={reminders.filter((r) => !r.done).length}
          speaking={speaking}
          listening={listening}
          dreaming={dreaming}
          callMode={callMode}
          emotion={emotion}
          warmth={config.moodWarmth}
          onToggleCallMode={() => setCallMode((v) => !v)}
          onEmotionChange={setEmotion}
          onWarmthChange={(v) => handleSaveConfig({ ...config, moodWarmth: v })}
          onToggleMic={handleToggleMic}
          onSpeakSample={() =>
            speakText(
              `Hey! Main ${config.companionName || 'Sathi'} hoon. Bolo aaj kya kaam karna hai?`,
              config,
              () => setSpeaking(true),
              () => setSpeaking(false)
            )
          }
          onBargeIn={() => {
            stopSpeaking();
            setSpeaking(false);
            handleToggleMic();
          }}
          onDreamConsolidate={() => {
            setDreaming(true);
            setTaskProgress({
              label: 'Dream cycle: consolidating memories...',
              pct: 65,
              logs: ['Scanning episodic memories & updating SQLite store...'],
            });
            setTimeout(() => {
              setDreaming(false);
              setTaskProgress(null);
            }, 2000);
          }}
        />
      )}

      {taskProgress && (
        <div className="progress-mini-win" role="status" aria-live="polite">
          <div className="progress-mini-head">
            <span className={`progress-dot ${taskProgress.done ? 'done' : ''}`} />
            <span>{taskProgress.label}</span>
            <span className="progress-pct">{taskProgress.pct}%</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTaskProgress(null)}
              aria-label="Close progress window"
            >
              ×
            </button>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${taskProgress.pct}%` }} />
          </div>
          {taskProgress.logs.length > 0 && (
            <pre className="progress-log">{taskProgress.logs.join('\n')}</pre>
          )}
        </div>
      )}

      <main className="chat-area">
        {messages.length === 0 ? (
          <div className="empty-state">
            <img
              src={config.avatarDataUrl}
              alt={config.companionName}
              className="hero-avatar"
            />
            <h2>Namaste! Main {config.companionName || 'Sathi'} hoon.</h2>
            <p>
              Aapki customizable voice-first AI companion &amp; Sathi AI assistant.
              Settings me jaakar apna photo avatar, female voice, persona, aur AI
              provider customize karein.
            </p>
            <div className="starter-list">
              {STARTERS.map((prompt) => (
                <button
                  key={prompt}
                  className="starter-chip"
                  onClick={() => handleSend(prompt)}
                >
                  <Sparkles size={14} />
                  <span>{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages">
            {messages.map((m) => (
              <div key={m.id} className={`msg ${m.role}`}>
                <div className="msg-bubble">
                  <div>
                    {m.content || (streaming && m.role === 'assistant' ? '...' : '')}
                  </div>
                  {m.toolUsed && <div className="tool-badge">{m.toolUsed}</div>}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {pendingTools.length > 0 && (
        <div className="approval-banner" style={{ margin: '0 14px 8px' }}>
          <span>
            <ShieldAlert size={14} /> Approve action:{' '}
            <strong>{pendingTools[0].summary}</strong>?
          </span>
          <div className="approval-actions">
            <button
              type="button"
              className="btn primary small"
              onClick={async () => {
                const item = pendingTools[0];
                setPendingTools((p) => p.slice(1));
                const oneShot = new Set(sessionAllowRef.current);
                oneShot.add(item.tool);
                await processAssistantTools(`[TOOL:${item.tool} ${item.attrs}]`, config, undefined, oneShot);
              }}
            >
              Allow Once
            </button>
            {pendingTools[0].tool !== 'run_shell' && (
              <button
                type="button"
                className="btn secondary small"
                onClick={async () => {
                  const item = pendingTools[0];
                  sessionAllowRef.current.add(item.tool);
                  setPendingTools((p) => p.slice(1));
                  await processAssistantTools(`[TOOL:${item.tool} ${item.attrs}]`, config, undefined, sessionAllowRef.current);
                }}
              >
                Allow for Session
              </button>
            )}
            <button
              type="button"
              className="btn ghost small"
              onClick={() => setPendingTools((p) => p.slice(1))}
            >
              Deny
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="error-toast">
          <span>{error}</span>
          {lastPrompt && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => handleSend(lastPrompt)}
              style={{ marginLeft: 8 }}
            >
              <RefreshCw size={12} /> Retry
            </button>
          )}
        </div>
      )}

      <footer className="composer-wrap">
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
        >
          {isSpeechRecognitionSupported() && (
            <button
              type="button"
              className={`btn ${listening ? 'danger' : 'secondary'}`}
              onClick={handleToggleMic}
              title={listening ? 'Stop listening' : 'Speak (Barge-in supported)'}
              aria-label="Toggle microphone"
            >
              {listening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          )}

          <textarea
            rows={1}
            placeholder={
              listening
                ? 'Bolna shuru karein...'
                : 'Bolo ya likho (Hinglish / English)...'
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />

          {streaming ? (
            <button
              type="button"
              className="btn danger"
              onClick={() => abortRef.current?.abort()}
              aria-label="Stop generating"
            >
              <Square size={16} />
            </button>
          ) : (
            <button
              type="submit"
              className="btn primary"
              disabled={!input.trim()}
              aria-label="Send message"
            >
              <Send size={16} />
            </button>
          )}
        </form>
      </footer>
      </>
      )}

      {showSettings && (
        <SettingsModal
          config={config}
          onSave={handleSaveConfig}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showMemory && (
        <MemoryPanel
          memories={memories}
          reminders={reminders}
          memoryPaused={config.memoryPaused}
          onToggleMemoryPaused={() =>
            handleSaveConfig({ ...config, memoryPaused: !config.memoryPaused })
          }
          onWipeMemories={() => {
            apiFetch('/api/memories', { method: 'DELETE' }).catch(() => {});
            setMemories([]);
          }}
          onAddMemory={(fact) =>
            setMemories((prev) => [
              ...prev,
              { id: crypto.randomUUID(), fact, createdAt: Date.now() },
            ])
          }
          onEditMemory={(id, fact) =>
            setMemories((prev) =>
              prev.map((m) => (m.id === id ? { ...m, fact } : m))
            )
          }
          onDeleteMemory={(id) =>
            setMemories((prev) => prev.filter((m) => m.id !== id))
          }
          onAddReminder={(t) =>
            setReminders((prev) => [
              ...prev,
              { id: crypto.randomUUID(), text: t, done: false, createdAt: Date.now() },
            ])
          }
          onToggleReminder={(id) =>
            setReminders((prev) =>
              prev.map((r) => (r.id === id ? { ...r, done: !r.done } : r))
            )
          }
          onDeleteReminder={(id) =>
            setReminders((prev) => prev.filter((r) => r.id !== id))
          }
          onClose={() => setShowMemory(false)}
        />
      )}

      {showActivity && (
        <ActivityPanel
          onClose={() => setShowActivity(false)}
          onUndoSuccess={(msg) => setError(msg)}
        />
      )}

      {showWorkflows && (
        <WorkflowsPanel
          onClose={() => setShowWorkflows(false)}
          onResult={(msg) => setError(msg)}
        />
      )}
    </div>
  );
}
export default App;
