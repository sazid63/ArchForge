import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { useEffect, useRef, useState } from 'react';
import { FINISH_PALETTES } from '../cad/presets';
import { CameraPreset, GeneratedBuilding, LightingPreset, WallSegment } from '../cad/types';

export interface BuildingViewportProps {
  building: GeneratedBuilding;
  explodeAmount: number; // 0 to 1
  cutawayMode: boolean;
  showWireframe: boolean;
  lighting: LightingPreset;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
}

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();

// Pre-allocated scratch helpers (zero GC inside frame loop)
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();

function createArchitecturalNoiseTexture(
  baseHex: string,
  stripeMode: 'plaster' | 'wood' | 'roof' | 'concrete' | 'grass',
  maxAniso: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  if (stripeMode === 'plaster') {
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const alpha = 0.02 + Math.random() * 0.035;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (stripeMode === 'wood') {
    const plankCount = 8;
    const ph = size / plankCount;
    for (let i = 0; i < plankCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.035)';
      ctx.fillRect(0, i * ph, size, ph - 1);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, i * ph, size, 1.5);
    }
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = 'rgba(60,35,15,0.05)';
      ctx.fillRect(0, Math.random() * size, size, 1);
    }
  } else if (stripeMode === 'roof') {
    const seamCount = 12;
    const sw = size / seamCount;
    for (let i = 0; i < seamCount; i++) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(i * sw, 0, 2, size);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(i * sw + 2, 0, 1.5, size);
    }
  } else if (stripeMode === 'concrete') {
    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(x, y, 3, 2);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const p = (i * size) / 4;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  } else if (stripeMode === 'grass') {
    for (let i = 0; i < 2200; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(30,52,32,0.045)';
      ctx.fillRect(x, y, 2, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  return tex;
}

function makeSolidGeo(
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  z1: number,
  z2: number
): THREE.Mesh {
  const w = Math.max(0.01, Math.abs(x2 - x1));
  const h = Math.max(0.01, Math.abs(y2 - y1));
  const d = Math.max(0.01, Math.abs(z2 - z1));
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo);
  mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  return mesh;
}

function addArchitecturalEdgeLines(group: THREE.Group, targetMesh: THREE.Mesh, color = 0x1e293b): void {
  const edges = new THREE.EdgesGeometry(targetMesh.geometry, 24);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 })
  );
  line.position.copy(targetMesh.position);
  line.rotation.copy(targetMesh.rotation);
  line.userData.isCadLine = true;
  group.add(line);
}

function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => {
        if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
        m.dispose();
      });
    } else if (mat) {
      if ('map' in mat && mat.map instanceof THREE.Texture) mat.map.dispose();
      mat.dispose();
    }
  });
}

