import * as THREE from 'three';
import type { ProceduralTexturePack } from './proceduralTextures';
import {
  type BuiltStudioModel,
  type ExplodableEntry,
  type StudioFinishSpec,
  type StudioModelId,
} from './types';

function addShadow(obj: THREE.Object3D, cast = true, receive = true) {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

function groundBottomCenter(root: THREE.Group, targetY = 0.025) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty()) {
    root.position.y += targetY - box.min.y;
  }
}

function safeComputeTangents(geo: THREE.BufferGeometry) {
  if (geo.attributes.position && geo.attributes.normal && geo.attributes.uv && geo.index) {
    try {
      geo.computeTangents();
    } catch {
      // Non-fatal on degenerate seam triangles
    }
  }
}

function createMaterialTracker() {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };
  return { trackGeo, trackMat, dispose };
}

function createGlassMaterial(
  tintHex: number,
  isSoftwareGl: boolean,
  ior = 1.68,
  opacityFallback = 0.3
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: tintHex,
    metalness: 0.0,
    roughness: 0.06,
    ior,
    thickness: 0.45,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    attenuationColor: new THREE.Color(tintHex),
    attenuationDistance: 1.8,
    transmission: isSoftwareGl ? 0 : 0.9,
    transparent: true,
    opacity: isSoftwareGl ? opacityFallback : 1.0,
    depthWrite: false,
  });
}

