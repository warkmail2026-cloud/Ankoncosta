import type * as THREE from 'three';

export type StudioModelId = 'chronograph' | 'rover' | 'pavilion';
export type StudioFinishId = 'titanium' | 'gold' | 'obsidian' | 'sapphire';
export type StudioLightingId = 'studio' | 'golden' | 'twilight';
export type StudioCameraPresetId = 'hero' | 'top' | 'side' | 'macro';

export interface StudioFinishSpec {
  id: StudioFinishId;
  label: string;
  swatchHex: string;
  primaryHex: number;
  accentHex: number;
  metalness: number;
  roughness: number;
  anisotropy: number;
  clearcoat: number;
  dialBgHex: string;
  dialAccentHex: string;
  glassTintHex: number;
}

export interface StudioCameraPreset {
  id: StudioCameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface StudioModelSpec {
  id: StudioModelId;
  name: string;
  subtitle: string;
  specLabel: string;
  partCount: number;
  presets: Record<StudioCameraPresetId, StudioCameraPreset>;
}

export interface ExplodableEntry {
  object: THREE.Object3D;
  basePosition: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

export interface BuiltStudioModel {
  id: StudioModelId;
  root: THREE.Group;
  explodables: ExplodableEntry[];
  primaryMetalMaterials: THREE.MeshPhysicalMaterial[];
  accentMetalMaterials: THREE.MeshPhysicalMaterial[];
  glassMaterials: THREE.MeshPhysicalMaterial[];
  animatedParts: {
    update: (elapsedSec: number, dt: number) => void;
  };
  applyFinish: (finish: StudioFinishSpec) => void;
  dispose: () => void;
}

export const STUDIO_FINISHES: Record<StudioFinishId, StudioFinishSpec> = {
  titanium: {
    id: 'titanium',
    label: 'Titanium',
    swatchHex: '#9BA5B4',
    primaryHex: 0xc2cbd6,
    accentHex: 0xd8dde5,
    metalness: 0.94,
    roughness: 0.22,
    anisotropy: 0.8,
    clearcoat: 0.15,
    dialBgHex: '#101824',
    dialAccentHex: '#60A5FA',
    glassTintHex: 0xdbeafe,
  },
  gold: {
    id: 'gold',
    label: 'Champagne Gold',
    swatchHex: '#D4AF6A',
    primaryHex: 0xd4af6a,
    accentHex: 0xebd09a,
    metalness: 0.96,
    roughness: 0.18,
    anisotropy: 0.85,
    clearcoat: 0.2,
    dialBgHex: '#1A1510',
    dialAccentHex: '#E8C57B',
    glassTintHex: 0xfef3c7,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    swatchHex: '#2C333E',
    primaryHex: 0x262c36,
    accentHex: 0xc0c8d2,
    metalness: 0.72,
    roughness: 0.34,
    anisotropy: 0.4,
    clearcoat: 0.85,
    dialBgHex: '#0D1014',
    dialAccentHex: '#34D399',
    glassTintHex: 0xcbd5e1,
  },
  sapphire: {
    id: 'sapphire',
    label: 'Sapphire',
    swatchHex: '#2563EB',
    primaryHex: 0x1e4e8c,
    accentHex: 0xdbe7f5,
    metalness: 0.88,
    roughness: 0.24,
    anisotropy: 0.75,
    clearcoat: 0.55,
    dialBgHex: '#0B1A33',
    dialAccentHex: '#93C5FD',
    glassTintHex: 0xbfdbfe,
  },
};

export const STUDIO_MODEL_SPECS: Record<StudioModelId, StudioModelSpec> = {
  chronograph: {
    id: 'chronograph',
    name: 'Chronograph Tourbillon',
    subtitle: 'Calibre NX-09 Automatic',
    specLabel: '14-part procedural horology assembly',
    partCount: 14,
    presets: {
      hero: { id: 'hero', label: 'Hero', position: [3.2, 2.7, 4.1], target: [0, 0.7, 0] },
      top: { id: 'top', label: 'Top', position: [0.01, 5.4, 1.3], target: [0, 0.55, 0] },
      side: { id: 'side', label: 'Side', position: [4.8, 1.25, 0.2], target: [0, 0.7, 0] },
      macro: { id: 'macro', label: 'Macro', position: [1.3, 2.1, 1.9], target: [0, 0.75, 0] },
    },
  },
  rover: {
    id: 'rover',
    name: 'Nexus Cyber-Rover',
    subtitle: 'MK-IV Field Recon',
    specLabel: '12-part articulated vehicle on basalt plinth',
    partCount: 12,
    presets: {
      hero: { id: 'hero', label: 'Hero', position: [5.4, 3.1, 5.8], target: [0, 0.9, 0] },
      top: { id: 'top', label: 'Top', position: [0.01, 7.6, 2.1], target: [0, 0.6, 0] },
      side: { id: 'side', label: 'Side', position: [7.2, 1.8, 0.1], target: [0, 0.85, 0] },
      macro: { id: 'macro', label: 'Macro', position: [2.7, 1.85, 2.9], target: [0.4, 1.05, 0.1] },
    },
  },
  pavilion: {
    id: 'pavilion',
    name: 'Solstice Pavilion',
    subtitle: 'Cantilevered Gallery Villa',
    specLabel: '11-part architectural study & animated pool',
    partCount: 11,
    presets: {
      hero: { id: 'hero', label: 'Hero', position: [8.4, 5.1, 8.8], target: [0, 1.2, 0] },
      top: { id: 'top', label: 'Top', position: [0.01, 12.2, 3.2], target: [0, 0.5, 0] },
      side: { id: 'side', label: 'Side', position: [10.6, 2.4, 0.2], target: [0, 1.2, 0] },
      macro: { id: 'macro', label: 'Macro', position: [4.2, 2.1, 4.9], target: [0.4, 1.15, 0.4] },
    },
  },
};

export const STUDIO_MODEL_ORDER: StudioModelId[] = ['chronograph', 'rover', 'pavilion'];
export const STUDIO_FINISH_ORDER: StudioFinishId[] = ['titanium', 'gold', 'obsidian', 'sapphire'];
export const STUDIO_LIGHTING_ORDER: StudioLightingId[] = ['studio', 'golden', 'twilight'];
export const STUDIO_CAMERA_ORDER: StudioCameraPresetId[] = ['hero', 'top', 'side', 'macro'];
