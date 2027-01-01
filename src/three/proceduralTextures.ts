import * as THREE from 'three';

export interface ProceduralTexturePack {
  contactShadow: THREE.CanvasTexture;
  studioGrid: THREE.CanvasTexture;
  brushedMetalNormal: THREE.CanvasTexture;
  leatherAlbedo: THREE.CanvasTexture;
  leatherRoughness: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  travertineAlbedo: THREE.CanvasTexture;
  woodSlatAlbedo: THREE.CanvasTexture;
  createDialTexture: (bgHex: string, accentHex: string) => THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeColorTex(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function finalizeDataTex(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function makeContactShadowCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  g.addColorStop(0.45, 'rgba(0, 0, 0, 0.42)');
  g.addColorStop(0.78, 'rgba(0, 0, 0, 0.12)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function makeStudioGridCanvas(): HTMLCanvasElement {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#182230';
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural tile noise
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % size;
    const y = (i * 197 + Math.floor(i / 7) * 31) % size;
    const a = 0.02 + ((i * 17) % 10) * 0.0025;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(120, 155, 195, 0.09)';
  ctx.lineWidth = 1;
  const step = 64;
  for (let p = 0; p <= size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p + 0.5, 0);
    ctx.lineTo(p + 0.5, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p + 0.5);
    ctx.lineTo(size, p + 0.5);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(148, 187, 232, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, size - 1.5, size - 1.5);
  return c;
}

function makeBrushedNormalCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const grain = Math.sin(y * 1.37) * 14 + Math.cos(y * 0.61) * 8;
    const r = Math.max(95, Math.min(165, Math.round(128 + grain)));
    const g = Math.max(115, Math.min(142, Math.round(128 + (y % 3 - 1) * 4)));
    ctx.fillStyle = `rgb(${r},${g},255)`;
    ctx.fillRect(0, y, size, 1);
  }
  return c;
}

function makeLeatherCanvases(): { albedo: HTMLCanvasElement; rough: HTMLCanvasElement } {
  const size = 256;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const actx = albedo.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext('2d')!;

  actx.fillStyle = '#2A211B';
  actx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#B8B8B8';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1600; i++) {
    const x = (i * 53) % size;
    const y = (i * 113 + Math.floor(i / 5) * 19) % size;
    const rad = 1.5 + (i % 3) * 0.9;
    actx.fillStyle = i % 3 === 0 ? 'rgba(65,48,38,0.45)' : 'rgba(22,16,13,0.42)';
    actx.beginPath();
    actx.arc(x, y, rad, 0, Math.PI * 2);
    actx.fill();

    rctx.fillStyle = i % 2 === 0 ? 'rgba(210,210,210,0.35)' : 'rgba(140,140,140,0.35)';
    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Contrast side saddle stitching
  actx.strokeStyle = '#C9A875';
  actx.lineWidth = 3;
  actx.setLineDash([9, 7]);
  actx.beginPath();
  actx.moveTo(22, 0);
  actx.lineTo(22, size);
  actx.moveTo(size - 22, 0);
  actx.lineTo(size - 22, size);
  actx.stroke();

  return { albedo, rough };
}

function makeTireTreadNormalCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);

  const rows = 16;
  const rowH = size / rows;
  for (let i = 0; i < rows; i++) {
    const y = i * rowH;
    ctx.fillStyle = 'rgb(100,152,240)';
    ctx.beginPath();
    ctx.moveTo(0, y + 4);
    ctx.lineTo(size * 0.5, y + rowH * 0.72);
    ctx.lineTo(size * 0.5, y + rowH * 0.94);
    ctx.lineTo(0, y + rowH * 0.34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgb(156,152,240)';
    ctx.beginPath();
    ctx.moveTo(size, y + 4);
    ctx.lineTo(size * 0.5, y + rowH * 0.72);
    ctx.lineTo(size * 0.5, y + rowH * 0.94);
    ctx.lineTo(size, y + rowH * 0.34);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

function makeTravertineCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#CEC6B8';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 3) {
    const shade = 190 + Math.round(Math.sin(y * 0.14) * 14 + Math.cos(y * 0.43) * 8);
    ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 18})`;
    ctx.fillRect(0, y, size, 3);
  }
  ctx.strokeStyle = 'rgba(110,102,90,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size / 2);
  ctx.strokeRect(0, size / 2, size, size / 2);
  return c;
}

function makeWoodSlatCanvas(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8F5B35';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const delta = Math.round(Math.sin(y * 0.25) * 14 + Math.cos(y * 0.08) * 9);
    ctx.fillStyle = `rgb(${144 + delta},${92 + Math.round(delta * 0.65)},${54 + Math.round(delta * 0.45)})`;
    ctx.fillRect(0, y, size, 2);
  }
  return c;
}

function makeDialCanvas(bgHex: string, accentHex: string): HTMLCanvasElement {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.48;

  // Radial sunburst base
  const grad = ctx.createRadialGradient(cx, cy - 110, 40, cx, cy, r);
  grad.addColorStop(0, '#273649');
  grad.addColorStop(0.55, bgHex);
  grad.addColorStop(1, '#06090D');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Concentric guilloché texture rings
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1.5;
  for (let rr = 90; rr < r - 58; rr += 14) {
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Outer chapter ring ticks
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    const inner = isHour ? r - 66 : r - 38;
    const outer = r - 18;
    ctx.strokeStyle = isHour ? '#F8FAFC' : 'rgba(226,232,240,0.48)';
    ctx.lineWidth = isHour ? 8 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  // Numerals at cardinal anchors
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 66px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('12', cx, cy - r + 128);
  ctx.fillText('3', cx + r - 122, cy + 4);
  ctx.fillText('9', cx - r + 122, cy + 4);

  // Brand engraving
  ctx.fillStyle = '#F1F5F9';
  ctx.font = '700 44px system-ui, -apple-system, sans-serif';
  ctx.fillText('NEXUS', cx, cy - 155);
  ctx.fillStyle = accentHex;
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('CHRONOGRAPH · AUTOMATIC', cx, cy - 110);

  // Left subdial (seconds)
  const drawSubdial = (sx: number, sy: number, label: string) => {
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.arc(sx, sy, 96, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.strokeStyle = i % 6 === 0 ? accentHex : 'rgba(255,255,255,0.38)';
      ctx.lineWidth = i % 6 === 0 ? 3.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 76, sy + Math.sin(a) * 76);
      ctx.lineTo(sx + Math.cos(a) * 89, sy + Math.sin(a) * 89);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(226,232,240,0.75)';
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, sx, sy + 44);
  };

  drawSubdial(cx - 190, cy + 4, '60');
  drawSubdial(cx + 190, cy + 4, '30M');

  // Tourbillon aperture recess ring at 6 o'clock
  ctx.fillStyle = '#070A0F';
  ctx.beginPath();
  ctx.arc(cx, cy + 192, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 7;
  ctx.stroke();

  return c;
}

export function createProceduralTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const disposable: THREE.Texture[] = [];

  const contactShadow = finalizeColorTex(makeContactShadowCanvas(), maxAnisotropy, 1, 1);
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  const studioGrid = finalizeColorTex(makeStudioGridCanvas(), maxAnisotropy, 18, 18);
  const brushedMetalNormal = finalizeDataTex(makeBrushedNormalCanvas(), maxAnisotropy, 2, 2);

  const leatherRaw = makeLeatherCanvases();
  const leatherAlbedo = finalizeColorTex(leatherRaw.albedo, maxAnisotropy, 1, 2);
  const leatherRoughness = finalizeDataTex(leatherRaw.rough, maxAnisotropy, 1, 2);

  const tireTreadNormal = finalizeDataTex(makeTireTreadNormalCanvas(), maxAnisotropy, 3, 1);
  const travertineAlbedo = finalizeColorTex(makeTravertineCanvas(), maxAnisotropy, 2, 2);
  const woodSlatAlbedo = finalizeColorTex(makeWoodSlatCanvas(), maxAnisotropy, 1, 2);

  disposable.push(
    contactShadow,
    studioGrid,
    brushedMetalNormal,
    leatherAlbedo,
    leatherRoughness,
    tireTreadNormal,
    travertineAlbedo,
    woodSlatAlbedo
  );

  const createDialTexture = (bgHex: string, accentHex: string) => {
    const tex = finalizeColorTex(makeDialCanvas(bgHex, accentHex), maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    disposable.push(tex);
    return tex;
  };

  return {
    contactShadow,
    studioGrid,
    brushedMetalNormal,
    leatherAlbedo,
    leatherRoughness,
    tireTreadNormal,
    travertineAlbedo,
    woodSlatAlbedo,
    createDialTexture,
    dispose: () => {
      for (const tex of disposable) tex.dispose();
    },
  };
}
