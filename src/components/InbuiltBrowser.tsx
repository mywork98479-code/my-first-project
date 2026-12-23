import { createElement, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, RotateCw, Sparkles } from 'lucide-react';

interface InbuiltBrowserProps {
  onAskAboutUrl?: (url: string) => void;
}

export function InbuiltBrowser({ onAskAboutUrl }: InbuiltBrowserProps) {
  const [urlInput, setUrlInput] = useState('https://duckduckgo.com');
  const [activeUrl, setActiveUrl] = useState('https://duckduckgo.com');
  const frameRef = useRef<HTMLIFrameElement | null>(null);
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
        <button
          type="button"
          className="holo-icon-btn"
          onClick={() => window.history.back()}
          title="Back"
        >
          <ArrowLeft size={14} />
        </button>
        <button
          type="button"
          className="holo-icon-btn"
          onClick={() => window.history.forward()}
          title="Forward"
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          className="holo-icon-btn"
          onClick={() => setActiveUrl((u) => `${u}`)}
          title="Reload"
        >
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
        <button type="submit" className="btn primary small">
          Go
        </button>
        {onAskAboutUrl && (
          <button
            type="button"
            className="btn secondary small"
            onClick={() => onAskAboutUrl(`Is webpage ke baare mein batao: ${activeUrl}`)}
          >
            <Sparkles size={13} /> Ask Sathi
          </button>
        )}
      </form>

      <div className="holo-browser-view">
        {isElectron ? (
          createElement('webview', {
            src: activeUrl,
            style: { width: '100%', height: '100%', border: 'none', background: '#fff' },
          })
        ) : (
          <iframe
            ref={frameRef}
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
