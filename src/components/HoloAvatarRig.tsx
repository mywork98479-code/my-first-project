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

  const isVideoAvatar = Boolean(
    customAvatarUrl &&
      (/\.mp4|\.webm|ext=mp4|ext=webm|data:video\//i.test(customAvatarUrl))
  );

  useEffect(() => {
    if (isVideoAvatar) return;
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
        gazeTargetX = 2.4 + Math.sin(t * 1.4) * 1.0;
        gazeTargetY = -1.8;
      } else if (st === 'listening') {
        gazeTargetX = 0;
        gazeTargetY = 0.4;
      } else if (nowMs >= nextSaccadeAt) {
        gazeTargetX = (Math.random() - 0.5) * 2.2;
        gazeTargetY = (Math.random() - 0.5) * 1.4;
        nextSaccadeAt = nowMs + 1200 + Math.random() * 2200;
      }
      gazeX += (gazeTargetX - gazeX) * Math.min(1, dt * 10);
      gazeY += (gazeTargetY - gazeY) * Math.min(1, dt * 10);

      // 3. Lip-sync viseme sample
      const vis = lipSyncEngine.sample(dt);

      // 4. Subtle 3D breathing, head tilt & speech-rhythm nod
      const breathY = Math.sin(t * 1.8) * 2.6;
      const breathScale = 1 + Math.sin(t * 1.8) * 0.012;
      const targetTilt =
        st === 'listening'
          ? 0.04
          : st === 'thinking'
            ? -0.035
            : gest === 'point_ui'
              ? 0.055
              : Math.sin(t * 0.85) * 0.018;
      const targetNod =
        st === 'speaking'
          ? Math.sin(t * 7.2) * (2.0 + vis.energy * 3.0)
          : st === 'acting'
            ? Math.sin(t * 8.5) * 3.2
            : Math.sin(t * 1.2) * 0.6;

      headTilt += (targetTilt - headTilt) * Math.min(1, dt * 6);
      headNod += (targetNod - headNod) * Math.min(1, dt * 10);

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const cx = W / 2;
      const cy = H / 2;
      const radius = 154;

      // Large rounded-portrait frame (no blue holographic circles)
      ctx.save();
      ctx.translate(cx, cy + breathY + headNod * 0.45);
      ctx.rotate(headTilt);
      ctx.scale(breathScale, breathScale);

      const rRect = 26;
      const half = radius;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, rRect);
      ctx.closePath();
      ctx.clip();

      const photo = imgRef.current;
      if (photo) {
        const size = radius * 2.08;
        ctx.drawImage(photo, -size / 2 + gazeX * 0.35, -size / 2 + gazeY * 0.35, size, size);

        // Eye-blink shutters aligned to the portrait's eyes
        if (blinkAmount > 0.04) {
          const eyeY = -radius * 0.11;
          const eyeOffsetX = radius * 0.195;
          const lidH = 12 * blinkAmount;
          ctx.fillStyle = 'rgba(232, 198, 180, 0.94)';
          ctx.strokeStyle = 'rgba(35, 32, 48, 0.85)';
          ctx.lineWidth = 1.8;
          for (const side of [-1, 1]) {
            const ex = side * eyeOffsetX;
            ctx.beginPath();
            ctx.ellipse(ex, eyeY, 18, Math.max(1.5, lidH), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(ex - 16, eyeY + lidH * 0.25);
            ctx.quadraticCurveTo(ex, eyeY + lidH * 0.55, ex + 16, eyeY + lidH * 0.25);
            ctx.stroke();
          }
        }

        // Natural lip-sync mouth articulation aligned to portrait's mouth
        const mouthY = radius * 0.16;
        if (vis.openness > 0.1 || st === 'speaking') {
          const mw = 9 + vis.width * 7 - vis.round * 3;
          const mh = Math.max(1.5, vis.openness * 8.0);
          ctx.fillStyle = 'rgba(54, 22, 34, 0.85)';
          ctx.strokeStyle = 'rgba(218, 146, 138, 0.82)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(0, mouthY, mw, mh, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        const g = ctx.createRadialGradient(0, 0, 12, 0, 0, radius);
        g.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
        g.addColorStop(1, 'rgba(6, 24, 48, 0.92)');
        ctx.fillStyle = g;
        ctx.fillRect(-half, -half, half * 2, half * 2);
      }

      // Subtle soft edge vignette (no harsh circles)
      const vig = ctx.createRadialGradient(0, 0, radius * 0.65, 0, 0, radius * 1.15);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(3, 11, 24, 0.55)');
      ctx.fillStyle = vig;
      ctx.fillRect(-half, -half, half * 2, half * 2);

      ctx.restore();

      // Subtle speaking/listening aura border around rounded portrait
      if (st === 'speaking' || st === 'listening' || emo === 'happy') {
        ctx.save();
        ctx.translate(cx, cy + breathY + headNod * 0.45);
        ctx.rotate(headTilt);
        ctx.strokeStyle =
          st === 'listening'
            ? 'rgba(52, 211, 153, 0.75)'
            : st === 'speaking'
              ? `rgba(56, 189, 248, ${0.45 + vis.energy * 0.45})`
              : 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-radius, -radius, radius * 2, radius * 2, 26);
        ctx.stroke();
        ctx.restore();
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="holo-rig-stage">
      {isVideoAvatar && customAvatarUrl ? (
        <video
          src={customAvatarUrl}
          autoPlay
          loop
          muted
          playsInline
          className="holo-video-avatar"
        />
      ) : (
        <canvas ref={canvasRef} width={360} height={360} className="holo-rig-canvas" />
      )}
    </div>
  );
}
