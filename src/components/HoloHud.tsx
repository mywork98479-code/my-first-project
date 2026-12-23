import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Calendar,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  MessageSquare,
  Mic,
  MicOff,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Terminal,
  WifiOff,
  Zap,
} from 'lucide-react';
import { ChatMessage, EmotionState, ProviderConfig } from '../types';
import { DEFAULT_AVATAR_SVG, DEFAULT_MALE_AVATAR_SVG } from '../lib/storage';
import { AssistantState } from './HoloAvatarRig';
import { VrmHoloStage } from './VrmHoloStage';
import { InbuiltBrowser } from './InbuiltBrowser';
import { InbuiltTerminal } from './InbuiltTerminal';

interface HoloHudProps {
  config: ProviderConfig;
  messages: ChatMessage[];
  input: string;
  onInputChange: (val: string) => void;
  onSend: (text?: string) => void;
  onStopStream: () => void;
  onToggleMic: () => void;
  streaming: boolean;
  speaking: boolean;
  listening: boolean;
  isOnline: boolean;
  backendOk: boolean | null;
  emotion: EmotionState;
  onOpenSettings: () => void;
  onOpenMemory: () => void;
  onOpenActivity: () => void;
  onOpenWorkflows: () => void;
  micSupported: boolean;
  siriMode?: boolean;
  onToggleSiriMode?: () => void;
  offlineMode?: boolean;
  onToggleOfflineMode?: () => void;
}

