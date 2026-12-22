import { Moon, Mic, Volume2, Square, PhoneCall } from 'lucide-react';
import { EmotionState } from '../types';

interface SathiHarnessDrawerProps {
  memoriesCount: number;
  remindersCount: number;
  speaking: boolean;
  listening: boolean;
  dreaming: boolean;
  callMode: boolean;
  emotion: EmotionState;
  warmth: number;
  onToggleCallMode: () => void;
  onEmotionChange: (e: EmotionState) => void;
  onWarmthChange: (v: number) => void;
  onToggleMic: () => void;
  onSpeakSample: () => void;
  onBargeIn: () => void;
  onDreamConsolidate: () => void;
}

export function SathiHarnessDrawer({
  memoriesCount,
  remindersCount,
  speaking,
  listening,
  dreaming,
  callMode,
  emotion,
  warmth,
  onToggleCallMode,
  onEmotionChange,
  onWarmthChange,
  onToggleMic,
  onSpeakSample,
  onBargeIn,
  onDreamConsolidate,
}: SathiHarnessDrawerProps) {
  return (
    <div className="sathi-drawer">
      <div className="sathi-row">
        <div className="sathi-controls">
          <button
            type="button"
            className={`btn small ${listening ? 'danger' : 'secondary'}`}
            onClick={onToggleMic}
          >
            <Mic size={13} /> {listening ? 'Listening' : 'Mic'}
          </button>
          <button
            type="button"
            className={`btn small ${speaking ? 'primary' : 'secondary'}`}
            onClick={onSpeakSample}
          >
            <Volume2 size={13} /> Speak
          </button>
          <button type="button" className="btn small ghost" onClick={onBargeIn}>
            <Square size={13} /> Barge-In
          </button>
          <button
            type="button"
            className={`btn small ${dreaming ? 'primary' : 'secondary'}`}
            onClick={onDreamConsolidate}
          >
            <Moon size={13} /> Dream
          </button>
          <button
            type="button"
            className={`btn small ${callMode ? 'primary' : 'ghost'}`}
            onClick={onToggleCallMode}
            title="Human Call Mode: auto-listen after Sathi replies"
          >
            <PhoneCall size={13} /> {callMode ? 'Call: ON' : 'Call Mode'}
          </button>
        </div>

        <div className="sathi-counters">
          <span>Working: {remindersCount}</span>
          <span>Episodic: {memoriesCount}</span>
        </div>
      </div>

      <div className="sathi-row">
        <label className="sathi-slider">
          <span>Mood: {Math.round(warmth * 100)}%</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={warmth}
            onChange={(e) => onWarmthChange(Number(e.target.value))}
          />
        </label>
        <label className="sathi-slider">
          <span>Emotion:</span>
          <select
            className="emotion-select"
            value={emotion}
            onChange={(e) => onEmotionChange(e.target.value as EmotionState)}
          >
            {(
              [
                'caring',
                'happy',
                'playful',
                'excited',
                'focused',
                'empathy',
                'neutral',
              ] as EmotionState[]
            ).map((em) => (
              <option key={em} value={em}>
                {em}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
