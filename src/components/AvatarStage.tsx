import { useEffect, useRef } from 'react';
import { EmotionState } from '../types';

const EMOTION_COLORS: Record<EmotionState, string> = {
  caring: '#f472b6',
  happy: '#35d0ba',
  playful: '#f59e0b',
  excited: '#22c55e',
  focused: '#7c5cff',
  empathy: '#60a5fa',
  neutral: '#9aa3b8',
};

interface AvatarStageProps {
  name: string;
  avatarDataUrl: string;
  speaking: boolean;
  listening: boolean;
  thinking: boolean;
  dreaming?: boolean;
  emotion?: EmotionState;
  personaLabel: string;
  onStopSpeaking: () => void;
}

export function AvatarStage({
  name,
  avatarDataUrl,
  speaking,
  listening,
  thinking,
  dreaming = false,
  emotion = 'caring',
  personaLabel,
  onStopSpeaking,
}: AvatarStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const img = new Image();
    img.src = avatarDataUrl;
    imgRef.current = img;
  }, [avatarDataUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const render = () => {
      phase += speaking ? 0.16 : dreaming ? 0.04 : 0.06;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      const ringColor = listening
        ? '#35d0ba'
        : dreaming
          ? '#f59e0b'
          : EMOTION_COLORS[emotion] || '#7c5cff';

      // Outer animated aura ring
      ctx.beginPath();
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = speaking ? 2.5 : 1.5;
      ctx.globalAlpha = speaking ? 0.9 : 0.55;
      ctx.arc(cx, cy, 22, phase, phase + Math.PI * 1.45);
      ctx.stroke();

      // Breathing avatar portrait
      const breathe = 1 + Math.sin(phase * 0.7) * 0.03;
      const r = 19 * breathe;
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      const img = imgRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
      }
      // Subtle blink / dreaming dim
      const blink = Math.floor(Date.now() / 150) % 26 === 0;
      if (dreaming || blink) {
        ctx.fillStyle = 'rgba(11, 13, 20, 0.25)';
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      ctx.restore();

      // Lip-sync ring pulse when speaking
      if (speaking) {
        ctx.beginPath();
        ctx.strokeStyle = '#35d0ba';
        ctx.lineWidth = 2;
        ctx.arc(cx, cy, 19 + Math.abs(Math.sin(phase * 2)) * 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [speaking, listening, dreaming, emotion]);

  const statusText = dreaming
    ? 'Dreaming · Consolidating memory...'
    : listening
      ? 'Sun rahi hoon... (Listening)'
      : speaking
        ? 'Bol rahi hoon... (Tap to interrupt)'
        : thinking
          ? 'Soch rahi hoon...'
          : 'Online · Ready';

  return (
    <div className="avatar-stage">
      <div
        className={`avatar-ring ${speaking ? 'speaking' : ''} ${listening ? 'listening' : ''}`}
        onClick={() => {
          if (speaking) onStopSpeaking();
        }}
        title={speaking ? 'Tap to interrupt (barge-in)' : name}
      >
        <canvas ref={canvasRef} width={48} height={48} className="avatar-canvas" />
      </div>

      <div className="avatar-meta">
        <div className="avatar-title-row">
          <span className="avatar-name">{name}</span>
          <span className="persona-pill">{personaLabel}</span>
          <span className="emotion-pill" style={{ borderColor: EMOTION_COLORS[emotion] }}>
            {emotion}
          </span>
        </div>
        <div className="avatar-status">
          <span
            className={`dot ${speaking ? 'speaking' : listening ? 'listening' : 'idle'}`}
          />
          <span>{statusText}</span>
        </div>
      </div>
    </div>
  );
}