function buildWallGroup(
  wall: WallSegment,
  mats: {
    extWall: THREE.MeshStandardMaterial;
    intWall: THREE.MeshStandardMaterial;
    frame: THREE.MeshStandardMaterial;
    glass: THREE.MeshPhysicalMaterial;
    door: THREE.MeshStandardMaterial;
    hardware: THREE.MeshStandardMaterial;
    sill: THREE.MeshStandardMaterial;
  },
  showWireframe: boolean
): THREE.Group {
  const group = new THREE.Group();
  const wallMat = wall.kind === 'interior' ? mats.intWall : mats.extWall;
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const isHorizontal = Math.abs(dx) >= Math.abs(dz);
  const dirSign = isHorizontal ? Math.sign(dx) || 1 : Math.sign(dz) || 1;
  const halfT = wall.thicknessM / 2;
  const len = Math.hypot(dx, dz);

  const emitBox = (s0: number, s1: number, y0: number, y1: number, mat: THREE.Material) => {
    if (s1 - s0 < 0.015 || y1 - y0 < 0.015) return;
    let m: THREE.Mesh;
    if (isHorizontal) {
      m = makeSolidGeo(
        wall.x1 + dirSign * s0,
        wall.x1 + dirSign * s1,
        y0,
        y1,
        wall.z1 - halfT,
        wall.z1 + halfT
      );
    } else {
      m = makeSolidGeo(
        wall.x1 - halfT,
        wall.x1 + halfT,
        y0,
        y1,
        wall.z1 + dirSign * s0,
        wall.z1 + dirSign * s1
      );
    }
    m.material = mat;
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = true;
    group.add(m);
    if (showWireframe) addArchitecturalEdgeLines(group, m, 0x1d4ed8);
  };

  const sortedOps = [...wall.openings].sort((a, b) => a.offsetM - b.offsetM);
  let cursor = 0;

  for (const op of sortedOps) {
    const start = Math.max(cursor, op.offsetM - op.widthM / 2);
    const end = Math.min(len, op.offsetM + op.widthM / 2);
    if (end - start < 0.2) continue;

    emitBox(cursor, start, wall.baseY, wall.baseY + wall.heightM, wallMat);
    if (op.sillHeightM > 0.02) {
      emitBox(start, end, wall.baseY, wall.baseY + op.sillHeightM, wallMat);
    }
    const topY = wall.baseY + op.sillHeightM + op.heightM;
    if (wall.baseY + wall.heightM - topY > 0.02) {
      emitBox(start, end, topY, wall.baseY + wall.heightM, wallMat);
    }

    // Build recessed multi-part opening assembly (frames, sill, mullions, glass/door panel)
    const opCenterS = (start + end) / 2;
    const opW = end - start;
    const opH = op.heightM;
    const opY = wall.baseY + op.sillHeightM + opH / 2;

    const opGroup = new THREE.Group();
    if (isHorizontal) {
      opGroup.position.set(wall.x1 + dirSign * opCenterS, opY, wall.z1);
    } else {
      opGroup.position.set(wall.x1, opY, wall.z1 + dirSign * opCenterS);
      opGroup.rotation.y = Math.PI / 2;
    }

    if (op.kind === 'window') {
      const fThick = 0.055;
      const fDepth = wall.thicknessM * 0.85;
      // 4 perimeter frame jambs
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(opW, fThick, fDepth), mats.frame);
      topBar.position.y = opH / 2 - fThick / 2;
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(opW, fThick, fDepth), mats.frame);
      botBar.position.y = -opH / 2 + fThick / 2;
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fThick, opH, fDepth), mats.frame);
      leftBar.position.x = -opW / 2 + fThick / 2;
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fThick, opH, fDepth), mats.frame);
      rightBar.position.x = opW / 2 - fThick / 2;
      // Center vertical mullion
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.036, opH - fThick * 2, fDepth * 0.7), mats.frame);
      // Projecting exterior stone/zinc sill
      const sill = new THREE.Mesh(new THREE.BoxGeometry(opW + 0.09, 0.045, wall.thicknessM + 0.1), mats.sill);
      sill.position.y = -opH / 2 - 0.02;
      // Reflective glass pane
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(opW - fThick * 1.6, opH - fThick * 1.6, 0.02),
        mats.glass
      );
      opGroup.add(topBar, botBar, leftBar, rightBar, mullion, sill, glass);
    } else if (op.kind === 'garage_door') {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(opW - 0.08, opH - 0.04, 0.08),
        mats.sill
      );
      const surroundTop = new THREE.Mesh(
        new THREE.BoxGeometry(opW + 0.1, 0.09, wall.thicknessM + 0.06),
        mats.frame
      );
      surroundTop.position.y = opH / 2 - 0.04;
      opGroup.add(panel, surroundTop);
      // Ribbed horizontal grooves
      const ribs = 4;
      for (let r = 1; r < ribs; r++) {
        const yOff = -opH / 2 + (opH * r) / ribs;
        const seam = new THREE.Mesh(new THREE.BoxGeometry(opW - 0.1, 0.025, 0.1), mats.frame);
        seam.position.y = yOff;
        opGroup.add(seam);
      }
    } else {
      // Entry or interior door with recessed frame and lever handle
      const fThick = 0.06;
      const topJ = new THREE.Mesh(new THREE.BoxGeometry(opW, fThick, wall.thicknessM + 0.02), mats.frame);
      topJ.position.y = opH / 2 - fThick / 2;
      const leftJ = new THREE.Mesh(new THREE.BoxGeometry(fThick, opH, wall.thicknessM + 0.02), mats.frame);
      leftJ.position.x = -opW / 2 + fThick / 2;
      const rightJ = new THREE.Mesh(new THREE.BoxGeometry(fThick, opH, wall.thicknessM + 0.02), mats.frame);
      rightJ.position.x = opW / 2 - fThick / 2;
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(opW - fThick * 2, opH - fThick, 0.06),
        wall.kind === 'interior' ? mats.sill : mats.door
      );
      leaf.position.y = -fThick / 2;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.12), mats.hardware);
      handle.position.set(opW / 2 - 0.2, -0.08, 0.02);
      opGroup.add(topJ, leftJ, rightJ, leaf, handle);

      if (op.id === 'door-main-entry') {
        const lite = new THREE.Mesh(new THREE.BoxGeometry(opW * 0.26, opH * 0.56, 0.075), mats.glass);
        lite.position.set(-opW * 0.16, 0.18, 0);
        opGroup.add(lite);
      }
    }

    group.add(opGroup);
    cursor = end;
  }

  emitBox(cursor, len, wall.baseY, wall.baseY + wall.heightM, wallMat);
  return group;
}