export function HoloHud({
  config,
  messages,
  input,
  onInputChange,
  onSend,
  onStopStream,
  onToggleMic,
  streaming,
  speaking,
  listening,
  isOnline,
  backendOk,
  emotion,
  onOpenSettings,
  onOpenMemory,
  onOpenActivity,
  onOpenWorkflows,
  micSupported,
  siriMode = false,
  onToggleSiriMode,
  offlineMode = false,
  onToggleOfflineMode,
}: HoloHudProps) {
  const [now, setNow] = useState(() => new Date());
  const [activeGesture, setActiveGesture] = useState<string | null>(null);
  const [highlightedAction, setHighlightedAction] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'assistant' | 'browser' | 'terminal'>('assistant');
  const [miniTaskStatus, setMiniTaskStatus] = useState('All systems nominal · Ready for commands');

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  const triggerAction = (action: string, gesture: string, label: string, fn: () => void) => {
    setActiveGesture(gesture);
    setHighlightedAction(action);
    setMiniTaskStatus(`Executing: ${label}`);
    fn();
    setTimeout(() => {
      setActiveGesture(null);
      setHighlightedAction(null);
    }, 1800);
  };

  const assistantState: AssistantState =
    backendOk === false
      ? 'error'
      : activeGesture
        ? 'acting'
        : listening
          ? 'listening'
          : streaming
            ? 'thinking'
            : speaking
              ? 'speaking'
              : 'idle';

  const isDefaultAvatar =
    !config.avatarDataUrl ||
    config.avatarDataUrl === DEFAULT_AVATAR_SVG ||
    config.avatarDataUrl === DEFAULT_MALE_AVATAR_SVG;

  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const readiness = backendOk === false ? 70 : 100;

  return (
    <div className="holo-root">
      <div className="holo-grid-bg" />

      {/* Top Command Header */}
      <header className="holo-topbar stark-header">
        <div className="holo-brand">
          <div className="stark-arc-reactor" title="Sathi Arc Core">
            <svg width="36" height="36" viewBox="0 0 40 40">
              <circle cx="20" cy="20" r="17" fill="none" stroke="#00e5ff" strokeWidth="1.5" strokeDasharray="6 3" />
              <circle cx="20" cy="20" r="11" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="4 2" />
              <circle cx="20" cy="20" r="5" fill="#67e8f9" />
            </svg>
          </div>
          <div>
            <div className="holo-title">{config.companionName || 'Sathi'} AI <span className="stark-mark-tag">MK-VII HUD</span></div>
            <div className="holo-subtitle">STARK-CLASS COMMAND CENTER · {config.provider.toUpperCase()} ({config.model})</div>
          </div>
        </div>

        <div className="holo-workspace-tabs">
          <button
            type="button"
            className={`holo-tab-pill ${workspaceTab === 'assistant' ? 'active' : ''}`}
            onClick={() => setWorkspaceTab('assistant')}
          >
            <MessageSquare size={14} /> Assistant
          </button>
          <button
            type="button"
            className={`holo-tab-pill ${workspaceTab === 'browser' ? 'active' : ''}`}
            onClick={() => setWorkspaceTab('browser')}
          >
            <Globe size={14} /> Inbuilt Browser
          </button>
          <button
            type="button"
            className={`holo-tab-pill ${workspaceTab === 'terminal' ? 'active' : ''}`}
            onClick={() => setWorkspaceTab('terminal')}
          >
            <Terminal size={14} /> Terminal
          </button>
        </div>

        <div className="holo-top-right">
          {onToggleOfflineMode && (
            <button
              type="button"
              className={`holo-status-pill clickable ${offlineMode ? 'offline-active' : ''}`}
              onClick={onToggleOfflineMode}
              title="Toggle Offline Local Mode (Ollama + Offline Browser Voice)"
            >
              <WifiOff size={13} />
              <span>{offlineMode ? 'Offline Local' : isOnline ? 'Online' : 'Offline'}</span>
            </button>
          )}
          <div className="holo-clock">
            <div className="holo-time">{timeStr}</div>
            <div className="holo-date">{dateStr}</div>
          </div>
          <button type="button" className="holo-icon-btn" onClick={onOpenWorkflows} title="Excel & Workflows">
            <FileSpreadsheet size={16} />
          </button>
          <button type="button" className="holo-icon-btn" onClick={onOpenActivity} title="Activity Log">
            <History size={16} />
          </button>
          <button type="button" className="holo-icon-btn" onClick={onOpenMemory} title="Memory & Reminders">
            <Bell size={16} />
          </button>
          <button type="button" className="holo-icon-btn" onClick={onOpenSettings} title="Settings">
            <Settings size={16} />
          </button>
        </div>
      </header>

      {/* Multi-Widget Jarvis-Style Command Grid */}
      <div className="holo-main">
        {/* Left Column: 3D Avatar Widget + Small Live Work Status Windows */}
        <aside className="holo-col holo-left">
          <div className="holo-card holo-avatar-widget">
            <VrmHoloStage
              vrmUrl={config.livePortraitUrl?.endsWith('.vrm') ? config.livePortraitUrl : undefined}
              state={assistantState}
              emotion={emotion}
              gesture={activeGesture}
              customAvatarUrl={config.avatarDataUrl}
              isDefaultAvatar={isDefaultAvatar}
            />
            <div className="holo-widget-meta">
              <span className="holo-emotion-pill">{assistantState.toUpperCase()} · {emotion}</span>
            </div>
          </div>

          <div className="holo-card holo-mini-windows">
            <div className="holo-quick-head">
              <Activity size={14} /> <span>Live Work Windows</span>
            </div>
            <div className="holo-mini-win-item">
              <strong>Active Worker</strong>
              <small>{miniTaskStatus}</small>
            </div>
            <div className="holo-mini-win-item">
              <strong>Voice &amp; Lip-Sync</strong>
              <small>{config.voice.ttsMode} · {siriMode ? 'Siri Continuous ON' : 'Push-to-Talk'}</small>
            </div>
            <div className="holo-mini-win-item">
              <strong>Safety &amp; Sandbox</strong>
              <small><ShieldCheck size={11} style={{ display: 'inline' }} /> Approval Guard · Path Sandbox</small>
            </div>
          </div>
        </aside>

        {/* Center Main Workspace: Chat / Browser / Terminal */}
        <section className="holo-center-workspace">
          {workspaceTab === 'browser' ? (
            <InbuiltBrowser
              onAskAboutUrl={(q) => {
                setWorkspaceTab('assistant');
                onSend(q);
              }}
              onTaskStatus={setMiniTaskStatus}
            />
          ) : workspaceTab === 'terminal' ? (
            <InbuiltTerminal />
          ) : (
            <div className="holo-chat-panel">
              {messages.length === 0 ? (
                <div className="holo-empty-welcome">
                  <h3>Namaste! Main {config.companionName || 'Sathi'} AI hoon.</h3>
                  <p>
                    Boliye ya likhiye — main PC apps, Hinglish browser automation, Excel summaries, aur coding tasks handle kar sakti hoon.
                  </p>
                  <div className="holo-starter-chips">
                    <button type="button" className="holo-quick-btn" onClick={() => onSend('Aaj ke top 3 productivity tips do Hinglish me.')}>
                      <Zap size={14} /> Productivity Tips
                    </button>
                    <button type="button" className="holo-quick-btn" onClick={() => setWorkspaceTab('browser')}>
                      <Globe size={14} /> Open Inbuilt Browser
                    </button>
                    <button type="button" className="holo-quick-btn" onClick={() => setWorkspaceTab('terminal')}>
                      <Terminal size={14} /> Open Workspace Terminal
                    </button>
                  </div>
                </div>
              ) : (
                <div className="holo-chat-scroll">
                  {messages.map((m) => (
                    <div key={m.id} className={`holo-bubble ${m.role}`}>
                      <div className="holo-bubble-role">
                        {m.role === 'user' ? 'You' : config.companionName || 'Sathi AI'}
                      </div>
                      <div className="holo-bubble-body">
                        {m.content || (streaming && m.role === 'assistant' ? 'Thinking...' : '')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right Column: Readiness + Stark Telemetry + Quick Actions */}
        <aside className="holo-col holo-right">
          <div className="holo-card holo-companion-card stark-panel">
            <div style={{ flex: 1 }}>
              <div className="holo-card-title">STARK TELEMETRY</div>
              <ul className="holo-check-list">
                <li><span>✓</span> Brain: {offlineMode ? 'Ollama Local' : config.provider}</li>
                <li><span>✓</span> Memory: Persistent SQLite</li>
                <li><span>✓</span> Readiness: {readiness}%</li>
              </ul>
              <div className="stark-bars">
                <div className="stark-bar-row"><span>NEURAL</span><div><i style={{ width: `${readiness}%` }} /></div></div>
                <div className="stark-bar-row"><span>CORE</span><div><i style={{ width: speaking ? '94%' : '68%' }} /></div></div>
                <div className="stark-bar-row"><span>SHIELD</span><div><i style={{ width: '100%' }} /></div></div>
              </div>
            </div>
            <div className="stark-radar" aria-hidden="true">
              <div className="stark-radar-sweep" />
              <span>{readiness}%</span>
            </div>
          </div>

          <div className="holo-card holo-quick-card">
            <div className="holo-quick-head">
              <Zap size={14} /> <span>Quick Actions</span>
            </div>
            <div className="holo-quick-grid">
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'summarize' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('summarize', 'point_ui', 'Summarize Page', () =>
                    onSend('Meri current screen ya topic ko short mein summarize karo.')
                  )
                }
              >
                <FileText size={16} /> <span>Summarize Page</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'reminder' ? 'holo-highlight' : ''}`}
                onClick={() => triggerAction('reminder', 'point_ui', 'Set Reminder', onOpenMemory)}
              >
                <Bell size={16} /> <span>Set Reminder</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'plan' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('plan', 'point_ui', 'Plan My Day', () =>
                    onSend('Aaj ka mera day plan aur top 3 priorities banao.')
                  )
                }
              >
                <Calendar size={16} /> <span>Plan My Day</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'search' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('search', 'point_ui', 'Browser Search', () => setWorkspaceTab('browser'))
                }
              >
                <Search size={16} /> <span>AI Browser</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Bottom Command Bar */}
      <footer className="holo-bottom-bar">
        <div className="holo-side-pill left">
          <div className={`holo-eq ${streaming || speaking || listening ? 'active' : ''}`}>
            <span /><span /><span /><span /><span />
          </div>
          <span>{assistantState.toUpperCase()}</span>
        </div>

        <form
          className="holo-command-pill"
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
        >
          {micSupported && (
            <button
              type="button"
              className={`holo-mic-btn ${listening ? 'listening' : ''}`}
              onClick={onToggleMic}
              aria-label="Toggle microphone"
              title={listening ? 'Stop listening' : 'Speak (Barge-in)'}
            >
              {listening ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
          )}
          {onToggleSiriMode && (
            <button
              type="button"
              className={`holo-siri-btn ${siriMode ? 'active' : ''}`}
              onClick={() => {
                onToggleSiriMode();
                if (!siriMode && !listening) onToggleMic();
              }}
              title="Siri-style continuous hands-free conversation"
            >
              <span className="holo-siri-orb" />
              <span>{siriMode ? 'Siri Live' : 'Siri Mode'}</span>
            </button>
          )}
          <input
            type="text"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder={`Ask ${config.companionName || 'Sathi'} anything (Hinglish / English)...`}
          />
          {streaming ? (
            <button type="button" className="holo-send-btn stop" onClick={onStopStream} aria-label="Stop">
              <Square size={15} />
            </button>
          ) : (
            <button type="submit" className="holo-send-btn" disabled={!input.trim()} aria-label="Send">
              <Send size={16} />
            </button>
          )}
        </form>

        <div className="holo-side-pill right">
          <span>Powered by Sathi AI</span>
        </div>
      </footer>
    </div>
  );
}