// ---------------------------------------------------------------------------
// 1. CHRONOGRAPH TOURBILLON (14-part procedural luxury watch assembly)
// ---------------------------------------------------------------------------
function buildChronographModel(
  textures: ProceduralTexturePack,
  finish: StudioFinishSpec,
  isSoftwareGl: boolean
): BuiltStudioModel {
  const tracker = createMaterialTracker();
  const root = new THREE.Group();
  const explodables: ExplodableEntry[] = [];

  const registerExplodable = (obj: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodables.push({
      object: obj,
      basePosition: obj.position.clone(),
      explodeOffset: new THREE.Vector3(ox, oy, oz),
    });
  };

  // Shared materials with >= 0.25 roughness contrast between metals, leather & dial
  const primaryMetal = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.primaryHex,
      metalness: finish.metalness,
      roughness: finish.roughness,
      anisotropy: finish.anisotropy,
      anisotropyRotation: Math.PI / 4,
      clearcoat: finish.clearcoat,
      clearcoatRoughness: 0.16,
      normalMap: textures.brushedMetalNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
    })
  );

  const accentMetal = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.accentHex,
      metalness: 0.98,
      roughness: 0.12,
      clearcoat: 0.35,
    })
  );

  const bluedSteelMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      metalness: 0.95,
      roughness: 0.16,
    })
  );

  const brassGearMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9a441,
      metalness: 0.94,
      roughness: 0.24,
    })
  );

  const leatherMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.leatherAlbedo,
      roughnessMap: textures.leatherRoughness,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  const dialTextures = new Map<string, THREE.CanvasTexture>();
  const getDialTex = (bg: string, acc: string) => {
    const key = `${bg}_${acc}`;
    let tex = dialTextures.get(key);
    if (!tex) {
      tex = textures.createDialTexture(bg, acc);
      dialTextures.set(key, tex);
    }
    return tex;
  };

  const dialMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      map: getDialTex(finish.dialBgHex, finish.dialAccentHex),
      roughness: 0.42,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const crystalMat = tracker.trackMat(createGlassMaterial(finish.glassTintHex, isSoftwareGl, 1.77, 0.26));

  // Display cushion pedestal (angled luxury showcase mount so the watch sits naturally grounded)
  const standGroup = new THREE.Group();
  const standBaseGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.15, 1.32, 0.14, 64));
  const standBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.72, metalness: 0.18 })
  );
  const standBase = new THREE.Mesh(standBaseGeo, standBaseMat);
  standBase.position.y = 0.07;
  standGroup.add(standBase);

  const standRingGeo = tracker.trackGeo(new THREE.TorusGeometry(1.16, 0.018, 12, 64));
  const standRing = new THREE.Mesh(standRingGeo, accentMetal);
  standRing.rotation.x = Math.PI / 2;
  standRing.position.y = 0.14;
  standGroup.add(standRing);

  const cushionGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 1.02, 48));
  const cushionMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x202833, roughness: 0.92, metalness: 0.02 })
  );
  const cushion = new THREE.Mesh(cushionGeo, cushionMat);
  cushion.rotation.z = Math.PI / 2;
  cushion.scale.set(1.0, 1.0, 0.68);
  cushion.position.set(0, 0.84, -0.05);
  standGroup.add(cushion);
  root.add(standGroup);
  registerExplodable(standGroup, 0, -0.55, 0);

  // Tilted horology assembly pivot
  const watchHead = new THREE.Group();
  watchHead.position.set(0, 1.08, 0.04);
  watchHead.rotation.x = -0.78; // 45-degree showcase presentation angle
  root.add(watchHead);

  // 1. Caseback (Lathe profile)
  const backPts = [
    new THREE.Vector2(0, -0.26),
    new THREE.Vector2(0.84, -0.26),
    new THREE.Vector2(1.08, -0.18),
    new THREE.Vector2(1.18, -0.05),
    new THREE.Vector2(1.18, 0.02),
  ];
  const caseBackGeo = tracker.trackGeo(new THREE.LatheGeometry(backPts, 64));
  safeComputeTangents(caseBackGeo);
  const caseBack = new THREE.Mesh(caseBackGeo, primaryMetal);
  watchHead.add(caseBack);
  registerExplodable(caseBack, 0, -0.82, 0);

  // 2. Main Case Mid-Ring (extruded bevel silhouette)
  const midPts = [
    new THREE.Vector2(0.98, -0.04),
    new THREE.Vector2(1.24, -0.04),
    new THREE.Vector2(1.28, 0.06),
    new THREE.Vector2(1.28, 0.2),
    new THREE.Vector2(1.2, 0.28),
    new THREE.Vector2(0.98, 0.28),
  ];
  const midCaseGeo = tracker.trackGeo(new THREE.LatheGeometry(midPts, 64));
  safeComputeTangents(midCaseGeo);
  const midCase = new THREE.Mesh(midCaseGeo, primaryMetal);
  watchHead.add(midCase);

  // 3. Contoured Lugs (4 beveled extruded lugs)
  const lugShape = new THREE.Shape();
  lugShape.moveTo(-0.18, 0);
  lugShape.quadraticCurveTo(-0.22, 0.34, -0.13, 0.56);
  lugShape.lineTo(0.13, 0.56);
  lugShape.quadraticCurveTo(0.22, 0.34, 0.18, 0);
  lugShape.closePath();
  const lugGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(lugShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 3,
    })
  );
  safeComputeTangents(lugGeo);
  const lugsGroup = new THREE.Group();
  const lugConfigs: Array<[number, number, number]> = [
    [-0.56, 1.02, 0],
    [0.56, 1.02, 0],
    [-0.56, -1.02, Math.PI],
    [0.56, -1.02, Math.PI],
  ];
  for (const [lx, lz, rotY] of lugConfigs) {
    const lug = new THREE.Mesh(lugGeo, primaryMetal);
    lug.rotation.x = Math.PI / 2;
    lug.rotation.z = rotY;
    lug.position.set(lx, 0.16, lz);
    lugsGroup.add(lug);
  }
  watchHead.add(lugsGroup);

  // 4. Stitched Leather Strap Bands (curved tubes / extruded segments wrapping pedestal)
  const strapGroup = new THREE.Group();
  const strapShape = new THREE.Shape();
  strapShape.moveTo(-0.43, -0.055);
  strapShape.lineTo(0.43, -0.055);
  strapShape.lineTo(0.43, 0.055);
  strapShape.lineTo(-0.43, 0.055);
  strapShape.closePath();
  const strapGeoTop = tracker.trackGeo(
    new THREE.ExtrudeGeometry(strapShape, {
      depth: 1.0,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  const strapTop = new THREE.Mesh(strapGeoTop, leatherMat);
  strapTop.position.set(0, 0.0, -2.08);
  strapTop.rotation.x = 0.28;
  strapGroup.add(strapTop);

  const strapBot = new THREE.Mesh(strapGeoTop, leatherMat);
  strapBot.position.set(0, -0.26, 1.06);
  strapBot.rotation.x = -0.28;
  strapGroup.add(strapBot);

  // Buckle clasp detail
  const buckleGeo = tracker.trackGeo(new THREE.TorusGeometry(0.18, 0.025, 10, 24));
  const buckle = new THREE.Mesh(buckleGeo, accentMetal);
  buckle.scale.set(2.4, 0.9, 1.0);
  buckle.rotation.x = Math.PI / 2 + 0.28;
  buckle.position.set(0, 0.26, -1.96);
  strapGroup.add(buckle);
  watchHead.add(strapGroup);
  registerExplodable(strapGroup, 0, -0.25, -0.35);

  // 5. Fluted Winding Crown & Chronograph Pushers
  const crownGroup = new THREE.Group();
  const crownStemGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 24));
  const crownStem = new THREE.Mesh(crownStemGeo, primaryMetal);
  crownStem.rotation.z = Math.PI / 2;
  crownStem.position.set(1.28, 0.12, 0);
  crownGroup.add(crownStem);

  const crownCapGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.17, 0.16, 0.16, 20));
  const crownCap = new THREE.Mesh(crownCapGeo, accentMetal);
  crownCap.rotation.z = Math.PI / 2;
  crownCap.position.set(1.4, 0.12, 0);
  crownGroup.add(crownCap);

  const pusherGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.075, 0.085, 0.22, 20));
  for (const ang of [-0.46, 0.46]) {
    const pusher = new THREE.Mesh(pusherGeo, accentMetal);
    pusher.rotation.z = Math.PI / 2;
    pusher.rotation.y = -ang;
    pusher.position.set(Math.cos(ang) * 1.33, 0.12, Math.sin(ang) * 1.33);
    crownGroup.add(pusher);
  }
  watchHead.add(crownGroup);
  registerExplodable(crownGroup, 0.52, 0, 0);

  // 6. Sunburst Dial Plate
  const dialGroup = new THREE.Group();
  const dialGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.01, 1.01, 0.04, 64));
  const dialMesh = new THREE.Mesh(dialGeo, dialMat);
  dialMesh.position.y = 0.2;
  dialMesh.rotation.y = -Math.PI / 2;
  dialGroup.add(dialMesh);

  // 7. Instanced Baton Hour Indices (12 elevated faceted markers)
  const markerGeo = tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.035, 0.14));
  const markers = new THREE.InstancedMesh(markerGeo, accentMetal, 12);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const isCardinal = i % 3 === 0;
    dummy.position.set(Math.sin(a) * 0.85, 0.238, -Math.cos(a) * 0.85);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(isCardinal ? 1.45 : 1.0, 1.0, isCardinal ? 1.15 : 0.88);
    dummy.updateMatrix();
    markers.setMatrixAt(i, dummy.matrix);
  }
  markers.instanceMatrix.needsUpdate = true;
  markers.computeBoundingSphere();
  dialGroup.add(markers);
  watchHead.add(dialGroup);
  registerExplodable(dialGroup, 0, 0.28, 0);

  // 8. Animated Open-Heart Tourbillon Gear Assembly at 6 o'clock
  const tourbillonGroup = new THREE.Group();
  tourbillonGroup.position.set(0, 0.255, 0.4);
  const gearShape = new THREE.Shape();
  const teeth = 12;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? 0.18 : 0.145;
    if (i === 0) gearShape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else gearShape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  gearShape.closePath();
  const gearHole = new THREE.Path();
  gearHole.absarc(0, 0, 0.085, 0, Math.PI * 2, true);
  gearShape.holes.push(gearHole);
  const gearGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(gearShape, { depth: 0.025, bevelEnabled: false })
  );
  gearGeo.rotateX(Math.PI / 2);
  const balanceGear = new THREE.Mesh(gearGeo, brassGearMat);
  tourbillonGroup.add(balanceGear);

  const bridgeGeo = tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.022, 0.04));
  const bridge = new THREE.Mesh(bridgeGeo, bluedSteelMat);
  bridge.position.y = 0.022;
  tourbillonGroup.add(bridge);

  const rubyGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.032, 16));
  const rubyMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({ color: 0xe11d48, metalness: 0.1, roughness: 0.12, clearcoat: 1 })
  );
  const rubyJewel = new THREE.Mesh(rubyGeo, rubyMat);
  rubyJewel.position.y = 0.025;
  tourbillonGroup.add(rubyJewel);
  watchHead.add(tourbillonGroup);
  registerExplodable(tourbillonGroup, 0, 0.56, 0);

  // 9. Sweeping Hour / Minute / Seconds Hands
  const handsGroup = new THREE.Group();
  handsGroup.position.y = 0.28;
  const hourHandGeo = tracker.trackGeo(new THREE.BoxGeometry(0.055, 0.018, 0.48));
  hourHandGeo.translate(0, 0, -0.2);
  const hourHand = new THREE.Mesh(hourHandGeo, accentMetal);
  hourHand.rotation.y = 0.85;
  handsGroup.add(hourHand);

  const minHandGeo = tracker.trackGeo(new THREE.BoxGeometry(0.036, 0.018, 0.72));
  minHandGeo.translate(0, 0.022, -0.32);
  const minHand = new THREE.Mesh(minHandGeo, accentMetal);
  minHand.rotation.y = -0.92;
  handsGroup.add(minHand);

  const secHandGeo = tracker.trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.84));
  secHandGeo.translate(0, 0.044, -0.34);
  const secHand = new THREE.Mesh(secHandGeo, bluedSteelMat);
  handsGroup.add(secHand);

  const pinGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.075, 24));
  const pin = new THREE.Mesh(pinGeo, accentMetal);
  pin.position.y = 0.022;
  handsGroup.add(pin);
  watchHead.add(handsGroup);
  registerExplodable(handsGroup, 0, 0.78, 0);

  // 10. Beveled Bezel + Instanced Hex Screws (8 precision bezel fasteners)
  const bezelGroup = new THREE.Group();
  const bezelPts = [
    new THREE.Vector2(1.01, 0.26),
    new THREE.Vector2(1.24, 0.26),
    new THREE.Vector2(1.21, 0.37),
    new THREE.Vector2(1.03, 0.39),
    new THREE.Vector2(1.01, 0.35),
  ];
  const bezelGeo = tracker.trackGeo(new THREE.LatheGeometry(bezelPts, 64));
  safeComputeTangents(bezelGeo);
  const bezelMesh = new THREE.Mesh(bezelGeo, accentMetal);
  bezelGroup.add(bezelMesh);

  const screwGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 6));
  const screws = new THREE.InstancedMesh(screwGeo, bluedSteelMat, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    dummy.position.set(Math.cos(a) * 1.13, 0.382, Math.sin(a) * 1.13);
    dummy.rotation.set(0, a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    screws.setMatrixAt(i, dummy.matrix);
  }
  screws.instanceMatrix.needsUpdate = true;
  screws.computeBoundingSphere();
  bezelGroup.add(screws);
  watchHead.add(bezelGroup);
  registerExplodable(bezelGroup, 0, 1.08, 0);

  // 11. Domed Sapphire Crystal Glass (proper depthWrite: false & renderOrder)
  const crystalGeo = tracker.trackGeo(
    new THREE.SphereGeometry(1.02, 48, 20, 0, Math.PI * 2, 0, Math.PI * 0.18)
  );
  crystalGeo.scale(1.0, 0.65, 1.0);
  const crystalMesh = new THREE.Mesh(crystalGeo, crystalMat);
  crystalMesh.position.y = -0.22;
  crystalMesh.renderOrder = 5;
  watchHead.add(crystalMesh);
  registerExplodable(crystalMesh, 0, 1.48, 0);

  addShadow(root, true, true);
  crystalMesh.castShadow = false;
  groundBottomCenter(root, 0.025);

  const applyFinish = (next: StudioFinishSpec) => {
    primaryMetal.color.setHex(next.primaryHex);
    primaryMetal.metalness = next.metalness;
    primaryMetal.roughness = next.roughness;
    primaryMetal.anisotropy = next.anisotropy;
    primaryMetal.clearcoat = next.clearcoat;
    accentMetal.color.setHex(next.accentHex);
    dialMat.map = getDialTex(next.dialBgHex, next.dialAccentHex);
    dialMat.needsUpdate = true;
    crystalMat.color.setHex(next.glassTintHex);
    crystalMat.attenuationColor.setHex(next.glassTintHex);
  };

  return {
    id: 'chronograph',
    root,
    explodables,
    primaryMetalMaterials: [primaryMetal],
    accentMetalMaterials: [accentMetal],
    glassMaterials: [crystalMat],
    animatedParts: {
      update: (elapsedSec: number) => {
        secHand.rotation.y = -elapsedSec * 0.9;
        tourbillonGroup.rotation.y = elapsedSec * 1.4;
        minHand.rotation.y = -0.92 - elapsedSec * 0.015;
      },
    },
    applyFinish,
    dispose: tracker.dispose,
  };
}

