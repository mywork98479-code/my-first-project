import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin } from '@pixiv/three-vrm';
import { EmotionState } from '../types';
import { lipSyncEngine } from '../lib/lipSync';
import { AssistantState, HoloAvatarRig } from './HoloAvatarRig';

interface VrmHoloStageProps {
  vrmUrl?: string;
  state: AssistantState;
  emotion: EmotionState;
  gesture?: string | null;
  customAvatarUrl?: string;
  isDefaultAvatar?: boolean;
}

export function VrmHoloStage({
  vrmUrl,
  state,
  emotion,
  gesture,
  customAvatarUrl,
  isDefaultAvatar = true,
}: VrmHoloStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [vrmReady, setVrmReady] = useState(false);
  const stateRef = useRef(state);
  const emotionRef = useRef(emotion);

  stateRef.current = state;
  emotionRef.current = emotion;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !vrmUrl) {
      setVrmReady(false);
      return;
    }

    let disposed = false;
    let rafId = 0;
    let currentVrm: VRM | null = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    camera.position.set(0, 1.38, 1.35);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(280, 280);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const keyLight = new THREE.DirectionalLight(0x67e8f9, 2.2);
    keyLight.position.set(1, 2, 2);
    scene.add(keyLight);
    scene.add(new THREE.AmbientLight(0x0ea5e9, 1.1));

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    loader.load(
      vrmUrl,
      (gltf) => {
        if (disposed) return;
        const vrm = gltf.userData.vrm as VRM | undefined;
        if (!vrm) {
          setVrmReady(false);
          return;
        }
        vrm.scene.rotation.y = Math.PI;
        // Apply Hologram cyan Fresnel glow tint to VRM materials
        vrm.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const std = m as THREE.MeshStandardMaterial;
              if (std.color) std.color.lerp(new THREE.Color(0x67e8f9), 0.35);
              if (std.emissive) {
                std.emissive = new THREE.Color(0x0ea5e9);
                std.emissiveIntensity = 0.25;
              }
              std.transparent = true;
              std.opacity = 0.92;
            }
          }
        });
        scene.add(vrm.scene);
        currentVrm = vrm;
        setVrmReady(true);
      },
      undefined,
      () => {
        if (!disposed) setVrmReady(false);
      }
    );

    let lastMs = performance.now();
    let nextBlinkAt = lastMs + 3500;
    let blinkStart = 0;

    const animate = (nowMs: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const t = nowMs / 1000;

      if (currentVrm) {
        const expr = currentVrm.expressionManager;
        if (expr) {
          // Procedural 3-6s eye blink (~150ms)
          if (nowMs >= nextBlinkAt && blinkStart === 0) {
            blinkStart = nowMs;
            nextBlinkAt = nowMs + 3000 + Math.random() * 2800;
          }
          let blinkVal = 0;
          if (blinkStart > 0) {
            const p = (nowMs - blinkStart) / 150;
            if (p >= 1) blinkStart = 0;
            else blinkVal = Math.sin(p * Math.PI);
          }
          expr.setValue('blink', blinkVal);

          // Lip-sync VRM visemes (aa, ee, ih, oh, ou)
          const vis = lipSyncEngine.sample(dt);
          expr.setValue('aa', vis.viseme === 'AA' ? vis.openness : vis.openness * 0.35);
          expr.setValue('ee', vis.viseme === 'EE' ? vis.width * 0.7 : 0);
          expr.setValue('oh', vis.viseme === 'OH' ? vis.round * 0.8 : 0);
          expr.setValue('ih', vis.viseme === 'FV' ? 0.45 : 0);
          expr.setValue('ou', vis.viseme === 'MBP' ? 0.1 : 0);

          // Emotion expressions
          const emo = emotionRef.current;
          expr.setValue('happy', emo === 'happy' || emo === 'excited' ? 0.6 : 0);
          expr.setValue('relaxed', emo === 'caring' ? 0.5 : 0);
          expr.setValue('sad', emo === 'empathy' ? 0.4 : 0);
        }

        // Sine-wave breathing & head tilt on humanoid bones
        const st = stateRef.current;
        const neck = currentVrm.humanoid?.getNormalizedBoneNode('neck');
        const spine = currentVrm.humanoid?.getNormalizedBoneNode('spine');
        if (spine) {
          spine.rotation.x = Math.sin(t * 1.8) * 0.02;
        }
        if (neck) {
          neck.rotation.z = st === 'listening' ? 0.08 : Math.sin(t * 0.9) * 0.03;
          neck.rotation.x = st === 'thinking' ? -0.1 : st === 'speaking' ? Math.sin(t * 7) * 0.04 : 0;
        }
        currentVrm.update(dt);
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      renderer.dispose();
    };
  }, [vrmUrl]);

  return (
    <div className="vrm-holo-wrap">
      <div
        ref={mountRef}
        className="vrm-canvas-host"
        style={{ display: vrmReady ? 'block' : 'none' }}
      />
      {!vrmReady && (
        <HoloAvatarRig
          state={state}
          emotion={emotion}
          gesture={gesture}
          customAvatarUrl={customAvatarUrl}
          isDefaultAvatar={isDefaultAvatar}
        />
      )}
    </div>
  );
}
