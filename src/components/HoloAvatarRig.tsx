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
  const stateRef = useRef(state);
  const emotionRef = useRef(emotion);
  const gestureRef = useRef(gesture);

  stateRef.current = state;
  emotionRef.current = emotion;
  gestureRef.current = gesture;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastMs = performance.now();

    // Procedural blink state (3-6s interval, 120-180ms duration)
    let nextBlinkAt = lastMs + 3200;
    let blinkStart = 0;
    let blinkDur = 150;
    let doubleBlinkQueued = false;

    // Saccade state
    let nextSaccadeAt = lastMs + 1400;
    let gazeTargetX = 0;
    let gazeTargetY = 0;
    let gazeX = 0;
    let gazeY = 0;

    // Head pose smoothing
    let headTilt = 0;
    let headNod = 0;

    const drawFrame = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const t = nowMs / 1000;
      const st = stateRef.current;
      const emo = emotionRef.current;
      const gest = gestureRef.current;

      // 1. Procedural blink timer (reduced frequency while speaking)
      if (nowMs >= nextBlinkAt && blinkStart === 0) {
        blinkStart = nowMs;
        blinkDur = 120 + Math.random() * 60;
        if (!doubleBlinkQueued && Math.random() < 0.22) {
          doubleBlinkQueued = true;
          nextBlinkAt = nowMs + blinkDur + 140;
        } else {
          doubleBlinkQueued = false;
          const intervalBase = st === 'speaking' ? 4200 : 3000;
          nextBlinkAt = nowMs + intervalBase + Math.random() * 2800;
        }
      }

      let blinkAmount = 0; // 0 = open, 1 = closed
      if (blinkStart > 0) {
        const p = (nowMs - blinkStart) / blinkDur;
        if (p >= 1) {
          blinkStart = 0;
        } else {
          blinkAmount = Math.sin(p * Math.PI);
        }
      }

      // 2. Eye saccades (Thinking looks slightly up & right)
      if (st === 'thinking') {
        gazeTargetX = 3.2 + Math.sin(t * 1.4) * 1.2;
        gazeTargetY = -2.8;
      } else if (st === 'listening') {
        gazeTargetX = 0;
        gazeTargetY = 0.5;
      } else if (nowMs >= nextSaccadeAt) {
        gazeTargetX = (Math.random() - 0.5) * 3.4;
        gazeTargetY = (Math.random() - 0.5) * 2.0;
        nextSaccadeAt = nowMs + 1200 + Math.random() * 2400;
      }
      gazeX += (gazeTargetX - gazeX) * Math.min(1, dt * 10);
      gazeY += (gazeTargetY - gazeY) * Math.min(1, dt * 10);

      // 3. Lip-sync viseme frame
      const vis = lipSyncEngine.sample(dt);

      // 4. Breathing, head tilt & speech-rhythm nods
      const breathY = Math.sin(t * 1.8) * 2.4;
      const targetTilt =
        st === 'listening'
          ? 0.055
          : st === 'thinking'
            ? -0.045
            : gest === 'point_ui'
              ? 0.07
              : Math.sin(t * 0.85) * 0.025;
      const targetNod =
        st === 'speaking'
          ? Math.sin(t * 7.5) * (2.2 + vis.energy * 3.0)
          : st === 'acting'
            ? Math.sin(t * 9.0) * 3.5
            : Math.sin(t * 1.2) * 0.8;

      headTilt += (targetTilt - headTilt) * Math.min(1, dt * 6);
      headNod += (targetNod - headNod) * Math.min(1, dt * 10);

      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const cx = W / 2;
      const baseY = H * 0.54;

      // Pedestal hologram beam
      const beamGrad = ctx.createRadialGradient(cx, H - 16, 12, cx, H - 16, 128);
      beamGrad.addColorStop(0, st === 'error' ? 'rgba(239,68,68,0.55)' : 'rgba(34,211,238,0.58)');
      beamGrad.addColorStop(0.6, 'rgba(14,165,233,0.16)');
      beamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.ellipse(cx, H - 16, 125, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Articulated Shoulders & Torso
      ctx.save();
      ctx.translate(cx, baseY + 58 + breathY * 0.8);
      const bodyGrad = ctx.createLinearGradient(0, -30, 0, 80);
      bodyGrad.addColorStop(0, 'rgba(34, 211, 238, 0.34)');
      bodyGrad.addColorStop(1, 'rgba(8, 47, 73, 0.65)');
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.82)';
      ctx.lineWidth = 2;

      ctx.beginPath();
      ctx.moveTo(-78, 65);
      ctx.quadraticCurveTo(-72, -6, -24, -18);
      ctx.lineTo(24, -18);
      ctx.quadraticCurveTo(72, -6, 78, 65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Gesture arm highlight when acting
      if (st === 'acting' || gest === 'point_ui') {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(58, 12);
        ctx.quadraticCurveTo(96, -8 + Math.sin(t * 8) * 5, 114, -22);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(116, -23, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
      }

      // Chest infinity emblem
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(-9, 22, 9, 5.5, 0, 0, Math.PI * 2);
      ctx.ellipse(9, 22, 9, 5.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Articulated Head + Hair + Face
      ctx.save();
      ctx.translate(cx, baseY - 12 + breathY + headNod);
      ctx.rotate(headTilt);

      // Back hair silhouette
      ctx.fillStyle = 'rgba(12, 42, 74, 0.92)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, -14, 58, 66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Hair bun on top
      ctx.beginPath();
      ctx.arc(0, -76, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Neck
      ctx.fillStyle = 'rgba(125, 211, 252, 0.25)';
      ctx.fillRect(-13, 36, 26, 22);

      // Face oval
      const faceGrad = ctx.createRadialGradient(-8, -14, 8, 0, 0, 56);
      faceGrad.addColorStop(0, 'rgba(186, 230, 253, 0.42)');
      faceGrad.addColorStop(1, 'rgba(14, 116, 144, 0.26)');
      ctx.fillStyle = faceGrad;
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.88)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -4, 44, 52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Front bangs
      ctx.fillStyle = 'rgba(12, 52, 92, 0.88)';
      ctx.beginPath();
      ctx.moveTo(-44, -18);
      ctx.quadraticCurveTo(-20, -56, 0, -44);
      ctx.quadraticCurveTo(22, -56, 44, -18);
      ctx.quadraticCurveTo(20, -34, 0, -28);
      ctx.quadraticCurveTo(-20, -34, -44, -18);
      ctx.fill();

      // Eyebrows (emotion + state reactive)
      const browLift = st === 'thinking' ? -4 : emo === 'happy' || emo === 'excited' ? -3 : st === 'error' ? 2 : 0;
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-26, -20 + browLift);
      ctx.quadraticCurveTo(-18, -24 + browLift, -9, -20 + browLift);
      ctx.moveTo(9, -20 + browLift);
      ctx.quadraticCurveTo(18, -24 + browLift, 26, -20 + browLift);
      ctx.stroke();

      // Eyes + Eyelids (eyeBlinkLeft & eyeBlinkRight)
      const eyeOpenH = Math.max(1.2, 7.5 * (1 - blinkAmount));
      for (const side of [-1, 1]) {
        const ex = side * 18;
        const ey = -7;

        ctx.fillStyle = 'rgba(224, 247, 255, 0.9)';
        ctx.beginPath();
        ctx.ellipse(ex, ey, 9.5, eyeOpenH, 0, 0, Math.PI * 2);
        ctx.fill();

        if (eyeOpenH > 2.4) {
          ctx.fillStyle = '#0ea5e9';
          ctx.beginPath();
          ctx.arc(ex + gazeX, ey + gazeY * 0.6, 4.3, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#082f49';
          ctx.beginPath();
          ctx.arc(ex + gazeX, ey + gazeY * 0.6, 2.0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex + gazeX + 1.4, ey + gazeY * 0.6 - 1.4, 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle nose
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.lineTo(-2, 8);
      ctx.lineTo(2, 9);
      ctx.stroke();

      // Mouth driven by VisemeFrame (AA, EE, OH, MBP, FV, rest)
      const mw = 8 + vis.width * 10 - vis.round * 5;
      const mh = 1.5 + vis.openness * 9.5;
      const smileCurve = emo === 'caring' || emo === 'happy' || emo === 'playful' ? 3.5 : 1.0;

      ctx.fillStyle = vis.openness > 0.14 ? 'rgba(6, 24, 48, 0.92)' : 'transparent';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      if (vis.openness <= 0.12) {
        ctx.moveTo(-mw, 22);
        ctx.quadraticCurveTo(0, 22 + smileCurve, mw, 22);
      } else {
        ctx.ellipse(0, 23, mw, mh, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.stroke();

      ctx.restore();

      // Hologram Shader Scanlines overlay
      ctx.fillStyle = 'rgba(34, 211, 238, 0.045)';
      for (let y = (Math.floor(t * 24) % 6); y < H; y += 6) {
        ctx.fillRect(0, y, W, 1.5);
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="holo-rig-stage">
      {!isDefaultAvatar && customAvatarUrl && (
        <img
          src={customAvatarUrl}
          alt="Custom Sathi Avatar"
          className="holo-custom-ghost"
        />
      )}
      <canvas ref={canvasRef} width={300} height={300} className="holo-rig-canvas" />
    </div>
  );
}
