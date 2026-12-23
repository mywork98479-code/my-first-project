import { useEffect, useRef } from 'react';
import { EmotionState } from '../types';
import { lipSyncEngine } from '../lib/lipSync';

export type AssistantState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'acting' | 'error';

interface HoloAvatarRigProps {
  state: AssistantState;
  emotion: EmotionState;
  gesture?: string | null;
  customAvatarUrl?: string;
  isDefaultAvatar?: boolean;
}

export function HoloAvatarRig({
  state,
  emotion,
  gesture,
  customAvatarUrl,
  isDefaultAvatar = true,
}: HoloAvatarRigProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stateRef = useRef(state);
  const emotionRef = useRef(emotion);
  const gestureRef = useRef(gesture);

  stateRef.current = state;
  emotionRef.current = emotion;
  gestureRef.current = gesture;

  // Load provided photo (/sathi-avatar.jpg) or user-uploaded custom photo
  useEffect(() => {
    const src = !isDefaultAvatar && customAvatarUrl ? customAvatarUrl : '/sathi-avatar.jpg';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
    };
    img.src = src;
  }, [customAvatarUrl, isDefaultAvatar]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastMs = performance.now();

    let nextBlinkAt = lastMs + 3000;
    let blinkStart = 0;
    let blinkDur = 150;
    let doubleBlinkQueued = false;

    let nextSaccadeAt = lastMs + 1400;
    let gazeTargetX = 0;
    let gazeTargetY = 0;
    let gazeX = 0;
    let gazeY = 0;

    let headTilt = 0;
    let headNod = 0;

    const drawFrame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const t = nowMs / 1000;
      const st = stateRef.current;
      const emo = emotionRef.current;
      const gest = gestureRef.current;

      // 1. Procedural blink timer (3-6s, 120-180ms, occasional double-blink)
      if (nowMs >= nextBlinkAt && blinkStart === 0) {
        blinkStart = nowMs;
        blinkDur = 120 + Math.random() * 60;
        if (!doubleBlinkQueued && Math.random() < 0.25) {
          doubleBlinkQueued = true;
          nextBlinkAt = nowMs + blinkDur + 130;
        } else {
          doubleBlinkQueued = false;
          const base = st === 'speaking' ? 4200 : 2800;
          nextBlinkAt = nowMs + base + Math.random() * 2600;
        }
      }

      let blinkAmount = 0;
      if (blinkStart > 0) {
        const p = (nowMs - blinkStart) / blinkDur;
        if (p >= 1) blinkStart = 0;
        else blinkAmount = Math.sin(p * Math.PI);
      }

      // 2. Eye saccades
      if (st === 'thinking') {
        gazeTargetX = 2.6 + Math.sin(t * 1.4) * 1.0;
        gazeTargetY = -2.0;
      } else if (st === 'listening') {
        gazeTargetX = 0;
        gazeTargetY = 0.4;
      } else if (nowMs >= nextSaccadeAt) {
        gazeTargetX = (Math.random() - 0.5) * 2.6;
        gazeTargetY = (Math.random() - 0.5) * 1.6;
        nextSaccadeAt = nowMs + 1200 + Math.random() * 2200;
      }
      gazeX += (gazeTargetX - gazeX) * Math.min(1, dt * 10);
      gazeY += (gazeTargetY - gazeY) * Math.min(1, dt * 10);

      // 3. Real-time Lip-Sync viseme sample
      const vis = lipSyncEngine.sample(dt);

      // 4. 3D Parallax Breathing, Head Tilt & Speech-Rhythm Nod
      const breathY = Math.sin(t * 1.8) * 2.8;
      const breathScale = 1 + Math.sin(t * 1.8) * 0.012;
      const targetTilt =
        st === 'listening'
          ? 0.045
          : st === 'thinking'
            ? -0.04
            : gest === 'point_ui'
              ? 0.06
              : Math.sin(t * 0.85) * 0.022;
      const targetNod =
        st === 'speaking'
          ? Math.sin(t * 7.8) * (2.4 + vis.energy * 3.5)
          : st === 'acting'
            ? Math.sin(t * 9.0) * 3.5
            : Math.sin(t * 1.2) * 0.8;

      headTilt += (targetTilt - headTilt) * Math.min(1, dt * 6);
      headNod += (targetNod - headNod) * Math.min(1, dt * 10);

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const cx = W / 2;
      const cy = H / 2 - 4;
      const radius = 104;

      // Pedestal hologram beam
      const beamGrad = ctx.createRadialGradient(cx, H - 14, 10, cx, H - 14, 126);
      beamGrad.addColorStop(0, st === 'error' ? 'rgba(239,68,68,0.65)' : 'rgba(34,211,238,0.65)');
      beamGrad.addColorStop(0.6, 'rgba(14,165,233,0.18)');
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.ellipse(cx, H - 14, 122, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      // 3D Rigged Photo Portrait inside circular hologram mask
      ctx.save();
      ctx.translate(cx, cy + breathY + headNod * 0.5);
      ctx.rotate(headTilt);
      ctx.scale(breathScale, breathScale);

      // Circular clip with subtle 3D depth rim
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      const photo = imgRef.current;
      if (photo) {
        const size = radius * 2.12;
        ctx.drawImage(photo, -size / 2 + gazeX * 0.4, -size / 2 + gazeY * 0.4, size, size);

        // Hologram cyan Fresnel tint overlay
        const fresnel = ctx.createRadialGradient(0, -10, radius * 0.35, 0, 0, radius);
        fresnel.addColorStop(0, 'rgba(34, 211, 238, 0.04)');
        fresnel.addColorStop(0.75, 'rgba(14, 165, 233, 0.16)');
        fresnel.addColorStop(1, 'rgba(34, 211, 238, 0.45)');
        ctx.fillStyle = fresnel;
        ctx.fillRect(-radius, -radius, radius * 2, radius * 2);

        // Eye-blink shutters aligned to the provided portrait's eyes
        if (blinkAmount > 0.04) {
          const eyeY = -radius * 0.15;
          const eyeOffsetX = radius * 0.21;
          const lidH = 11 * blinkAmount;
          ctx.fillStyle = 'rgba(210, 178, 164, 0.92)';
          ctx.strokeStyle = 'rgba(30, 35, 58, 0.85)';
          ctx.lineWidth = 1.6;
          for (const side of [-1, 1]) {
            const ex = side * eyeOffsetX;
            ctx.beginPath();
            ctx.ellipse(ex, eyeY, 15, Math.max(1.5, lidH), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(ex - 14, eyeY + lidH * 0.2);
            ctx.quadraticCurveTo(ex, eyeY + lidH * 0.5, ex + 14, eyeY + lidH * 0.2);
            ctx.stroke();
          }
        }

        // Real-time Lip-Sync mouth overlay aligned to portrait's mouth
        const mouthY = radius * 0.24;
        if (vis.openness > 0.1 || st === 'speaking') {
          const mw = 8 + vis.width * 7 - vis.round * 3;
          const mh = Math.max(1.5, vis.openness * 8.5);
          ctx.fillStyle = 'rgba(32, 16, 28, 0.86)';
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.78)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(0, mouthY, mw, mh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        // Fallback gradient silhouette while image loads
        const g = ctx.createRadialGradient(0, 0, 12, 0, 0, radius);
        g.addColorStop(0, 'rgba(34, 211, 238, 0.35)');
        g.addColorStop(1, 'rgba(6, 24, 48, 0.92)');
        ctx.fillStyle = g;
        ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
      }

      // Hologram scanlines inside portrait
      ctx.fillStyle = 'rgba(34, 211, 238, 0.06)';
      for (let y = -radius + (Math.floor(t * 28) % 6); y < radius; y += 6) {
        ctx.fillRect(-radius, y, radius * 2, 1.4);
      }
      ctx.restore();

      // Glowing 3D Fresnel outer ring around avatar
      ctx.save();
      ctx.translate(cx, cy + breathY + headNod * 0.5);
      ctx.strokeStyle =
        st === 'listening'
          ? '#34d399'
          : st === 'speaking'
            ? '#22d3ee'
            : st === 'error'
              ? '#ef4444'
              : 'rgba(56, 189, 248, 0.88)';
      ctx.lineWidth = st === 'speaking' ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 3 + (st === 'speaking' ? vis.energy * 4 : 0), 0, Math.PI * 2);
      ctx.stroke();

      // Emotion badge glow dot
      if (emo === 'happy' || emo === 'excited' || st === 'acting') {
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.arc(radius * 0.72, -radius * 0.72, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="holo-rig-stage">
      <canvas ref={canvasRef} width={300} height={300} className="holo-rig-canvas" />
    </div>
  );
}