function buildRoofGroup(
  building: GeneratedBuilding,
  roofMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  gableWallMat: THREE.MeshStandardMaterial,
  showWireframe: boolean
): THREE.Group {
  const group = new THREE.Group();
  const { roof, spec } = building;
  const halfW = spec.widthM / 2;
  const halfD = spec.depthM / 2;

  // Build fascia/soffit box cap at eave height
  const eavePlate = new THREE.Mesh(
    new THREE.BoxGeometry(roof.maxX - roof.minX, 0.18, roof.maxZ - roof.minZ),
    trimMat
  );
  eavePlate.position.set(
    (roof.minX + roof.maxX) / 2,
    roof.eaveY - 0.09,
    (roof.minZ + roof.maxZ) / 2
  );
  eavePlate.castShadow = !isSoftwareGl;
  eavePlate.receiveShadow = true;
  group.add(eavePlate);
  if (showWireframe) addArchitecturalEdgeLines(group, eavePlate, 0x0f172a);

  if (spec.roofStyle === 'flat') {
    const pThick = 0.22;
    const pH = roof.parapetHeightM;
    const w = roof.maxX - roof.minX;
    const d = roof.maxZ - roof.minZ;
    const cx = (roof.minX + roof.maxX) / 2;
    const cz = (roof.minZ + roof.maxZ) / 2;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(w - pThick * 2, 0.1, d - pThick * 2), roofMat);
    deck.position.set(cx, roof.eaveY + 0.05, cz);
    deck.receiveShadow = true;
    group.add(deck);

    // 4 parapet walls + coping cap
    const southP = new THREE.Mesh(new THREE.BoxGeometry(w, pH, pThick), trimMat);
    southP.position.set(cx, roof.eaveY + pH / 2, roof.maxZ - pThick / 2);
    const northP = new THREE.Mesh(new THREE.BoxGeometry(w, pH, pThick), trimMat);
    northP.position.set(cx, roof.eaveY + pH / 2, roof.minZ + pThick / 2);
    const westP = new THREE.Mesh(new THREE.BoxGeometry(pThick, pH, d), trimMat);
    westP.position.set(roof.minX + pThick / 2, roof.eaveY + pH / 2, cz);
    const eastP = new THREE.Mesh(new THREE.BoxGeometry(pThick, pH, d), trimMat);
    eastP.position.set(roof.maxX - pThick / 2, roof.eaveY + pH / 2, cz);
    [southP, northP, westP, eastP].forEach((m) => {
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
      group.add(m);
      if (showWireframe) addArchitecturalEdgeLines(group, m, 0x1d4ed8);
    });

    // Architectural rooftop skylight assembly over central stair well
    const skyCurb = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.24, 3.2), trimMat);
    skyCurb.position.set(cx + 0.2, roof.eaveY + 0.22, cz - 0.6);
    const skyGlassMat = new THREE.MeshStandardMaterial({
      color: '#B8D4E8',
      roughness: 0.12,
      metalness: 0.25,
    });
    const skyGlass = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.06, 2.95), skyGlassMat);
    skyGlass.position.set(cx + 0.2, roof.eaveY + 0.35, cz - 0.6);
    const skyMullion = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.07), trimMat);
    skyMullion.position.set(cx + 0.2, roof.eaveY + 0.36, cz - 0.6);
    group.add(skyCurb, skyGlass, skyMullion);
    return group;
  }

  // Sloped planes (gable, hip, shed) built as extruded solid double-sided shells
  for (const plane of roof.planes) {
    const verts = plane.vertices;
    const positions: number[] = [];
    const uvs: number[] = [];
    const pushTri = (
      a: readonly [number, number, number],
      b: readonly [number, number, number],
      c: readonly [number, number, number]
    ) => {
      positions.push(...a, ...b, ...c);
      uvs.push(a[0] * 0.25, a[2] * 0.25, b[0] * 0.25, b[2] * 0.25, c[0] * 0.25, c[2] * 0.25);
    };
    if (verts.length === 4) {
      pushTri(verts[0], verts[1], verts[2]);
      pushTri(verts[0], verts[2], verts[3]);
    } else if (verts.length === 3) {
      pushTri(verts[0], verts[1], verts[2]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, roofMat);
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = true;
    // Slight lift so ridge planes stay above soffit box
    mesh.position.y = 0.04;
    group.add(mesh);
    if (showWireframe) addArchitecturalEdgeLines(group, mesh, 0x1d4ed8);
  }

  // Ridge beam accent
  if (spec.roofStyle === 'gable') {
    const ridgeBeam = new THREE.Mesh(
      new THREE.BoxGeometry(roof.maxX - roof.minX + 0.04, 0.14, 0.18),
      trimMat
    );
    ridgeBeam.position.set(0, roof.ridgeY + 0.04, 0);
    group.add(ridgeBeam);

    // Triangular gable-end infill walls so house is completely sealed
    const shape = new THREE.Shape();
    shape.moveTo(-halfD, 0);
    shape.lineTo(halfD, 0);
    shape.lineTo(0, roof.ridgeY - roof.eaveY + 0.04);
    shape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(shape, { depth: spec.exteriorWallThicknessM, bevelEnabled: false });
    gableGeo.rotateY(Math.PI / 2);

    const westGable = new THREE.Mesh(gableGeo, gableWallMat);
    westGable.position.set(-halfW, roof.eaveY, 0);
    const eastGable = new THREE.Mesh(gableGeo.clone(), gableWallMat);
    eastGable.position.set(halfW - spec.exteriorWallThicknessM, roof.eaveY, 0);
    group.add(westGable, eastGable);
  } else if (spec.roofStyle === 'shed') {
    // Side triangular walls under mono-pitch shed roof
    const shape = new THREE.Shape();
    shape.moveTo(-halfD, 0);
    shape.lineTo(halfD, 0);
    shape.lineTo(halfD, roof.ridgeY - roof.eaveY);
    shape.closePath();
    const shedGeo = new THREE.ExtrudeGeometry(shape, { depth: spec.exteriorWallThicknessM, bevelEnabled: false });
    shedGeo.rotateY(-Math.PI / 2);
    const westSide = new THREE.Mesh(shedGeo, gableWallMat);
    westSide.position.set(-halfW + spec.exteriorWallThicknessM, roof.eaveY, 0);
    const eastSide = new THREE.Mesh(shedGeo.clone(), gableWallMat);
    eastSide.position.set(halfW, roof.eaveY, 0);
    group.add(westSide, eastSide);

    // Rear wall closing tall north side under shed ridge
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(spec.widthM, roof.ridgeY - roof.eaveY, spec.exteriorWallThicknessM),
      gableWallMat
    );
    backWall.position.set(0, roof.eaveY + (roof.ridgeY - roof.eaveY) / 2, -halfD + spec.exteriorWallThicknessM / 2);
    group.add(backWall);
  }

  return group;
}

