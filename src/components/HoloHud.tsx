import { useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  Compass,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  MessageSquare,
  Mic,
  MicOff,
  PenTool,
  Search,
  Send,
  Settings,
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

function InfinityLogo({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="holo-infinity"
    >
      <path
        d="M19 6C11.82 6 6 11.37 6 18C6 24.63 11.82 30 19 30C25.5 30 29.4 24.9 32 18C34.6 11.1 38.5 6 45 6C52.18 6 58 11.37 58 18C58 24.63 52.18 30 45 30C38.5 30 34.6 24.9 32 18C29.4 11.1 25.5 6 19 6Z"
        stroke="url(#holoGrad)"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <defs>
        <linearGradient id="holoGrad" x1="6" y1="6" x2="58" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38bdf8" />
          <stop offset="0.5" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
    </svg>
  );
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
  const [chatMinimized, setChatMinimized] = useState(false);
  const [activeGesture, setActiveGesture] = useState<string | null>(null);
  const [highlightedAction, setHighlightedAction] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'assistant' | 'browser' | 'terminal'>('assistant');

  const triggerAction = (action: string, gesture: string, fn: () => void) => {
    setActiveGesture(gesture);
    setHighlightedAction(action);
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

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

  const statusText =
    assistantState === 'thinking'
      ? 'Thinking...'
      : assistantState === 'listening'
        ? 'Listening...'
        : assistantState === 'speaking'
          ? 'Speaking...'
          : assistantState === 'acting'
            ? 'Executing...'
            : assistantState === 'error'
              ? 'Offline / Error'
              : 'Ready';

  const readiness = backendOk === false ? 65 : 100;
  const dashOffset = 188.4 - (188.4 * readiness) / 100;

  return (
    <div className="holo-root">
      <div className="holo-grid-bg" />

      {/* Top HUD Header */}
      <header className="holo-topbar">
        <div className="holo-brand">
          <div className="holo-brand-badge">
            <InfinityLogo size={32} />
          </div>
          <div>
            <div className="holo-title">{config.companionName || 'Sathi'} AI</div>
            <div className="holo-subtitle">Your Smart Companion</div>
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
            <Globe size={14} /> Browser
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
          {!onToggleOfflineMode && (
            <div className="holo-status-pill">
              <span className={`holo-dot ${isOnline ? 'online' : 'offline'}`} />
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </div>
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

      {/* Main Standalone Workspace / HUD Stage */}
      {workspaceTab === 'browser' ? (
        <InbuiltBrowser
          onAskAboutUrl={(q) => {
            setWorkspaceTab('assistant');
            onSend(q);
          }}
        />
      ) : workspaceTab === 'terminal' ? (
        <InbuiltTerminal />
      ) : (
      <div className="holo-main">
        {/* Left Column */}
        <aside className="holo-col holo-left">
          <div className="holo-card holo-identity">
            <div className="holo-ring-emblem">
              <InfinityLogo size={30} />
            </div>
            <div>
              <div className="holo-card-title">I&apos;m {config.companionName || 'Sathi'} AI</div>
              <div className="holo-card-sub">Always here to help you!</div>
            </div>
          </div>

          <div className="holo-card holo-menu-list">
            <button
              type="button"
              className="holo-menu-item"
              onClick={() => onSend('Aaj tum meri kis tarah help kar sakti ho?')}
            >
              <span className="holo-menu-icon"><MessageSquare size={16} /></span>
              <span>
                <strong>Ask Anything</strong>
                <small>Get instant answers</small>
              </span>
            </button>
            <button
              type="button"
              className="holo-menu-item"
              onClick={onOpenMemory}
            >
              <span className="holo-menu-icon"><Calendar size={16} /></span>
              <span>
                <strong>Plan &amp; Organize</strong>
                <small>Tasks, reminders, goals</small>
              </span>
            </button>
            <button
              type="button"
              className="holo-menu-item"
              onClick={() => onSend('Ek creative doc ya idea outline banao.')}
            >
              <span className="holo-menu-icon"><PenTool size={16} /></span>
              <span>
                <strong>Create</strong>
                <small>Docs, ideas, content</small>
              </span>
            </button>
            <button
              type="button"
              className="holo-menu-item"
              onClick={onOpenWorkflows}
            >
              <span className="holo-menu-icon"><Compass size={16} /></span>
              <span>
                <strong>Explore</strong>
                <small>Excel, workflows, search</small>
              </span>
            </button>
          </div>
        </aside>

        {/* Center Avatar Stage (No Blue Circles) */}
        <section className="holo-center">
          <div className={`holo-portal ${speaking ? 'speaking' : ''} ${listening ? 'listening' : ''} ${streaming ? 'thinking' : ''}`}>
            <VrmHoloStage
              vrmUrl={config.livePortraitUrl?.endsWith('.vrm') ? config.livePortraitUrl : undefined}
              state={assistantState}
              emotion={emotion}
              gesture={activeGesture}
              customAvatarUrl={config.avatarDataUrl}
              isDefaultAvatar={isDefaultAvatar}
            />
            <div className="holo-emotion-tag">{assistantState} · {emotion}</div>
          </div>

          {messages.length > 0 && (
            <div className={`holo-chat-overlay ${chatMinimized ? 'minimized' : ''}`}>
              <div className="holo-chat-head">
                <span>Live Conversation ({messages.length})</span>
                <button
                  type="button"
                  className="holo-mini-btn"
                  onClick={() => setChatMinimized((v) => !v)}
                >
                  {chatMinimized ? 'Expand' : 'Hide'}
                </button>
              </div>
              {!chatMinimized && (
                <div className="holo-chat-feed">
                  {messages.slice(-6).map((m) => (
                    <div key={m.id} className={`holo-msg ${m.role}`}>
                      <span className="holo-msg-role">
                        {m.role === 'user' ? 'You' : config.companionName || 'Sathi'}
                      </span>
                      <span className="holo-msg-text">
                        {m.content || (streaming && m.role === 'assistant' ? 'Thinking...' : '')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right Column */}
        <aside className="holo-col holo-right">
          <div className="holo-card holo-companion-card">
            <div className="holo-companion-info">
              <div className="holo-card-title">Your AI Companion</div>
              <ul className="holo-check-list">
                <li><span>✓</span> Smart</li>
                <li><span>✓</span> Personalized</li>
                <li><span>✓</span> Always On</li>
              </ul>
            </div>
            <div className="holo-gauge">
              <svg width="76" height="76" viewBox="0 0 76 76">
                <circle cx="38" cy="38" r="30" className="holo-gauge-track" />
                <circle
                  cx="38"
                  cy="38"
                  r="30"
                  className="holo-gauge-fill"
                  strokeDasharray="188.4"
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="holo-gauge-label">
                <strong>{readiness}%</strong>
                <span>Ready</span>
              </div>
            </div>
          </div>

          <div className="holo-card holo-quick-card">
            <div className="holo-quick-head">
              <Zap size={14} />
              <span>Quick Actions</span>
            </div>
            <div className="holo-quick-grid">
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'summarize' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('summarize', 'point_ui', () =>
                    onSend('Meri current screen ya topic ko short mein summarize karo.')
                  )
                }
              >
                <FileText size={16} />
                <span>Summarize This Page</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'reminder' ? 'holo-highlight' : ''}`}
                onClick={() => triggerAction('reminder', 'point_ui', onOpenMemory)}
              >
                <Bell size={16} />
                <span>Set a Reminder</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'plan' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('plan', 'point_ui', () =>
                    onSend('Aaj ka mera day plan aur top 3 priorities banao.')
                  )
                }
              >
                <Calendar size={16} />
                <span>Plan My Day</span>
              </button>
              <button
                type="button"
                className={`holo-quick-btn ${highlightedAction === 'search' ? 'holo-highlight' : ''}`}
                onClick={() =>
                  triggerAction('search', 'point_ui', () =>
                    onSend('Web par latest AI news search karke batao.')
                  )
                }
              >
                <Search size={16} />
                <span>Start a Search</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
      )}

      {/* Bottom Command Bar */}
      <footer className="holo-bottom-bar">
        <div className="holo-side-pill left">
          <div className={`holo-eq ${streaming || speaking || listening ? 'active' : ''}`}>
            <span /><span /><span /><span /><span />
          </div>
          <span>{statusText}</span>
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
            placeholder={`Ask ${config.companionName || 'Sathi'} anything...`}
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
          <InfinityLogo size={20} />
          <span>Powered by Sathi AI</span>
        </div>
      </footer>
    </div>
  );
}
