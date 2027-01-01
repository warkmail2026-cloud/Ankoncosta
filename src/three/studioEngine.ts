import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { StudioLightingId } from './types';

// Pre-allocated GC-free math scratch helpers
export const _vec3A = new THREE.Vector3();
export const _vec3B = new THREE.Vector3();
export const _mat4 = new THREE.Matrix4();
export const _quat = new THREE.Quaternion();
export const _color = new THREE.Color();

export function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface StudioLightingRig {
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  softboxes: THREE.RectAreaLight[];
  applyPreset: (preset: StudioLightingId) => void;
  dispose: () => void;
}

interface LightingPresetConfig {
  label: string;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
  exposure: number;
  envIntensity: number;
  keyColor: number;
  keyIntensity: number;
  keyPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  rimPos: [number, number, number];
  softboxColorA: number;
  softboxIntensityA: number;
  softboxColorB: number;
  softboxIntensityB: number;
}

export const STUDIO_LIGHTING_PRESETS: Record<StudioLightingId, LightingPresetConfig> = {
  studio: {
    label: 'Studio',
    bgHex: 0x111821,
    fogHex: 0x111821,
    fogDensity: 0.018,
    exposure: 1.12,
    envIntensity: 1.0,
    keyColor: 0xfff1dc,
    keyIntensity: 2.8,
    keyPos: [6.5, 9.5, 6.2],
    hemiSky: 0x8fb8ff,
    hemiGround: 0x2a2622,
    hemiIntensity: 1.05,
    rimColor: 0x7dd3fc,
    rimIntensity: 1.55,
    rimPos: [-6.5, 4.8, -6.5],
    softboxColorA: 0xffffff,
    softboxIntensityA: 3.4,
    softboxColorB: 0x93c5fd,
    softboxIntensityB: 2.0,
  },
  golden: {
    label: 'Golden Hour',
    bgHex: 0x1c1714,
    fogHex: 0x1c1714,
    fogDensity: 0.022,
    exposure: 1.16,
    envIntensity: 0.9,
    keyColor: 0xffb36b,
    keyIntensity: 3.3,
    keyPos: [8.5, 4.4, 5.8],
    hemiSky: 0xffd2a1,
    hemiGround: 0x2c221b,
    hemiIntensity: 0.95,
    rimColor: 0x8bb8ff,
    rimIntensity: 1.3,
    rimPos: [-7.0, 5.5, -5.5],
    softboxColorA: 0xffe0b2,
    softboxIntensityA: 3.2,
    softboxColorB: 0xfca5a5,
    softboxIntensityB: 1.6,
  },
  twilight: {
    label: 'Twilight',
    bgHex: 0x0b1220,
    fogHex: 0x0b1220,
    fogDensity: 0.024,
    exposure: 1.08,
    envIntensity: 0.85,
    keyColor: 0xb7d5ff,
    keyIntensity: 2.25,
    keyPos: [-5.2, 8.8, 5.5],
    hemiSky: 0x60a5fa,
    hemiGround: 0x18181b,
    hemiIntensity: 0.85,
    rimColor: 0x38bdf8,
    rimIntensity: 2.1,
    rimPos: [6.8, 4.2, -6.2],
    softboxColorA: 0x93c5fd,
    softboxIntensityA: 3.2,
    softboxColorB: 0x5eead4,
    softboxIntensityB: 2.1,
  },
};

export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene
): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmremGenerator.dispose();
  return envTex;
}