function createArchitecturalTree(scale: number): THREE.Group {
  const tree = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4738, roughness: 0.92, metalness: 0.0 });
  const leafMatA = new THREE.MeshStandardMaterial({ color: 0x536f50, roughness: 0.85, metalness: 0.0 });
  const leafMatB = new THREE.MeshStandardMaterial({ color: 0x67835f, roughness: 0.82, metalness: 0.0 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 1.9, 8), trunkMat);
  trunk.position.y = 0.95;
  trunk.castShadow = !isSoftwareGl;
  tree.add(trunk);

  // Multi-lobe composite canopy (never single sphere)
  const lobe1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), leafMatA);
  lobe1.position.set(0, 2.75, 0);
  lobe1.scale.set(1.05, 0.92, 1.0);
  const lobe2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.82, 0), leafMatB);
  lobe2.position.set(0.62, 2.38, 0.35);
  const lobe3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.76, 0), leafMatB);
  lobe3.position.set(-0.55, 2.48, -0.32);
  [lobe1, lobe2, lobe3].forEach((m) => {
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = true;
    tree.add(m);
  });

  tree.scale.setScalar(scale);
  return tree;
}

function getCameraTargetForPreset(
  preset: CameraPreset,
  building: GeneratedBuilding
): { pos: THREE.Vector3; look: THREE.Vector3 } {
  const spanX = building.bounds.maxX - building.bounds.minX;
  const spanZ = building.bounds.maxZ - building.bounds.minZ;
  const maxSpan = Math.max(spanX, spanZ, 12);
  const centerX = (building.bounds.minX + building.bounds.maxX) / 2;
  const centerY = building.bounds.maxY * 0.14;
  const centerZ = (building.bounds.minZ + building.bounds.maxZ) / 2 - 0.6;
  const dist = maxSpan * 1.44;

  const look = new THREE.Vector3(centerX, centerY, centerZ);
  switch (preset) {
    case 'front':
      return { pos: new THREE.Vector3(centerX, building.bounds.maxY * 0.45, centerZ + dist * 1.15), look };
    case 'rear':
      return { pos: new THREE.Vector3(centerX, building.bounds.maxY * 0.5, centerZ - dist * 1.15), look };
    case 'east':
      return { pos: new THREE.Vector3(centerX + dist * 1.18, building.bounds.maxY * 0.45, centerZ), look };
    case 'west':
      return { pos: new THREE.Vector3(centerX - dist * 1.18, building.bounds.maxY * 0.45, centerZ), look };
    case 'top':
      return { pos: new THREE.Vector3(centerX, dist * 1.38, centerZ + 0.01), look: new THREE.Vector3(centerX, 0, centerZ) };
    case 'iso':
    default:
      return {
        pos: new THREE.Vector3(centerX + dist * 0.86, building.bounds.maxY * 0.88 + 5.2, centerZ + dist * 0.86),
        look,
      };
  }
}

