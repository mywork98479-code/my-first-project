import { ChangeEvent, useEffect, useState } from 'react';
import { X, FileSpreadsheet, Play, Trash2, Video, Square, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface WorkflowItem {
  id: string;
  name: string;
  steps: Array<{ action: string; x?: number; y?: number; text?: string }>;
  created_at: number;
}

interface WorkflowsPanelProps {
  onClose: () => void;
  onResult: (msg: string) => void;
}

export function WorkflowsPanel({ onClose, onResult }: WorkflowsPanelProps) {
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [recording, setRecording] = useState(false);
  const [wfName, setWfName] = useState('daily-routine');

  const [excelPath, setExcelPath] = useState('');
  const [sheets, setSheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [excelSummary, setExcelSummary] = useState('');

  const loadWorkflows = async () => {
    const res = await apiFetch('/api/workflows');
    if (res.ok) setWorkflows(await res.json());
  };

  useEffect(() => {
    void loadWorkflows();
  }, []);

  const handleExcelUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch('/api/excel/upload', { method: 'POST', body: form });
    const data = await res.json();
    if (res.ok && data.rel_path) {
      setExcelPath(data.rel_path);
      void summarizeFile(data.rel_path, '');
    } else {
      setExcelSummary(data.detail || 'Upload failed');
    }
  };

  const summarizeFile = async (path: string, sheet: string) => {
    const res = await apiFetch('/api/excel/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, sheet_name: sheet }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setSheets(data.sheets || []);
      if (!sheet && data.sheets?.length) setSelectedSheet(data.sheets[0]);
      setExcelSummary(data.natural_summary || '');
    } else {
      setExcelSummary(data.detail || 'Summarize failed');
    }
  };

  const handleStartRec = async () => {
    const res = await apiFetch('/api/workflows/live/start', { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      setRecording(true);
    } else {
      onResult(data.error || 'Live recorder unavailable');
    }
  };

  const handleStopRec = async () => {
    const res = await apiFetch('/api/workflows/live/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: wfName }),
    });
    setRecording(false);
    if (res.ok) void loadWorkflows();
  };

  const handleReplay = async (id: string) => {
    const tokRes = await apiFetch('/api/approvals/issue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'replay_workflow', args: { id }, scope: 'once' }),
    });
    const { approval_token } = await tokRes.json();
    const res = await apiFetch(`/api/workflows/${id}/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approval_token, dry_run: true }),
    });
    const data = await res.json();
    onResult(data.ok ? `Dry-run replayed '${data.workflow}' (${data.steps_executed} steps)` : 'Replay failed');
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div>
            <h2>Excel Assistant &amp; Teach/Replay Workflows</h2>
            <p className="muted">Upload .xlsx/.csv sheets to summarize or record &amp; replay PC workflows</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close panel">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body memory-grid">
          <section className="memory-section">
            <h3><FileSpreadsheet size={16} /> Excel Summarizer</h3>
            <label className="btn secondary small upload-label" style={{ marginBottom: 8 }}>
              <Upload size={14} /> Upload Excel / CSV
              <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={handleExcelUpload} />
            </label>
            {sheets.length > 1 && (
              <div className="field" style={{ marginBottom: 8 }}>
                <label>Sheet</label>
                <select
                  value={selectedSheet}
                  onChange={(e) => {
                    setSelectedSheet(e.target.value);
                    void summarizeFile(excelPath, e.target.value);
                  }}
                >
                  {sheets.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            )}
            {excelSummary && <pre className="progress-log">{excelSummary}</pre>}
          </section>

          <section className="memory-section">
            <h3><Video size={16} /> Teach &amp; Replay</h3>
            <div className="inline-add">
              <input
                type="text"
                value={wfName}
                onChange={(e) => setWfName(e.target.value)}
                placeholder="Workflow name..."
              />
              {recording ? (
                <button type="button" className="btn danger small" onClick={handleStopRec}>
                  <Square size={13} /> Stop
                </button>
              ) : (
                <button type="button" className="btn primary small" onClick={handleStartRec}>
                  Record
                </button>
              )}
            </div>
            <div className="item-list">
              {workflows.length === 0 ? (
                <p className="muted">No saved workflows yet.</p>
              ) : (
                workflows.map((w) => (
                  <div key={w.id} className="list-item">
                    <span className="item-text">
                      {w.name} ({w.steps.length} steps)
                    </span>
                    <button className="btn secondary small" onClick={() => handleReplay(w.id)}>
                      <Play size={12} /> Dry-Run
                    </button>
                    <button
                      className="icon-btn"
                      onClick={async () => {
                        await apiFetch(`/api/workflows/${w.id}`, { method: 'DELETE' });
                        void loadWorkflows();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="modal-footer">
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
