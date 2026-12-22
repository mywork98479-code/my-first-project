import { useState } from 'react';
import { X, Plus, Trash2, CheckCircle2, Circle, Brain, Bell } from 'lucide-react';
import { MemoryItem, ReminderItem } from '../types';

interface MemoryPanelProps {
  memories: MemoryItem[];
  reminders: ReminderItem[];
  memoryPaused: boolean;
  onToggleMemoryPaused: () => void;
  onWipeMemories: () => void;
  onAddMemory: (fact: string) => void;
  onEditMemory: (id: string, fact: string) => void;
  onDeleteMemory: (id: string) => void;
  onAddReminder: (text: string) => void;
  onToggleReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onClose: () => void;
}

export function MemoryPanel({
  memories,
  reminders,
  memoryPaused,
  onToggleMemoryPaused,
  onWipeMemories,
  onAddMemory,
  onEditMemory,
  onDeleteMemory,
  onAddReminder,
  onToggleReminder,
  onDeleteReminder,
  onClose,
}: MemoryPanelProps) {
  const [newFact, setNewFact] = useState('');
  const [newReminder, setNewReminder] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card wide">
        <div className="modal-header">
          <div>
            <h2>Editable Memory & Sathi AI Reminders</h2>
            <p className="muted">
              Jo bhi {memories.length} memories aur {reminders.length} reminders hain, aap yahan edit ya delete kar sakte hain
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close memory panel">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body memory-grid">
          <section className="memory-section">
            <h3>
              <Brain size={16} /> Long-Term Memory
            </h3>
            <form
              className="inline-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFact.trim()) return;
                onAddMemory(newFact.trim());
                setNewFact('');
              }}
            >
              <input
                type="text"
                placeholder="Add a fact (e.g., Mera naam Rahul hai)..."
                value={newFact}
                onChange={(e) => setNewFact(e.target.value)}
              />
              <button type="submit" className="btn primary small">
                <Plus size={14} /> Add
              </button>
            </form>

            <div className="item-list">
              {memories.length === 0 ? (
                <p className="muted">No saved memories yet.</p>
              ) : (
                memories.map((m) => (
                  <div key={m.id} className="list-item">
                    {editingId === m.id ? (
                      <input
                        className="edit-input"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onBlur={() => {
                          if (editingText.trim()) onEditMemory(m.id, editingText.trim());
                          setEditingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && editingText.trim()) {
                            onEditMemory(m.id, editingText.trim());
                            setEditingId(null);
                          }
                        }}
                        autoFocus
                      />
                    ) : (
                      <span
                        className="item-text"
                        onClick={() => {
                          setEditingId(m.id);
                          setEditingText(m.fact);
                        }}
                        title="Click to edit"
                      >
                        {m.fact}
                      </span>
                    )}
                    <button
                      className="icon-btn"
                      onClick={() => onDeleteMemory(m.id)}
                      aria-label="Delete memory"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="memory-section">
            <h3>
              <Bell size={16} /> Sathi AI Reminders
            </h3>
            <form
              className="inline-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newReminder.trim()) return;
                onAddReminder(newReminder.trim());
                setNewReminder('');
              }}
            >
              <input
                type="text"
                placeholder="Add reminder (e.g., 8 PM gym)..."
                value={newReminder}
                onChange={(e) => setNewReminder(e.target.value)}
              />
              <button type="submit" className="btn primary small">
                <Plus size={14} /> Add
              </button>
            </form>

            <div className="item-list">
              {reminders.length === 0 ? (
                <p className="muted">No reminders yet.</p>
              ) : (
                reminders.map((r) => (
                  <div key={r.id} className="list-item">
                    <button
                      className="icon-btn"
                      onClick={() => onToggleReminder(r.id)}
                      aria-label="Toggle reminder"
                    >
                      {r.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                    </button>
                    <span className={`item-text ${r.done ? 'done' : ''}`}>
                      {r.text}
                    </span>
                    <button
                      className="icon-btn"
                      onClick={() => onDeleteReminder(r.id)}
                      aria-label="Delete reminder"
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
          <button
            type="button"
            className={`btn small ${memoryPaused ? 'primary' : 'secondary'}`}
            onClick={onToggleMemoryPaused}
          >
            {memoryPaused ? 'Resume Memory' : 'Pause Memory'}
          </button>
          <button
            type="button"
            className="btn small danger"
            onClick={onWipeMemories}
            disabled={memories.length === 0}
          >
            Wipe All Memories
          </button>
          <div className="spacer" />
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
