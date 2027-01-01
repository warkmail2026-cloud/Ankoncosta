import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import { buildStudioModel } from '../three/models';
import { createProceduralTexturePack, type ProceduralTexturePack } from '../three/proceduralTextures';
import {
  _vec3A,
  _vec3B,
  createStudioEnvironment,
  createStudioLightingRig,
  createStudioStage,
  detectSoftwareGl,
  STUDIO_LIGHTING_PRESETS,
  type StudioLightingRig,
} from '../three/studioEngine';
import {
  type BuiltStudioModel,
  STUDIO_CAMERA_ORDER,
  STUDIO_FINISH_ORDER,
  STUDIO_FINISHES,
  STUDIO_LIGHTING_ORDER,
  STUDIO_MODEL_ORDER,
  STUDIO_MODEL_SPECS,
  type StudioCameraPresetId,
  type StudioFinishId,
  type StudioLightingId,
  type StudioModelId,
} from '../three/types';

type DockTab = 'scene' | 'finish' | 'light' | 'camera';

interface Nexus3DStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialModel?: StudioModelId;
}

export const Nexus3DStudioModal: React.FC<Nexus3DStudioModalProps> = ({
  isOpen,
  onClose,
  initialModel = 'chronograph',
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [modelId, setModelId] = useState<StudioModelId>(initialModel);
  const [finishId, setFinishId] = useState<StudioFinishId>('titanium');
  const [lightingId, setLightingId] = useState<StudioLightingId>('studio');
  const [cameraPresetId, setCameraPresetId] = useState<StudioCameraPresetId>('hero');
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [dockTab, setDockTab] = useState<DockTab>('scene');
  const [dockOpen, setDockOpen] = useState<boolean>(true);

  // Refs bridging React state into the single WebGL lifecycle without tearing down the canvas
  const sceneStateRef = useRef({
    modelId: initialModel,
    finishId: 'titanium' as StudioFinishId,
    lightingId: 'studio' as StudioLightingId,
    explodeTarget: 0,
    explodeCurrent: 0,
    autoSpin: true,
    camTransitionActive: false,
    camTargetPos: new THREE.Vector3(3.2, 2.7, 4.1),
    camTargetLook: new THREE.Vector3(0, 0.7, 0),
  });

  const engineApiRef = useRef<{
    switchModel: (id: StudioModelId) => void;
    applyFinish: (id: StudioFinishId) => void;
    applyLighting: (id: StudioLightingId) => void;
    goCameraPreset: (preset: StudioCameraPresetId) => void;
    capturePng: () => void;
    syncAutoSpin: (enabled: boolean) => void;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        if (
          document.activeElement?.tagName === 'INPUT' ||
          document.activeElement?.tagName === 'TEXTAREA'
        ) {
          return;
        }
        setDockOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(1, mountEl.clientWidth || window.innerWidth);
    const height = Math.max(1, mountEl.clientHeight || window.innerHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    const initialSpec = STUDIO_MODEL_SPECS[sceneStateRef.current.modelId];
    camera.position.set(...initialSpec.presets.hero.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialSpec.presets.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 1.6;
    controls.maxDistance = 18;
    controls.autoRotate = !isSoftwareGl && sceneStateRef.current.autoSpin;
    controls.autoRotateSpeed = 0.85;
    controls.update();

    // Cancel any scripted camera transition immediately when the user takes control
    const handleControlsStart = () => {
      sceneStateRef.current.camTransitionActive = false;
    };
    controls.addEventListener('start', handleControlsStart);

    const envTex = createStudioEnvironment(renderer, scene);
    const lightingRig: StudioLightingRig = createStudioLightingRig(renderer, scene, isSoftwareGl);
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures: ProceduralTexturePack = createProceduralTexturePack(maxAniso);
    const stage = createStudioStage(textures.contactShadow, textures.studioGrid);
    scene.add(stage.group);

    let currentModel: BuiltStudioModel = buildStudioModel(
      sceneStateRef.current.modelId,
      textures,
      STUDIO_FINISHES[sceneStateRef.current.finishId],
      isSoftwareGl
    );
    scene.add(currentModel.root);

    const applyStageShadowSize = (id: StudioModelId) => {
      const s = id === 'pavilion' ? 1.65 : id === 'rover' ? 1.25 : 0.85;
      stage.contactShadowMesh.scale.set(s, s, 1);
    };
    applyStageShadowSize(currentModel.id);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let lastTimeMs = performance.now();
    let elapsedSec = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const updateFrame = (dt: number) => {
      const st = sceneStateRef.current;
      elapsedSec += dt;

      // Damped exploded-view layer separation
      st.explodeCurrent = THREE.MathUtils.damp(st.explodeCurrent, st.explodeTarget, 6.5, dt);
      if (Math.abs(st.explodeCurrent - st.explodeTarget) < 0.0005) {
        st.explodeCurrent = st.explodeTarget;
      }
      for (const entry of currentModel.explodables) {
        _vec3A.copy(entry.explodeOffset).multiplyScalar(st.explodeCurrent);
        entry.object.position.copy(entry.basePosition).add(_vec3A);
      }

      // Damped camera preset transitions
      if (st.camTransitionActive) {
        const lambda = 5.8;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, st.camTargetPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, st.camTargetPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, st.camTargetPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, st.camTargetLook.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, st.camTargetLook.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, st.camTargetLook.z, lambda, dt);

        _vec3A.copy(camera.position).sub(st.camTargetPos);
        _vec3B.copy(controls.target).sub(st.camTargetLook);
        if (_vec3A.lengthSq() < 0.0004 && _vec3B.lengthSq() < 0.0004) {
          camera.position.copy(st.camTargetPos);
          controls.target.copy(st.camTargetLook);
          st.camTransitionActive = false;
        }
      }

      // Continuous subtle model kinematics (watch hands/tourbillon, rover mast/wheels, water ripples)
      currentModel.animatedParts.update(elapsedSec, dt);
      controls.update();
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeMs) / 1000));
      lastTimeMs = now;

      updateFrame(dt);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const handleResize = () => {
      if (disposed) return;
      const w = Math.max(1, mountEl.clientWidth || window.innerWidth);
      const h = Math.max(1, mountEl.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(mountEl);

    engineApiRef.current = {
      switchModel: (id: StudioModelId) => {
        if (currentModel.id === id) return;
        scene.remove(currentModel.root);
        currentModel.dispose();
        currentModel = buildStudioModel(
          id,
          textures,
          STUDIO_FINISHES[sceneStateRef.current.finishId],
          isSoftwareGl
        );
        scene.add(currentModel.root);
        applyStageShadowSize(id);
        sceneStateRef.current.modelId = id;
        sceneStateRef.current.explodeCurrent = sceneStateRef.current.explodeTarget;
        const hero = STUDIO_MODEL_SPECS[id].presets.hero;
        sceneStateRef.current.camTargetPos.set(...hero.position);
        sceneStateRef.current.camTargetLook.set(...hero.target);
        sceneStateRef.current.camTransitionActive = true;
      },
      applyFinish: (id: StudioFinishId) => {
        sceneStateRef.current.finishId = id;
        currentModel.applyFinish(STUDIO_FINISHES[id]);
      },
      applyLighting: (id: StudioLightingId) => {
        sceneStateRef.current.lightingId = id;
        lightingRig.applyPreset(id);
      },
      goCameraPreset: (preset: StudioCameraPresetId) => {
        const spec = STUDIO_MODEL_SPECS[sceneStateRef.current.modelId].presets[preset];
        sceneStateRef.current.camTargetPos.set(...spec.position);
        sceneStateRef.current.camTargetLook.set(...spec.target);
        sceneStateRef.current.camTransitionActive = true;
      },
      syncAutoSpin: (enabled: boolean) => {
        sceneStateRef.current.autoSpin = enabled;
        controls.autoRotate = !isSoftwareGl && enabled;
      },
      capturePng: () => {
        renderer.render(scene, camera);
        try {
          const dataUrl = renderer.domElement.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `nexus-3d-${sceneStateRef.current.modelId}.png`;
          a.click();
        } catch {
          // Ignore download cancellation
        }
      },
    };

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlsStart);
      controls.dispose();
      currentModel.dispose();
      stage.dispose();
      lightingRig.dispose();
      textures.dispose();
      envTex.dispose();
      renderer.dispose();
      engineApiRef.current = null;
      mountEl.innerHTML = '';
    };
  }, [isOpen]);

  const handleSelectModel = useCallback((id: StudioModelId) => {
    setModelId(id);
    setCameraPresetId('hero');
    engineApiRef.current?.switchModel(id);
  }, []);

  const handleSelectFinish = useCallback((id: StudioFinishId) => {
    setFinishId(id);
    engineApiRef.current?.applyFinish(id);
  }, []);

  const handleSelectLighting = useCallback((id: StudioLightingId) => {
    setLightingId(id);
    engineApiRef.current?.applyLighting(id);
  }, []);

  const handleSelectCamera = useCallback((id: StudioCameraPresetId) => {
    setCameraPresetId(id);
    engineApiRef.current?.goCameraPreset(id);
  }, []);

  const handleExplodeChange = useCallback((val: number) => {
    setExplodeFactor(val);
    sceneStateRef.current.explodeTarget = val;
  }, []);

  const handleToggleSpin = useCallback(() => {
    setAutoSpin((prev) => {
      const next = !prev;
      engineApiRef.current?.syncAutoSpin(next);
      return next;
    });
  }, []);

  const handleResetView = useCallback(() => {
    setExplodeFactor(0);
    sceneStateRef.current.explodeTarget = 0;
    setCameraPresetId('hero');
    engineApiRef.current?.goCameraPreset('hero');
  }, []);

  if (!isOpen) return null;

  const activeSpec = STUDIO_MODEL_SPECS[modelId];

  return (
    <div
      className="fixed inset-0 z-[120] overflow-hidden select-none bg-[#111821]"
      role="dialog"
      aria-modal="true"
      aria-label="NEXUS 3D Studio"
    >
      {/* Dedicated isolated WebGL canvas mount container */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {/* Minimal Top-Left Title / Spec Badge (solid/rgba surface, zero backdrop-blur) */}
      <div className="pointer-events-none fixed left-4 top-4 z-10 flex flex-col gap-0.5 rounded-2xl border border-white/10 bg-[#0b121c]/88 px-3.5 py-2.5 shadow-lg sm:left-5 sm:top-5">
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-400">
          NEXUS 3D Studio · PBR
        </div>
        <div className="text-sm font-bold leading-tight text-white sm:text-base">
          {activeSpec.name}
        </div>
        <div className="text-[11px] text-slate-300/90">
          {activeSpec.subtitle} · {activeSpec.specLabel}
        </div>
      </div>

      {/* Minimal Corner Close Button (no right-flank panel clutter) */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close 3D Studio"
        className="fixed right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/12 bg-[#0b121c]/88 text-slate-200 shadow-lg transition-colors hover:bg-[#1a2636] hover:text-white sm:right-5 sm:top-5"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Collapsible Unified Bottom Control Dock (Zero Center Occlusion) */}
      <div
        className="fixed bottom-4 left-1/2 z-10 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center transition-transform duration-300 ease-out"
        style={{
          transform: dockOpen
            ? 'translate(-50%, 0)'
            : 'translate(-50%, calc(100% - 34px))',
        }}
      >
        {/* Collapse / Expand Handle */}
        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          aria-expanded={dockOpen}
          className="mb-1.5 flex items-center gap-1.5 rounded-t-xl border border-b-0 border-white/12 bg-[#0b121c]/92 px-3.5 py-1.5 text-[11px] font-semibold tracking-wide text-slate-200 shadow-md transition-colors hover:text-white"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Hide Controls (H)
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              Show Controls (H)
            </>
          )}
        </button>

        {/* Unified Horizontal Dock Surface (no backdrop-filter over WebGL) */}
        <div className="w-full rounded-2xl border border-white/12 bg-[#0b121c]/94 p-2.5 shadow-2xl sm:px-4 sm:py-3">
          {/* Top Row: Tabs + Quick Utility Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'scene', label: 'Models', Icon: Layers },
                  { id: 'finish', label: 'Finishes', Icon: Layers },
                  { id: 'light', label: 'Lighting', Icon: Sun },
                  { id: 'camera', label: 'Camera', Icon: Camera },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = dockTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDockTab(id)}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-400/35'
                        : 'text-slate-300 border border-transparent hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleSpin}
                title={autoSpin ? 'Pause orbit' : 'Auto orbit'}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10"
              >
                {autoSpin ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{autoSpin ? 'Pause' : 'Orbit'}</span>
              </button>
              <button
                type="button"
                onClick={handleResetView}
                title="Reset view & assembly"
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </button>
              <button
                type="button"
                onClick={() => engineApiRef.current?.capturePng()}
                title="Export PNG Snapshot"
                className="flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">PNG</span>
              </button>
            </div>
          </div>

          {/* Active Tab Row + Always-Accessible Exploded Assembly Slider */}
          <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {dockTab === 'scene' &&
                STUDIO_MODEL_ORDER.map((id) => {
                  const spec = STUDIO_MODEL_SPECS[id];
                  const active = modelId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectModel(id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-sky-400/45 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {spec.name.split(' ')[0]}
                    </button>
                  );
                })}

              {dockTab === 'finish' &&
                STUDIO_FINISH_ORDER.map((id) => {
                  const fin = STUDIO_FINISHES[id];
                  const active = finishId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectFinish(id)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-sky-400/50 bg-sky-500/18 text-white'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-white/30"
                        style={{ backgroundColor: fin.swatchHex }}
                      />
                      <span>{fin.label}</span>
                    </button>
                  );
                })}

              {dockTab === 'light' &&
                STUDIO_LIGHTING_ORDER.map((id) => {
                  const preset = STUDIO_LIGHTING_PRESETS[id];
                  const active = lightingId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectLighting(id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-amber-400/45 bg-amber-500/18 text-amber-200'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}

              {dockTab === 'camera' &&
                STUDIO_CAMERA_ORDER.map((id) => {
                  const preset = activeSpec.presets[id];
                  const active = cameraPresetId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectCamera(id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-sky-400/45 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/4 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
            </div>

            {/* Exploded View Slider */}
            <label className="flex min-w-[200px] items-center gap-2.5 text-[11px] font-semibold text-slate-300 sm:max-w-[260px]">
              <span className="whitespace-nowrap">Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={explodeFactor}
                onChange={(e) => handleExplodeChange(parseFloat(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-sky-400"
              />
              <span className="w-8 text-right tabular-nums text-sky-300">
                {Math.round(explodeFactor * 100)}%
              </span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Nexus3DStudioModal;
