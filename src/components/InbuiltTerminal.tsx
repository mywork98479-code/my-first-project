import { useState } from 'react';
import { Play, ShieldCheck, Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface TermEntry {
  id: string;
  cmd: string;
  out: string;
  ok: boolean;
}

export function InbuiltTerminal() {
  const [cmd, setCmd] = useState('');
  const [cwd, setCwd] = useState('');
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<TermEntry[]>([
    {
      id: 'init',
      cmd: 'Sathi AI Standalone Terminal',
      out: 'Commands run inside sandboxed workspace/ with server-side approval token.',
      ok: true,
    },
  ]);

  const runCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = cmd.trim();
    if (!trimmed || running) return;
    setRunning(true);
    try {
      const apprRes = await apiFetch('/api/approvals/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'shell',
          args: { command: trimmed },
          scope: 'once',
        }),
      });
      const appr = await apprRes.json();
      const execRes = await apiFetch('/api/automation/shell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: trimmed,
          cwd,
          approval_token: appr.approval_token || '',
        }),
      });
      const data = await execRes.json();
      const outText = [data.stdout, data.stderr, data.error].filter(Boolean).join('\n') || '(no output)';
      setLogs((prev) => [
        ...prev,
        { id: crypto.randomUUID(), cmd: trimmed, out: outText, ok: Boolean(data.ok) },
      ]);
      setCmd('');
    } catch (err) {
      setLogs((prev) => [
        ...prev,
        { id: crypto.randomUUID(), cmd: trimmed, out: String(err), ok: false },
      ]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="holo-workspace-pane">
      <div className="holo-term-head">
        <span className="holo-term-title">
          <TerminalIcon size={15} /> Standalone Workspace Terminal
        </span>
        <span className="holo-term-badge">
          <ShieldCheck size={13} /> Approval-Guarded
        </span>
        <input
          type="text"
          className="holo-cwd-input"
          value={cwd}
          onChange={(e) => setCwd(e.target.value)}
          placeholder="Subfolder (optional, default: workspace/)"
        />
        <button type="button" className="btn ghost small" onClick={() => setLogs([])}>
          <Trash2 size={13} /> Clear
        </button>
      </div>

      <div className="holo-term-output">
        {logs.map((entry) => (
          <div key={entry.id} className={`holo-term-entry ${entry.ok ? 'ok' : 'err'}`}>
            <div className="holo-term-cmd">$ {entry.cmd}</div>
            <pre>{entry.out}</pre>
          </div>
        ))}
      </div>

      <form className="holo-term-form" onSubmit={runCommand}>
        <span className="holo-term-prompt">&gt;</span>
        <input
          type="text"
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder="Type PowerShell / CMD command (e.g. dir, cargo --version, python --version)..."
        />
        <button type="submit" className="btn primary small" disabled={running || !cmd.trim()}>
          <Play size={13} /> {running ? 'Running...' : 'Approve & Run'}
        </button>
      </form>
    </div>
  );
}