// ---------------------------------------------------------------------------
// 2. NEXUS CYBER-ROVER (12-part articulated vehicle + rocky plinth)
// ---------------------------------------------------------------------------
function buildCyberRoverModel(
  textures: ProceduralTexturePack,
  finish: StudioFinishSpec,
  isSoftwareGl: boolean
): BuiltStudioModel {
  const tracker = createMaterialTracker();
  const root = new THREE.Group();
  const explodables: ExplodableEntry[] = [];

  const registerExplodable = (obj: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodables.push({
      object: obj,
      basePosition: obj.position.clone(),
      explodeOffset: new THREE.Vector3(ox, oy, oz),
    });
  };

  const hullMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.primaryHex,
      metalness: finish.metalness * 0.85,
      roughness: finish.roughness,
      clearcoat: Math.max(0.45, finish.clearcoat),
      clearcoatRoughness: 0.14,
      normalMap: textures.brushedMetalNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
    })
  );

  const trimMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.accentHex,
      metalness: 0.92,
      roughness: 0.2,
    })
  );

  const darkChassisMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1c222b, roughness: 0.68, metalness: 0.35 })
  );

  const rubberMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      roughness: 0.92,
      metalness: 0.02,
      normalMap: textures.tireTreadNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
    })
  );

  const canopyMat = tracker.trackMat(createGlassMaterial(0x1e293b, isSoftwareGl, 1.52, 0.45));
  const headlightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 2.2 })
  );
  const taillightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfecaca, emissive: 0xef4444, emissiveIntensity: 2.0 })
  );

  // Rocky basalt plinth with InstancedMesh scattered pebbles (bottom-center grounded)
  const plinthGroup = new THREE.Group();
  const plinthGeo = tracker.trackGeo(new THREE.CylinderGeometry(2.85, 3.05, 0.24, 32));
  const plinthMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.94, metalness: 0.05 })
  );
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = 0.12;
  plinthGroup.add(plinth);

  const rockGeo = tracker.trackGeo(new THREE.DodecahedronGeometry(0.11, 0));
  const rockMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.04 })
  );
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 28);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < 28; i++) {
    const a = i * 2.39996;
    const rad = 1.9 + ((i * 19) % 10) * 0.08;
    const s = 0.65 + ((i * 7) % 10) * 0.08;
    dummy.position.set(Math.cos(a) * rad, 0.24 + s * 0.04, Math.sin(a) * rad);
    dummy.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    dummy.scale.set(s * 1.2, s * 0.6, s);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    tint.setHSL(0.58, 0.08, 0.26 + ((i * 13) % 10) * 0.018);
    rocks.setColorAt(i, tint);
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  plinthGroup.add(rocks);
  root.add(plinthGroup);
  registerExplodable(plinthGroup, 0, -0.45, 0);

  const roverY = 0.24;

  // 1. Armored Lower Chassis Frame
  const chassisGeo = tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.34, 3.3));
  const chassis = new THREE.Mesh(chassisGeo, darkChassisMat);
  chassis.position.set(0, roverY + 0.68, 0);
  root.add(chassis);

  // 2. Sculpted Extruded Wedge Body Shell
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-1.85, 0);
  bodyShape.lineTo(-1.92, 0.32);
  bodyShape.lineTo(-1.1, 0.64);
  bodyShape.lineTo(0.45, 0.76);
  bodyShape.lineTo(1.55, 0.46);
  bodyShape.lineTo(1.88, 0.14);
  bodyShape.lineTo(1.75, 0);
  bodyShape.closePath();
  const bodyGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.56,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.06,
      bevelSegments: 3,
    })
  );
  bodyGeo.translate(0, 0, -0.78);
  bodyGeo.rotateY(Math.PI / 2);
  safeComputeTangents(bodyGeo);
  const bodyShell = new THREE.Mesh(bodyGeo, hullMat);
  bodyShell.position.set(0, roverY + 0.78, 0);
  root.add(bodyShell);
  registerExplodable(bodyShell, 0, 0.62, 0);

  // 3. Panoramic Cockpit Glass Canopy
  const canopyGroup = new THREE.Group();
  const canopyGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.84, 1.38, 6));
  canopyGeo.rotateZ(Math.PI / 2);
  canopyGeo.scale(1.0, 0.62, 1.25);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, roverY + 1.48, 0.18);
  canopy.renderOrder = 4;
  canopyGroup.add(canopy);
  root.add(canopyGroup);
  registerExplodable(canopyGroup, 0, 1.25, 0);

  // 4. Headlight & Taillight LED Bars
  const lightsGroup = new THREE.Group();
  const headBarGeo = tracker.trackGeo(new THREE.BoxGeometry(1.42, 0.075, 0.08));
  const headBar = new THREE.Mesh(headBarGeo, headlightMat);
  headBar.position.set(0, roverY + 1.02, 1.92);
  lightsGroup.add(headBar);

  const tailBar = new THREE.Mesh(headBarGeo, taillightMat);
  tailBar.position.set(0, roverY + 1.12, -1.94);
  lightsGroup.add(tailBar);
  root.add(lightsGroup);
  registerExplodable(lightsGroup, 0, 0.62, 0.35);

  // 5. Roof Cargo Rack & Articulated Telemetry Mast
  const mastGroup = new THREE.Group();
  mastGroup.position.set(0.32, roverY + 1.54, -0.78);
  const mastPoleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.06, 0.88, 16));
  const mastPole = new THREE.Mesh(mastPoleGeo, trimMat);
  mastPole.position.y = 0.44;
  mastGroup.add(mastPole);

  const sensorHead = new THREE.Group();
  sensorHead.position.y = 0.88;
  const sensorBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.16, 0.2));
  sensorHead.add(new THREE.Mesh(sensorBoxGeo, hullMat));
  const lensGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 20));
  lensGeo.rotateX(Math.PI / 2);
  const lens = new THREE.Mesh(lensGeo, headlightMat);
  lens.position.set(0.11, 0, 0.12);
  sensorHead.add(lens);
  mastGroup.add(sensorHead);
  root.add(mastGroup);
  registerExplodable(mastGroup, 0, 1.48, -0.2);

  // 6. Six Articulated Wheels + Rocker Suspension Arms
  const wheelsGroup = new THREE.Group();
  const tireGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.36, 32));
  tireGeo.rotateZ(Math.PI / 2);
  safeComputeTangents(tireGeo);
  const rimGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.26, 0.26, 0.39, 12));
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.43, 16));
  hubGeo.rotateZ(Math.PI / 2);
  const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.08, 0.1));

  const wheelMeshes: THREE.Object3D[] = [];
  const zOffsets = [-1.22, 0.0, 1.22];
  for (const side of [-1, 1]) {
    for (const z of zOffsets) {
      const wPivot = new THREE.Group();
      wPivot.position.set(side * 1.18, roverY + 0.46, z);
      wPivot.add(new THREE.Mesh(tireGeo, rubberMat));
      wPivot.add(new THREE.Mesh(rimGeo, trimMat));
      wPivot.add(new THREE.Mesh(hubGeo, darkChassisMat));
      wheelsGroup.add(wPivot);
      wheelMeshes.push(wPivot);

      const arm = new THREE.Mesh(armGeo, trimMat);
      arm.position.set(side * 0.88, roverY + 0.56, z);
      arm.rotation.z = side * -0.28;
      wheelsGroup.add(arm);
    }
  }
  root.add(wheelsGroup);
  registerExplodable(wheelsGroup, 0, -0.1, 0);

  // 7. Rear Cargo Frame Rails (TubeGeometry)
  const railCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, roverY + 1.48, -0.6),
    new THREE.Vector3(-0.62, roverY + 1.56, -1.65),
    new THREE.Vector3(0.62, roverY + 1.56, -1.65),
    new THREE.Vector3(0.62, roverY + 1.48, -0.6),
  ]);
  const railGeo = tracker.trackGeo(new THREE.TubeGeometry(railCurve, 28, 0.035, 10, false));
  const railMesh = new THREE.Mesh(railGeo, trimMat);
  root.add(railMesh);
  registerExplodable(railMesh, 0, 1.05, -0.1);

  addShadow(root, true, true);
  canopy.castShadow = false;
  groundBottomCenter(root, 0.025);

  const applyFinish = (next: StudioFinishSpec) => {
    hullMat.color.setHex(next.primaryHex);
    hullMat.metalness = next.metalness * 0.85;
    hullMat.roughness = next.roughness;
    trimMat.color.setHex(next.accentHex);
  };

  return {
    id: 'rover',
    root,
    explodables,
    primaryMetalMaterials: [hullMat],
    accentMetalMaterials: [trimMat],
    glassMaterials: [canopyMat],
    animatedParts: {
      update: (elapsedSec: number) => {
        sensorHead.rotation.y = Math.sin(elapsedSec * 0.9) * 0.72;
        for (const w of wheelMeshes) {
          w.rotation.x = elapsedSec * 0.65;
        }
      },
    },
    applyFinish,
    dispose: tracker.dispose,
  };
}

