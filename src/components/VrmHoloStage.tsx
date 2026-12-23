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

function createAnimeToonGradient(): THREE.DataTexture {
  const colors = new Uint8Array([85, 85, 110, 255, 175, 185, 210, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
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
  const [modelReady, setModelReady] = useState(false);
  const stateRef = useRef(state);
  const emotionRef = useRef(emotion);

  stateRef.current = state;
  emotionRef.current = emotion;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !vrmUrl) {
      setModelReady(false);
      return;
    }

    let disposed = false;
    let rafId = 0;
    let currentVrm: VRM | null = null;
    let currentRoot: THREE.Object3D | null = null;
    const morphMeshes: THREE.Mesh[] = [];

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
    camera.position.set(0, 1.38, 1.35);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(320, 320);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
    keyLight.position.set(1.2, 2.2, 2.0);
    scene.add(keyLight);
    scene.add(new THREE.AmbientLight(0x88ccff, 0.9));

    const toonGradient = createAnimeToonGradient();
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    loader.load(
      vrmUrl,
      (gltf) => {
        if (disposed) return;
        const vrm = gltf.userData.vrm as VRM | undefined;
        const root = vrm ? vrm.scene : gltf.scene;
        if (!root) {
          setModelReady(false);
          return;
        }
        if (vrm) {
          root.rotation.y = Math.PI;
        }

        // Apply Anime Cel / Toon Shading (MeshToonMaterial + gradientMap) & collect morph targets
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
            morphMeshes.push(mesh);
          }
          if (!vrm && mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const toonMats = mats.map((m) => {
              const std = m as THREE.MeshStandardMaterial;
              return new THREE.MeshToonMaterial({
                color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
                map: std.map || null,
                gradientMap: toonGradient,
                emissive: new THREE.Color(0x0a2540),
                emissiveIntensity: 0.18,
              });
            });
            mesh.material = Array.isArray(mesh.material) ? toonMats : toonMats[0];
          }
        });

        scene.add(root);
        currentVrm = vrm || null;
        currentRoot = root;
        setModelReady(true);
      },
      undefined,
      () => {
        if (!disposed) setModelReady(false);
      }
    );

    let lastMs = performance.now();
    let nextBlinkAt = lastMs + 3500;
    let blinkStart = 0;

    const setMorph = (name: string, val: number) => {
      for (const m of morphMeshes) {
        const idx = m.morphTargetDictionary?.[name];
        if (idx !== undefined && m.morphTargetInfluences) {
          m.morphTargetInfluences[idx] = val;
        }
      }
    };

    const animate = (nowMs: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const t = nowMs / 1000;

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

      const vis = lipSyncEngine.sample(dt);
      const emo = emotionRef.current;
      const st = stateRef.current;

      if (currentVrm) {
        const expr = currentVrm.expressionManager;
        if (expr) {
          expr.setValue('blink', blinkVal);
          expr.setValue('aa', vis.viseme === 'AA' ? vis.openness : vis.openness * 0.35);
          expr.setValue('ee', vis.viseme === 'EE' ? vis.width * 0.7 : 0);
          expr.setValue('oh', vis.viseme === 'OH' ? vis.round * 0.8 : 0);
          expr.setValue('ih', vis.viseme === 'FV' ? 0.45 : 0);
          expr.setValue('ou', vis.viseme === 'MBP' ? 0.1 : 0);
          expr.setValue('happy', emo === 'happy' || emo === 'excited' ? 0.6 : 0);
          expr.setValue('relaxed', emo === 'caring' ? 0.5 : 0);
          expr.setValue('sad', emo === 'empathy' ? 0.4 : 0);
        }
        const neck = currentVrm.humanoid?.getNormalizedBoneNode('neck');
        const spine = currentVrm.humanoid?.getNormalizedBoneNode('spine');
        if (spine) spine.rotation.x = Math.sin(t * 1.8) * 0.02;
        if (neck) {
          neck.rotation.z = st === 'listening' ? 0.08 : Math.sin(t * 0.9) * 0.03;
          neck.rotation.x = st === 'thinking' ? -0.1 : st === 'speaking' ? Math.sin(t * 7) * 0.04 : 0;
        }
        currentVrm.update(dt);
      } else if (currentRoot) {
        // GLB Morph Targets (ARKit / ReadyPlayerMe / Blender shape keys)
        setMorph('eyeBlinkLeft', blinkVal);
        setMorph('eyeBlinkRight', blinkVal);
        setMorph('mouthOpen', vis.openness);
        setMorph('viseme_aa', vis.viseme === 'AA' ? vis.openness : vis.openness * 0.35);
        setMorph('viseme_E', vis.viseme === 'EE' ? vis.width * 0.7 : 0);
        setMorph('viseme_O', vis.viseme === 'OH' ? vis.round * 0.8 : 0);
        setMorph('browInnerUp', st === 'thinking' ? 0.45 : 0);

        currentRoot.position.y = Math.sin(t * 1.8) * 0.012;
        currentRoot.rotation.z = st === 'listening' ? 0.04 : Math.sin(t * 0.9) * 0.018;
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      toonGradient.dispose();
      renderer.dispose();
    };
  }, [vrmUrl]);

  return (
    <div className="vrm-holo-wrap">
      <div
        ref={mountRef}
        className="vrm-canvas-host"
        style={{ display: modelReady ? 'block' : 'none' }}
      />
      {!modelReady && (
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