export function BuildingViewport({
  building,
  explodeAmount,
  cutawayMode,
  showWireframe,
  lighting,
  cameraPreset,
  cameraTrigger,
}: BuildingViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const buildingRootRef = useRef<THREE.Group | null>(null);
  const storyGroupsRef = useRef<THREE.Group[]>([]);
  const roofGroupRef = useRef<THREE.Group | null>(null);
  const lightsRef = useRef<{
    key: THREE.DirectionalLight;
    fill: THREE.HemisphereLight;
    rim: THREE.DirectionalLight;
  } | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const animatingCamRef = useRef(false);
  const currentExplodeRef = useRef(explodeAmount);
  const targetExplodeRef = useRef(explodeAmount);
  const buildingRef = useRef(building);
  buildingRef.current = building;

  // Mount Three.js scene exactly once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 1280;
    const height = container.clientHeight || 720;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f6);
    scene.fog = new THREE.Fog(0xeef2f6, 52, 130);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.2, 260);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    container.appendChild(renderer.domElement);

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    // Studio IBL reflections via RoomEnvironment on all devices
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm/cool 3-point architectural lighting rig
    const key = new THREE.DirectionalLight(0xfff4e0, 1.9);
    key.position.set(22, 32, 18);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.width = 2048;
    key.shadow.mapSize.height = 2048;
    key.shadow.camera.left = -28;
    key.shadow.camera.right = 28;
    key.shadow.camera.top = 28;
    key.shadow.camera.bottom = -28;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 90;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.025;
    scene.add(key);

    const fill = new THREE.HemisphereLight(0xcbe0ff, 0x8d897c, 0.85);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xd9e8ff, 0.55);
    rim.position.set(-20, 16, -18);
    scene.add(rim);
    lightsRef.current = { key, fill, rim };

    // Continuous landscape ground extending to horizon fog
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const grassTex = createArchitecturalNoiseTexture('#DDE3D8', 'grass', maxAniso);
    grassTex.repeat.set(16, 16);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        map: grassTex,
        color: 0xffffff,
        roughness: 0.96,
        metalness: 0.0,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    scene.add(ground);

    // Architectural drafting grid directly above grass (polygonOffset avoids Z-fighting)
    const grid = new THREE.GridHelper(90, 90, 0x94a3b8, 0xcbd5e1);
    grid.position.y = -0.03;
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.35;
    scene.add(grid);

    // Context perimeter landscaping trees
    const treePlacements: Array<[number, number, number]> = [
      [-17.5, -9.5, 1.05],
      [-19.5, -2.5, 0.85],
      [13.5, -10.0, 1.15],
      [15.8, 3.0, 0.9],
      [-5.5, -13.5, 1.2],
      [5.5, -14.2, 0.95],
    ];
    for (const [tx, tz, sc] of treePlacements) {
      const tree = createArchitecturalTree(sc);
      tree.position.set(tx, -0.05, tz);
      scene.add(tree);
    }

    const buildingRoot = new THREE.Group();
    scene.add(buildingRoot);
    buildingRootRef.current = buildingRoot;

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 8;
    controls.maxDistance = 85;
    controlsRef.current = controls;

    // Initial camera pose
    const initial = getCameraTargetForPreset('iso', buildingRef.current);
    camera.position.copy(initial.pos);
    controls.target.copy(initial.look);
    controls.update();

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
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
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;

        // Smooth exponential transitions for camera presets and explode slider
        let stillMoving = false;
        if (animatingCamRef.current) {
          const factor = isSoftwareGl ? 1 : 0.14;
          camera.position.lerp(_targetCamPos, factor);
          controls.target.lerp(_targetLookAt, factor);
          if (
            camera.position.distanceTo(_targetCamPos) < 0.08 &&
            controls.target.distanceTo(_targetLookAt) < 0.05
          ) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLookAt);
            animatingCamRef.current = false;
          } else {
            stillMoving = true;
          }
        }

        const expDiff = targetExplodeRef.current - currentExplodeRef.current;
        if (Math.abs(expDiff) > 0.004) {
          currentExplodeRef.current += expDiff * (isSoftwareGl ? 1 : 0.18);
          const sep = currentExplodeRef.current * 4.2;
          storyGroupsRef.current.forEach((grp, idx) => {
            grp.position.y = idx * sep;
          });
          if (roofGroupRef.current) {
            roofGroupRef.current.position.y = storyGroupsRef.current.length * sep;
          }
          stillMoving = true;
        } else {
          currentExplodeRef.current = targetExplodeRef.current;
          const sep = currentExplodeRef.current * 4.2;
          storyGroupsRef.current.forEach((grp, idx) => {
            grp.position.y = idx * sep;
          });
          if (roofGroupRef.current) {
            roofGroupRef.current.position.y = storyGroupsRef.current.length * sep;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || stillMoving) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;

    controls.addEventListener('start', () => {
      animatingCamRef.current = false;
    });
    controls.addEventListener('change', () => {
      requestRender();
    });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild composite 3D residential building mesh whenever spec/wireframe/cutaway changes
  useEffect(() => {
    const root = buildingRootRef.current;
    const renderer = rendererRef.current;
    if (!root || !renderer) return;

    // Clear previous geometry cleanly
    while (root.children.length > 0) {
      const child = root.children[0];
      root.remove(child);
      disposeObject3D(child);
    }
    storyGroupsRef.current = [];
    roofGroupRef.current = null;

    const palette = FINISH_PALETTES[building.spec.finishId];
    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const extTex = createArchitecturalNoiseTexture(
      palette.exteriorWall,
      building.spec.finishId === 'cedar' ? 'wood' : 'plaster',
      maxAniso
    );
    const roofTex = createArchitecturalNoiseTexture(palette.roofColor, 'roof', maxAniso);
    const concreteTex = createArchitecturalNoiseTexture(palette.foundationColor, 'concrete', maxAniso);
    const woodTex = createArchitecturalNoiseTexture(palette.woodColor, 'wood', maxAniso);

    const mats = {
      extWall: new THREE.MeshStandardMaterial({ map: extTex, color: 0xffffff, roughness: 0.86, metalness: 0.02 }),
      intWall: new THREE.MeshStandardMaterial({ color: palette.interiorWall, roughness: 0.9, metalness: 0.0 }),
      roof: new THREE.MeshStandardMaterial({ map: roofTex, color: 0xffffff, roughness: 0.45, metalness: 0.35, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: palette.trimColor, roughness: 0.48, metalness: 0.32 }),
      foundation: new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xffffff, roughness: 0.9, metalness: 0.0 }),
      wood: new THREE.MeshStandardMaterial({ map: woodTex, color: 0xffffff, roughness: 0.78, metalness: 0.0 }),
      driveway: new THREE.MeshStandardMaterial({ color: '#AEB5BD', roughness: 0.92, metalness: 0.0 }),
      frame: new THREE.MeshStandardMaterial({ color: palette.windowFrameColor, roughness: 0.38, metalness: 0.65 }),
      sill: new THREE.MeshStandardMaterial({ color: palette.exteriorAccent, roughness: 0.7, metalness: 0.08 }),
      door: new THREE.MeshStandardMaterial({ color: palette.doorColor, roughness: 0.52, metalness: 0.12 }),
      hardware: new THREE.MeshStandardMaterial({ color: '#D4D9DF', roughness: 0.22, metalness: 0.92 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: '#CBE3F4',
        roughness: 0.08,
        metalness: 0.05,
        transmission: isSoftwareGl ? 0 : 0.78,
        transparent: true,
        opacity: isSoftwareGl ? 0.52 : 0.92,
        ior: 1.52,
        reflectivity: 0.9,
      }),
    };

    // Soft radial contact shadow beneath building (no harsh rectangular border)
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 256;
    const sctx = shadowCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(128, 128, 28, 128, 128, 122);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.16)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.07)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);

    const shadowPad = new THREE.Mesh(
      new THREE.PlaneGeometry(building.spec.widthM + 14, building.spec.depthM + 14),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    shadowPad.rotation.x = -Math.PI / 2;
    shadowPad.position.set(building.spec.hasGarage ? -1.8 : 0, -0.02, 0.6);
    root.add(shadowPad);

    // 1. Slabs: foundation, porch, garage, driveway
    const baseSlabsGroup = new THREE.Group();
    for (const slab of building.slabs) {
      if (slab.kind === 'floor') continue;
      const mat =
        slab.kind === 'porch'
          ? mats.wood
          : slab.kind === 'driveway'
            ? mats.driveway
            : mats.foundation;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(slab.width, slab.thicknessM, slab.depth),
        mat
      );
      m.position.set(
        slab.x + slab.width / 2,
        slab.baseY + slab.thicknessM / 2,
        slab.z + slab.depth / 2
      );
      m.castShadow = !isSoftwareGl && slab.kind !== 'driveway';
      m.receiveShadow = true;
      baseSlabsGroup.add(m);
      if (showWireframe && slab.kind !== 'driveway') addArchitecturalEdgeLines(baseSlabsGroup, m);
    }

    // Porch canopy, columns & entry steps
    if (building.spec.hasPorch) {
      const porchSlab = building.slabs.find((s) => s.kind === 'porch');
      if (porchSlab) {
        const canopyY = building.stories[0].floorElevationY + Math.min(2.75, building.spec.ceilingHeightM - 0.05);
        const canopy = new THREE.Mesh(
          new THREE.BoxGeometry(porchSlab.width + 0.3, 0.24, porchSlab.depth + 0.25),
          mats.trim
        );
        canopy.position.set(
          porchSlab.x + porchSlab.width / 2,
          canopyY + 0.12,
          porchSlab.z + porchSlab.depth / 2
        );
        canopy.castShadow = !isSoftwareGl;
        baseSlabsGroup.add(canopy);
        if (showWireframe) addArchitecturalEdgeLines(baseSlabsGroup, canopy);

        // Stepped entry stairs grounded down to y = 0
        const stepCount = 3;
        const totalH = porchSlab.baseY + porchSlab.thicknessM;
        for (let i = 0; i < stepCount; i++) {
          const stepH = (totalH / stepCount) * (stepCount - i);
          const step = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, stepH, 0.34),
            mats.foundation
          );
          step.position.set(
            0,
            stepH / 2,
            porchSlab.z + porchSlab.depth + 0.17 + i * 0.34
          );
          step.receiveShadow = true;
          baseSlabsGroup.add(step);
        }
      }

      for (const col of building.porchColumns) {
        const cMesh = new THREE.Mesh(
          new THREE.BoxGeometry(col.widthM, col.heightM, col.widthM),
          mats.wood
        );
        cMesh.position.set(col.x, col.baseY + col.heightM / 2, col.z);
        cMesh.castShadow = !isSoftwareGl;
        baseSlabsGroup.add(cMesh);
      }
    }

    // Garage flat roof fascia cap if garage enabled
    if (building.spec.hasGarage) {
      const gSlab = building.slabs.find((s) => s.kind === 'garage');
      if (gSlab) {
        const gRoofY = 0.18 + Math.min(2.9, building.spec.ceilingHeightM);
        const gRoof = new THREE.Mesh(
          new THREE.BoxGeometry(gSlab.width + 0.35, 0.26, gSlab.depth + 0.35),
          mats.trim
        );
        gRoof.position.set(gSlab.x + gSlab.width / 2, gRoofY + 0.13, gSlab.z + gSlab.depth / 2);
        gRoof.castShadow = !isSoftwareGl;
        gRoof.receiveShadow = true;
        baseSlabsGroup.add(gRoof);
        if (showWireframe) addArchitecturalEdgeLines(baseSlabsGroup, gRoof);
      }
    }
    root.add(baseSlabsGroup);

    // 2. Per-story groups (supports Exploded View + Cutaway interior inspection)
    const visibleStoryCount = cutawayMode ? 1 : building.stories.length;
    building.stories.forEach((story, idx) => {
      if (idx >= visibleStoryCount) return;
      const sg = new THREE.Group();

      // Inter-story slab
      const floorSlab = building.slabs.find((s) => s.kind === 'floor' && s.story === idx);
      if (floorSlab) {
        const sm = new THREE.Mesh(
          new THREE.BoxGeometry(floorSlab.width, floorSlab.thicknessM, floorSlab.depth),
          mats.foundation
        );
        sm.position.set(
          floorSlab.x + floorSlab.width / 2,
          floorSlab.baseY + floorSlab.thicknessM / 2,
          floorSlab.z + floorSlab.depth / 2
        );
        sm.receiveShadow = true;
        sg.add(sm);
      }

      // Subtle room floor color planes (offset +0.02 so zero Z-fighting)
      for (const room of story.rooms) {
        if (room.type === 'garage') continue;
        const floorColor =
          room.type === 'bathroom' ? '#D6DEE3' : room.type === 'kitchen' ? '#DFDAD0' : '#D9C3A8';
        const rFloor = new THREE.Mesh(
          new THREE.PlaneGeometry(room.width - 0.04, room.depth - 0.04),
          new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.78, metalness: 0.0 })
        );
        rFloor.rotation.x = -Math.PI / 2;
        rFloor.position.set(
          room.x + room.width / 2,
          story.floorElevationY + 0.02,
          room.z + room.depth / 2
        );
        rFloor.receiveShadow = true;
        sg.add(rFloor);
      }

      // Walls
      for (const wall of story.walls) {
        if (cutawayMode && wall.kind === 'exterior' && wall.side === 'south') {
          // Lower front south wall in cutaway mode so interiors read unmistakably
          const lowWall = { ...wall, heightM: 0.55, openings: [] };
          sg.add(buildWallGroup(lowWall, mats, showWireframe));
        } else {
          sg.add(buildWallGroup(wall, mats, showWireframe));
        }
      }

      // Interior structural columns
      for (const col of story.columns) {
        const cm = new THREE.Mesh(
          new THREE.BoxGeometry(col.widthM, col.heightM, col.widthM),
          mats.trim
        );
        cm.position.set(col.x, col.baseY + col.heightM / 2, col.z);
        sg.add(cm);
      }

      // Staircase flight
      const stair = building.stairs.find((st) => st.fromStory === idx);
      if (stair) {
        for (let t = 0; t < stair.riserCount; t++) {
          const h = (t + 1) * stair.riserHeightM;
          const tread = new THREE.Mesh(
            new THREE.BoxGeometry(stair.widthM, stair.riserHeightM, stair.treadDepthM),
            mats.wood
          );
          tread.position.set(
            stair.x + stair.widthM / 2,
            story.floorElevationY + h - stair.riserHeightM / 2,
            stair.z + t * stair.treadDepthM + stair.treadDepthM / 2
          );
          sg.add(tread);
        }
      }

      const sep = currentExplodeRef.current * 4.2;
      sg.position.y = idx * sep;
      root.add(sg);
      storyGroupsRef.current.push(sg);
    });

    // 3. Roof shell (hidden during cutaway mode)
    if (!cutawayMode) {
      const rg = buildRoofGroup(building, mats.roof, mats.trim, mats.extWall, showWireframe);
      rg.position.y = storyGroupsRef.current.length * currentExplodeRef.current * 4.2;
      root.add(rg);
      roofGroupRef.current = rg;
    }

    requestRenderRef.current();
  }, [building, cutawayMode, showWireframe]);

  // Smoothly animate explode slider
  useEffect(() => {
    targetExplodeRef.current = explodeAmount;
    requestRenderRef.current();
  }, [explodeAmount]);

  // Lighting mood presets
  useEffect(() => {
    const scene = sceneRef.current;
    const lights = lightsRef.current;
    if (!scene || !lights) return;

    if (lighting === 'golden') {
      scene.background = new THREE.Color(0xf2e3d0);
      scene.fog = new THREE.Fog(0xf2e3d0, 50, 125);
      lights.key.color.set(0xffc98b);
      lights.key.intensity = 2.2;
      lights.key.position.set(28, 13, 22);
      lights.fill.color.set(0xc9d7f5);
      lights.fill.intensity = 0.65;
    } else if (lighting === 'overcast') {
      scene.background = new THREE.Color(0xe1e6ec);
      scene.fog = new THREE.Fog(0xe1e6ec, 48, 120);
      lights.key.color.set(0xf5f7fa);
      lights.key.intensity = 1.2;
      lights.key.position.set(16, 36, 12);
      lights.fill.color.set(0xd7e1eb);
      lights.fill.intensity = 1.15;
    } else {
      scene.background = new THREE.Color(0xeef2f6);
      scene.fog = new THREE.Fog(0xeef2f6, 52, 130);
      lights.key.color.set(0xfff4e0);
      lights.key.intensity = 1.9;
      lights.key.position.set(22, 32, 18);
      lights.fill.color.set(0xcbe0ff);
      lights.fill.intensity = 0.85;
    }
    requestRenderRef.current();
  }, [lighting]);

  // Camera presets smoothly interpolated
  useEffect(() => {
    if (cameraTrigger === 0) return;
    const target = getCameraTargetForPreset(cameraPreset, building);
    _targetCamPos.copy(target.pos);
    _targetLookAt.copy(target.look);
    animatingCamRef.current = true;
    requestRenderRef.current();
  }, [cameraPreset, cameraTrigger, building]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#EEF2F6]">
      <div
        ref={mountRef}
        data-testid="cad-3d-viewport"
        className="h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D residential building CAD viewport"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#EEF2F6] p-6 text-center">
          <div className="max-w-sm rounded-lg border border-[#DDE2E7] bg-white p-6 shadow-sm">
            <h3 className="font-display text-lg font-semibold text-[#111827]">
              3D viewport paused
            </h3>
            <p className="mt-2 text-sm text-[#4B5563]">
              The graphics context was interrupted. Reload the view or inspect the 2D Floorplan and AutoCAD DXF tabs while it recovers.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