// ---------------------------------------------------------------------------
// 3. SOLSTICE PAVILION (11-part cantilevered villa + animated PBR pool)
// ---------------------------------------------------------------------------
function buildPavilionModel(
  textures: ProceduralTexturePack,
  finish: StudioFinishSpec,
  isSoftwareGl: boolean
): BuiltStudioModel {
  const tracker = createMaterialTracker();
  const root = new THREE.Group();
  const explodables: ExplodableEntry[] = [];

  const registerExplodable = (obj: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodables.push({
      object: obj,
      basePosition: obj.position.clone(),
      explodeOffset: new THREE.Vector3(ox, oy, oz),
    });
  };

  const travertineMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.travertineAlbedo,
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const roofMetalMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.primaryHex,
      metalness: finish.metalness * 0.65,
      roughness: Math.max(0.28, finish.roughness + 0.08),
      clearcoat: finish.clearcoat * 0.5,
    })
  );

  const trimMetalMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: finish.accentHex,
      metalness: 0.92,
      roughness: 0.22,
    })
  );

  const cedarMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.woodSlatAlbedo,
      roughness: 0.78,
      metalness: 0.02,
    })
  );

  const glassMat = tracker.trackMat(createGlassMaterial(0xdbeafe, isSoftwareGl, 1.5, 0.34));

  // Water pool surface extended via onBeforeCompile for animated PBR ripples
  const waterTimeUniform = { value: 0 };
  const waterMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.88,
    })
  );
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.z += sin(position.x * 2.6 + uTime * 1.9) * 0.022 + cos(position.y * 3.1 - uTime * 1.4) * 0.018;`
      );
  };

  // 1. Stepped Travertine Base Plinth
  const baseGroup = new THREE.Group();
  const baseSlabGeo = tracker.trackGeo(new THREE.BoxGeometry(7.6, 0.38, 6.2));
  const baseSlab = new THREE.Mesh(baseSlabGeo, travertineMat);
  baseSlab.position.y = 0.19;
  baseGroup.add(baseSlab);

  const upperStepGeo = tracker.trackGeo(new THREE.BoxGeometry(5.6, 0.22, 4.6));
  const upperStep = new THREE.Mesh(upperStepGeo, travertineMat);
  upperStep.position.set(-0.55, 0.49, -0.45);
  baseGroup.add(upperStep);

  // 2. Animated Reflecting Pool
  const poolBorderGeo = tracker.trackGeo(new THREE.BoxGeometry(3.2, 0.14, 2.3));
  const poolBorder = new THREE.Mesh(poolBorderGeo, travertineMat);
  poolBorder.position.set(1.75, 0.41, 1.55);
  baseGroup.add(poolBorder);

  const poolWaterGeo = tracker.trackGeo(new THREE.PlaneGeometry(2.96, 2.06, 36, 24));
  const poolWater = new THREE.Mesh(poolWaterGeo, waterMat);
  poolWater.rotation.x = -Math.PI / 2;
  poolWater.position.set(1.75, 0.49, 1.55);
  baseGroup.add(poolWater);
  root.add(baseGroup);

  // 3. Interior Core & Curtain-Wall Glazing
  const coreGroup = new THREE.Group();
  const coreWallGeo = tracker.trackGeo(new THREE.BoxGeometry(2.8, 2.1, 2.6));
  const coreWall = new THREE.Mesh(coreWallGeo, travertineMat);
  coreWall.position.set(-1.35, 1.65, -0.65);
  coreGroup.add(coreWall);

  const warmGlowGeo = tracker.trackGeo(new THREE.BoxGeometry(2.5, 1.8, 2.3));
  const warmGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.9,
    })
  );
  const warmInterior = new THREE.Mesh(warmGlowGeo, warmGlowMat);
  warmInterior.position.set(0.9, 1.58, -0.65);
  coreGroup.add(warmInterior);

  const glassWallGeo = tracker.trackGeo(new THREE.BoxGeometry(3.05, 2.05, 2.95));
  const glassWall = new THREE.Mesh(glassWallGeo, glassMat);
  glassWall.position.set(0.95, 1.64, -0.65);
  glassWall.renderOrder = 4;
  coreGroup.add(glassWall);

  // 4. Instanced Cedar Facade Slats
  const slatGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 2.12, 0.16));
  const slats = new THREE.InstancedMesh(slatGeo, cedarMat, 14);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-2.65 + i * 0.22, 1.66, 0.85);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    slats.setMatrixAt(i, dummy.matrix);
  }
  slats.instanceMatrix.needsUpdate = true;
  slats.computeBoundingSphere();
  coreGroup.add(slats);

  // Structural steel columns
  const colGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 2.15, 20));
  for (const [cx, cz] of [
    [2.45, 0.72],
    [2.45, -1.95],
    [-2.85, 0.72],
  ]) {
    const col = new THREE.Mesh(colGeo, trimMetalMat);
    col.position.set(cx, 1.66, cz);
    coreGroup.add(col);
  }
  root.add(coreGroup);
  registerExplodable(coreGroup, 0, 0.55, 0);

  // 5. Cantilevered Upper Roof Slab & Soffit Ribs
  const roofGroup = new THREE.Group();
  const mainRoofGeo = tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.34, 4.4));
  const mainRoof = new THREE.Mesh(mainRoofGeo, roofMetalMat);
  mainRoof.position.set(0.35, 2.86, -0.32);
  roofGroup.add(mainRoof);

  const canopyEdgeGeo = tracker.trackGeo(new THREE.BoxGeometry(7.32, 0.08, 4.52));
  const canopyEdge = new THREE.Mesh(canopyEdgeGeo, trimMetalMat);
  canopyEdge.position.set(0.35, 3.04, -0.32);
  roofGroup.add(canopyEdge);

  const skylightGeo = tracker.trackGeo(new THREE.BoxGeometry(2.6, 0.14, 1.4));
  const skylight = new THREE.Mesh(skylightGeo, glassMat);
  skylight.position.set(0.85, 3.12, -0.5);
  skylight.renderOrder = 5;
  roofGroup.add(skylight);
  root.add(roofGroup);
  registerExplodable(roofGroup, 0, 1.45, 0);

  // 6. Sculptural Cypress Trees (Composite trunk + InstancedMesh tinted foliage clusters)
  const treeGroup = new THREE.Group();
  const trunkGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.11, 0.85, 12));
  const trunkMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0x523928, roughness: 0.92, metalness: 0.0 })
  );
  const leafGeo = tracker.trackGeo(new THREE.ConeGeometry(0.36, 0.9, 10));
  const leafMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 })
  );
  const treePositions: Array<[number, number, number]> = [
    [-3.15, 0.38, 1.85],
    [-2.45, 0.38, 2.35],
    [3.15, 0.38, -2.15],
  ];
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, treePositions.length * 4);
  const leafTint = new THREE.Color();
  let idx = 0;
  for (const [tx, ty, tz] of treePositions) {
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.set(tx, ty + 0.42, tz);
    treeGroup.add(trunk);
    for (let layer = 0; layer < 4; layer++) {
      const s = 1.0 - layer * 0.19;
      dummy.position.set(tx, ty + 0.95 + layer * 0.42, tz);
      dummy.rotation.set(0, layer * 0.8, 0);
      dummy.scale.set(s, s * 1.15, s);
      dummy.updateMatrix();
      leaves.setMatrixAt(idx, dummy.matrix);
      leafTint.setHSL(0.36 + (idx % 3) * 0.02, 0.34, 0.24 + layer * 0.035);
      leaves.setColorAt(idx, leafTint);
      idx++;
    }
  }
  leaves.instanceMatrix.needsUpdate = true;
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  leaves.computeBoundingSphere();
  treeGroup.add(leaves);
  root.add(treeGroup);

  addShadow(root, true, true);
  glassWall.castShadow = false;
  skylight.castShadow = false;
  poolWater.castShadow = false;
  groundBottomCenter(root, 0.025);

  const applyFinish = (next: StudioFinishSpec) => {
    roofMetalMat.color.setHex(next.primaryHex);
    roofMetalMat.metalness = next.metalness * 0.65;
    roofMetalMat.roughness = Math.max(0.28, next.roughness + 0.08);
    trimMetalMat.color.setHex(next.accentHex);
  };

  return {
    id: 'pavilion',
    root,
    explodables,
    primaryMetalMaterials: [roofMetalMat],
    accentMetalMaterials: [trimMetalMat],
    glassMaterials: [glassMat],
    animatedParts: {
      update: (elapsedSec: number) => {
        waterTimeUniform.value = elapsedSec;
      },
    },
    applyFinish,
    dispose: tracker.dispose,
  };
}

export function buildStudioModel(
  modelId: StudioModelId,
  textures: ProceduralTexturePack,
  finish: StudioFinishSpec,
  isSoftwareGl: boolean
): BuiltStudioModel {
  switch (modelId) {
    case 'rover':
      return buildCyberRoverModel(textures, finish, isSoftwareGl);
    case 'pavilion':
      return buildPavilionModel(textures, finish, isSoftwareGl);
    case 'chronograph':
    default:
      return buildChronographModel(textures, finish, isSoftwareGl);
  }
}