export function createStudioLightingRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  isSoftwareGl: boolean
): StudioLightingRig {
  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.8);
  keyLight.position.set(6.5, 9.5, 6.2);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -9;
  keyLight.shadow.camera.right = 9;
  keyLight.shadow.camera.top = 9;
  keyLight.shadow.camera.bottom = -9;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.radius = 3;
  scene.add(keyLight);

  const fillLight = new THREE.HemisphereLight(0x8fb8ff, 0x2a2622, 1.05);
  fillLight.position.set(0, 18, 0);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.55);
  rimLight.position.set(-6.5, 4.8, -6.5);
  scene.add(rimLight);

  const softboxes: THREE.RectAreaLight[] = [];
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const boxA = new THREE.RectAreaLight(0xffffff, 3.4, 7.5, 3.6);
    boxA.position.set(4.5, 6.2, 5.2);
    boxA.lookAt(0, 0.8, 0);
    scene.add(boxA);
    softboxes.push(boxA);

    const boxB = new THREE.RectAreaLight(0x93c5fd, 2.0, 6.2, 3.2);
    boxB.position.set(-5.6, 4.2, -3.5);
    boxB.lookAt(0, 0.8, 0);
    scene.add(boxB);
    softboxes.push(boxB);
  }

  scene.background = new THREE.Color(STUDIO_LIGHTING_PRESETS.studio.bgHex);
  scene.fog = new THREE.FogExp2(
    STUDIO_LIGHTING_PRESETS.studio.fogHex,
    STUDIO_LIGHTING_PRESETS.studio.fogDensity
  );

  const applyPreset = (presetId: StudioLightingId) => {
    const p = STUDIO_LIGHTING_PRESETS[presetId];
    scene.background = new THREE.Color(p.bgHex);
    scene.fog = new THREE.FogExp2(p.fogHex, p.fogDensity);
    renderer.toneMappingExposure = p.exposure;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = p.envIntensity;
    }

    keyLight.color.setHex(p.keyColor);
    keyLight.intensity = p.keyIntensity;
    keyLight.position.set(p.keyPos[0], p.keyPos[1], p.keyPos[2]);

    fillLight.color.setHex(p.hemiSky);
    fillLight.groundColor.setHex(p.hemiGround);
    fillLight.intensity = p.hemiIntensity;

    rimLight.color.setHex(p.rimColor);
    rimLight.intensity = p.rimIntensity;
    rimLight.position.set(p.rimPos[0], p.rimPos[1], p.rimPos[2]);

    if (softboxes[0]) {
      softboxes[0].color.setHex(p.softboxColorA);
      softboxes[0].intensity = p.softboxIntensityA;
    }
    if (softboxes[1]) {
      softboxes[1].color.setHex(p.softboxColorB);
      softboxes[1].intensity = p.softboxIntensityB;
    }
  };

  applyPreset('studio');

  const dispose = () => {
    scene.remove(keyLight, fillLight, rimLight);
    for (const s of softboxes) scene.remove(s);
    keyLight.dispose();
    fillLight.dispose();
    rimLight.dispose();
    for (const s of softboxes) s.dispose();
  };

  return { keyLight, fillLight, rimLight, softboxes, applyPreset, dispose };
}

export function createStudioStage(
  contactShadowTex: THREE.CanvasTexture,
  floorGridTex: THREE.CanvasTexture
): {
  group: THREE.Group;
  contactShadowMesh: THREE.Mesh;
  dispose: () => void;
} {
  const group = new THREE.Group();

  // Seamless dark slate cyclorama floor disc extending cleanly into horizon fog
  const floorGeo = new THREE.CircleGeometry(36, 96);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x161f2b,
    roughness: 0.78,
    metalness: 0.08,
    map: floorGridTex,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);

  // Subtle recessed plinth ring sitting cleanly above the floor with polygonOffset
  const ringGeo = new THREE.RingGeometry(2.65, 2.74, 96);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x4b627d,
    roughness: 0.32,
    metalness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  ring.receiveShadow = true;
  group.add(ring);

  // Radial contact shadow plane directly beneath the hero subject
  const shadowGeo = new THREE.PlaneGeometry(6.8, 6.8);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadowMesh.rotation.x = -Math.PI / 2;
  contactShadowMesh.position.y = 0.025;
  group.add(contactShadowMesh);

  return {
    group,
    contactShadowMesh,
    dispose: () => {
      floorGeo.dispose();
      floorMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}
