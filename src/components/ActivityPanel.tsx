import { useEffect, useState } from 'react';
import { X, RotateCcw, History } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ActivityEntry {
  id: string;
  timestamp: number;
  tool: string;
  summary: string;
  status: string;
  result: string;
  rollback_type: string;
  rollback_target: string;
  undone: boolean;
}

interface ActivityPanelProps {
  onClose: () => void;
  onUndoSuccess: (msg: string) => void;
}

export function ActivityPanel({ onClose, onUndoSuccess }: ActivityPanelProps) {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/activity');
      if (res.ok) setItems(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleUndo = async (id: string) => {
    const res = await apiFetch(`/api/activity/${id}/undo`, { method: 'POST' });
    const data = await res.json();
    if (data.ok) {
      onUndoSuccess(`Rolled back (${data.rollback_type})`);
      load();
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div>
            <h2>
              <History size={16} /> Activity Log &amp; Undo
            </h2>
            <p className="muted">
              Har tool execution ka audit log — reversible actions ko yahin se undo karein
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close activity log">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {loading ? (
            <p className="muted">Loading activity...</p>
          ) : items.length === 0 ? (
            <p className="muted">No tool activity recorded yet.</p>
          ) : (
            <div className="item-list">
              {items.map((it) => (
                <div key={it.id} className="list-item">
                  <div className="item-text">
                    <div>
                      <strong>{it.tool}</strong> · {it.summary}{' '}
                      <span className="muted">
                        ({new Date(it.timestamp).toLocaleTimeString()})
                      </span>
                    </div>
                    <div className="muted">{it.result}</div>
                  </div>
                  {it.rollback_type && !it.undone ? (
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => handleUndo(it.id)}
                    >
                      <RotateCcw size={13} /> Undo
                    </button>
                  ) : it.undone ? (
                    <span className="muted">Undone</span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
