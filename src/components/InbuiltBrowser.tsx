import { createElement, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Globe, RotateCw, Sparkles, Volume2 } from 'lucide-react';
import { parseHinglishBrowserCommand } from '../lib/browserAutomation';

interface InbuiltBrowserProps {
  onAskAboutUrl?: (prompt: string) => void;
  onSpeakText?: (text: string) => void;
  onTaskStatus?: (status: string) => void;
}

interface WebviewElement extends HTMLElement {
  src: string;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  executeJavaScript?: (code: string) => Promise<string>;
}

export function InbuiltBrowser({ onAskAboutUrl, onSpeakText, onTaskStatus }: InbuiltBrowserProps) {
  const [urlInput, setUrlInput] = useState('https://duckduckgo.com');
  const [activeUrl, setActiveUrl] = useState('https://duckduckgo.com');
  const [nlCmd, setNlCmd] = useState('');
  const [autoLog, setAutoLog] = useState<string>('Ready for Hinglish browser commands.');
  const webviewRef = useRef<WebviewElement | null>(null);
  const isElectron = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('electron');

  const navigate = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.includes('.') && !trimmed.includes(' ')
        ? `https://${trimmed}`
        : `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
    setUrlInput(normalized);
    setActiveUrl(normalized);
    onTaskStatus?.(`Browser: ${normalized}`);
  };

  const runHinglishAutomation = async (rawCmd?: string) => {
    const text = (rawCmd ?? nlCmd).trim();
    if (!text) return;
    const plan = parseHinglishBrowserCommand(text);
    setAutoLog(plan.summary);
    onTaskStatus?.(plan.summary);

    if (plan.kind === 'navigate' && plan.url) {
      navigate(plan.url);
      return;
    }

    const wv = webviewRef.current;
    if (isElectron && wv?.executeJavaScript) {
      try {
        const res = await wv.executeJavaScript(plan.script);
        const out = typeof res === 'string' ? res : JSON.stringify(res);
        setAutoLog(`${plan.summary} → ${out.slice(0, 220)}`);
        if (plan.kind === 'read_aloud' && onSpeakText) {
          try {
            const parsed = JSON.parse(out);
            onSpeakText(`${parsed.title || ''}. ${parsed.excerpt || out}`);
          } catch {
            onSpeakText(out);
          }
        } else if (plan.kind === 'extract' && onAskAboutUrl) {
          onAskAboutUrl(`Extracted from ${activeUrl}: ${out.slice(0, 1200)}`);
        }
      } catch (err) {
        setAutoLog(`Automation error: ${String(err)}`);
      }
    } else {
      setAutoLog(`${plan.summary} (Desktop Electron required for cross-origin DOM execution)`);
    }
  };

  return (
    <div className="holo-workspace-pane">
      <form
        className="holo-browser-bar"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(urlInput);
        }}
      >
        <button type="button" className="holo-icon-btn" onClick={() => webviewRef.current?.goBack?.()} title="Back">
          <ArrowLeft size={14} />
        </button>
        <button type="button" className="holo-icon-btn" onClick={() => webviewRef.current?.goForward?.()} title="Forward">
          <ArrowRight size={14} />
        </button>
        <button type="button" className="holo-icon-btn" onClick={() => webviewRef.current?.reload?.()} title="Reload">
          <RotateCw size={14} />
        </button>
        <div className="holo-url-wrap">
          <Globe size={14} />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Enter URL or search query..."
          />
        </div>
        <button type="submit" className="btn primary small">Go</button>
        {onAskAboutUrl && (
          <button
            type="button"
            className="btn secondary small"
            onClick={() => runHinglishAutomation('is page ko extract aur summarize karo')}
          >
            <Sparkles size={13} /> Extract
          </button>
        )}
        {onSpeakText && (
          <button
            type="button"
            className="btn secondary small"
            onClick={() => runHinglishAutomation('is page ko padho')}
            title="Read page aloud"
          >
            <Volume2 size={13} /> Read
          </button>
        )}
      </form>

      <form
        className="holo-browser-bar"
        onSubmit={(e) => {
          e.preventDefault();
          void runHinglishAutomation();
        }}
      >
        <Bot size={15} style={{ color: '#22d3ee', flexShrink: 0 }} />
        <input
          type="text"
          className="holo-cwd-input"
          value={nlCmd}
          onChange={(e) => setNlCmd(e.target.value)}
          placeholder="Hinglish Browser AI: e.g. 'youtube kholo', 'form bharo', 'type reply but don't send', 'cart me add karo'..."
        />
        <button type="button" className="btn ghost small" onClick={() => void runHinglishAutomation('form bharo')}>
          Fill Form
        </button>
        <button type="button" className="btn ghost small" onClick={() => void runHinglishAutomation("reply type karo but don't send")}>
          Type (No Send)
        </button>
        <button type="submit" className="btn primary small">Run AI</button>
      </form>

      <div className="holo-mini-status-bar">{autoLog}</div>

      <div className="holo-browser-view">
        {isElectron ? (
          createElement('webview', {
            ref: (el: WebviewElement | null) => {
              webviewRef.current = el;
            },
            src: activeUrl,
            style: { width: '100%', height: '100%', border: 'none', background: '#fff' },
          })
        ) : (
          <iframe
            src={activeUrl}
            title="Sathi Inbuilt Browser"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
          />
        )}
      </div>
    </div>
  );
}
