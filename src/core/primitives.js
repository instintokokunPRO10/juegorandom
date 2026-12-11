// Primitivas paramétricas -> PolyMesh
import * as THREE from 'three';
import { PolyMesh } from './PolyMesh.js';
import { catmullClark, recalcNormals, displace } from './ops.js';

const TAU = Math.PI * 2;

export const PRIMITIVES = {
  cube: { label: 'Cubo', params: { size: 2, width: 0, height: 0, depth: 0, subdivisions: 1 } },
  plane: { label: 'Plano', params: { size: 2, subdivisions: 1 } },
  grid: { label: 'Rejilla', params: { size: 2, x: 10, y: 10 } },
  circle: { label: 'Círculo', params: { radius: 1, vertices: 32 } },
  uvsphere: { label: 'Esfera UV', params: { radius: 1, segments: 32, rings: 16 } },
  icosphere: { label: 'Icoesfera', params: { radius: 1, subdivisions: 2 } },
  quadsphere: { label: 'Esfera cuadrada (esculpir)', params: { radius: 1, subdivisions: 3 } },
  cylinder: { label: 'Cilindro', params: { radius: 1, depth: 2, vertices: 32, rings: 1, caps: true } },
  cone: { label: 'Cono', params: { radius1: 1, radius2: 0, depth: 2, vertices: 32, caps: true } },
  torus: { label: 'Toroide', params: { major: 1, minor: 0.25, majorSegments: 48, minorSegments: 12 } },
  capsule: { label: 'Cápsula', params: { radius: 0.5, length: 1, segments: 24, rings: 8 } },
  pyramid: { label: 'Pirámide', params: { size: 2, height: 2 } },
  tube: { label: 'Tubo (por puntos)', params: { points: [[0, 0, 0], [0, 1, 0.3], [0, 2, 0]], radius: 0.2, radiusEnd: -1, segments: 12, steps: 32, caps: true } },
  lathe: { label: 'Torno (perfil)', params: { profile: [[0, 0], [0.6, 0], [0.7, 0.4], [0.4, 1], [0.5, 1.6], [0, 1.6]], segments: 32 } },
  torusknot: { label: 'Nudo toroidal', params: { radius: 1, tube: 0.3, p: 2, q: 3, tubularSegments: 128, radialSegments: 12 } },
  gear: { label: 'Engranaje', params: { radius: 1, teeth: 16, toothDepth: 0.2, depth: 0.4, hole: 0.3 } },
  stairs: { label: 'Escaleras', params: { steps: 8, width: 2, stepHeight: 0.2, stepDepth: 0.3 } },
  rock: { label: 'Roca', params: { radius: 1, detail: 3, roughness: 0.35, seed: 1 } },
};

export function createPrimitive(type, p = {}) {
  const def = PRIMITIVES[type];
  if (!def) throw new Error('Primitiva desconocida: ' + type + '. Disponibles: ' + Object.keys(PRIMITIVES).join(', '));
  const P = { ...def.params, ...p };
  switch (type) {
    case 'cube': return box(P.width || P.size, P.height || P.size, P.depth || P.size, P.subdivisions | 0 || 1);
    case 'plane': return plane(P.size, P.size, P.subdivisions | 0 || 1, P.subdivisions | 0 || 1);
    case 'grid': return plane(P.size, P.size, P.x | 0, P.y | 0);
    case 'circle': return circle(P.radius, P.vertices | 0);
    case 'uvsphere': return uvSphere(P.radius, P.segments | 0, P.rings | 0);
    case 'icosphere': return icoSphere(P.radius, P.subdivisions | 0);
    case 'quadsphere': return quadSphere(P.radius, P.subdivisions | 0);
    case 'cylinder': return cylinder(P.radius, P.radius, P.depth, P.vertices | 0, P.rings | 0 || 1, P.caps);
    case 'cone': return cylinder(P.radius1, P.radius2, P.depth, P.vertices | 0, 1, P.caps);
    case 'torus': return torus(P.major, P.minor, P.majorSegments | 0, P.minorSegments | 0);
    case 'capsule': return capsule(P.radius, P.length, P.segments | 0, P.rings | 0);
    case 'pyramid': return pyramid(P.size, P.height);
    case 'tube': return tube(P.points, P.radius, P.radiusEnd, P.segments | 0, P.steps | 0, P.caps);
    case 'lathe': return lathe(P.profile, P.segments | 0);
    case 'torusknot': return PolyMesh.fromGeometry(new THREE.TorusKnotGeometry(P.radius, P.tube, P.tubularSegments, P.radialSegments, P.p, P.q));
    case 'gear': return gear(P);
    case 'stairs': return stairs(P);
    case 'rock': return rock(P);
  }
}

export function box(w = 2, h = 2, d = 2, s = 1) {
  const m = new PolyMesh();
  // 6 caras como rejillas; después se fusionan los vértices
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const hs = [w / 2, h / 2, d / 2];
  for (const [n, u, v] of faces) {
    const base = m.nv;
    for (let j = 0; j <= s; j++) for (let i = 0; i <= s; i++) {
      const a = (i / s) * 2 - 1, b = (j / s) * 2 - 1;
      const p = [0, 1, 2].map(k => (n[k] + u[k] * a + v[k] * b) * hs[k]);
      m.addVert(p[0], p[1], p[2]);
    }
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const a = base + j * (s + 1) + i;
      m.f.push([a, a + 1, a + s + 2, a + s + 1]);
    }
  }
  m.mergeByDistance(Math.min(w, h, d) / s * 1e-3);
  return m;
}

export function plane(w = 2, d = 2, sx = 1, sz = 1) {
  const m = new PolyMesh();
  for (let j = 0; j <= sz; j++) for (let i = 0; i <= sx; i++) m.addVert((i / sx - 0.5) * w, 0, (j / sz - 0.5) * d);
  for (let j = 0; j < sz; j++) for (let i = 0; i < sx; i++) { const a = j * (sx + 1) + i; m.f.push([a, a + sx + 1, a + sx + 2, a + 1]); }
  return m;
}

export function circle(r = 1, n = 32) {
  const m = new PolyMesh(); const f = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; f.push(m.addVert(Math.cos(a) * r, 0, -Math.sin(a) * r)); }
  m.f.push(f); return m;
}

export function uvSphere(r = 1, seg = 32, rings = 16) {
  const m = new PolyMesh();
  const top = m.addVert(0, r, 0);
  for (let j = 1; j < rings; j++) {
    const phi = (j / rings) * Math.PI;
    for (let i = 0; i < seg; i++) { const th = (i / seg) * TAU; m.addVert(Math.sin(phi) * Math.cos(th) * r, Math.cos(phi) * r, -Math.sin(phi) * Math.sin(th) * r); }
  }
  const bot = m.addVert(0, -r, 0);
  const idx = (j, i) => 1 + (j - 1) * seg + (i % seg);
  for (let i = 0; i < seg; i++) m.f.push([top, idx(1, i), idx(1, i + 1)]);
  for (let j = 1; j < rings - 1; j++) for (let i = 0; i < seg; i++) m.f.push([idx(j, i), idx(j + 1, i), idx(j + 1, i + 1), idx(j, i + 1)]);
  for (let i = 0; i < seg; i++) m.f.push([bot, idx(rings - 1, i + 1), idx(rings - 1, i)]);
  return m;
}

export function icoSphere(r = 1, sub = 2) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const pts = v.map(p => new THREE.Vector3(...p).normalize());
  for (let s = 0; s < sub; s++) {
    const cache = new Map(); const nf = [];
    const mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (cache.has(k)) return cache.get(k); pts.push(pts[a].clone().add(pts[b]).normalize()); cache.set(k, pts.length - 1); return pts.length - 1; };
    for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  const m = new PolyMesh(); pts.forEach(p => m.addVert(p.x * r, p.y * r, p.z * r)); m.f = f; return m;
}

export function quadSphere(r = 1, sub = 3) {
  const m = box(2, 2, 2, 1);
  catmullClark(m, Math.max(0, sub));
  for (let i = 0; i < m.nv; i++) { const p = m.getV(i).normalize().multiplyScalar(r); m.setV(i, p); }
  return m;
}

export function cylinder(r1 = 1, r2 = 1, h = 2, n = 32, rings = 1, caps = true) {
  const m = new PolyMesh();
  const rowsIdx = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, r = r1 + (r2 - r1) * t, y = -h / 2 + h * t; const row = [];
    if (r < 1e-6) { row.push(m.addVert(0, y, 0)); rowsIdx.push(row); continue; }
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; row.push(m.addVert(Math.cos(a) * r, y, -Math.sin(a) * r)); }
    rowsIdx.push(row);
  }
  for (let j = 0; j < rings; j++) {
    const A = rowsIdx[j], B = rowsIdx[j + 1];
    for (let i = 0; i < n; i++) {
      const a0 = A[A.length === 1 ? 0 : i], a1 = A[A.length === 1 ? 0 : (i + 1) % n], b0 = B[B.length === 1 ? 0 : i], b1 = B[B.length === 1 ? 0 : (i + 1) % n];
      if (A.length === 1) m.f.push([a0, a1, b1, b0].filter((x, k, arr) => arr.indexOf(x) === k));
      else if (B.length === 1) m.f.push([a0, a1, b0]);
      else m.f.push([a0, a1, b1, b0]);
    }
  }
  if (caps) {
    const bot = rowsIdx[0], top = rowsIdx[rings];
    if (bot.length > 1) m.f.push(bot.slice().reverse());
    if (top.length > 1) m.f.push(top.slice());
  }
  return m;
}

export function torus(R = 1, r = 0.25, ns = 48, nr = 12) {
  const m = new PolyMesh();
  for (let i = 0; i < ns; i++) {
    const u = (i / ns) * TAU;
    for (let j = 0; j < nr; j++) { const v = (j / nr) * TAU; const rr = R + r * Math.cos(v); m.addVert(Math.cos(u) * rr, r * Math.sin(v), -Math.sin(u) * rr); }
  }
  const id = (i, j) => (i % ns) * nr + (j % nr);
  for (let i = 0; i < ns; i++) for (let j = 0; j < nr; j++) m.f.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  return m;
}

export function capsule(r = 0.5, len = 1, seg = 24, rings = 8) {
  const prof = [];
  for (let i = 0; i <= rings; i++) { const a = -Math.PI / 2 + (i / rings) * Math.PI / 2; prof.push([Math.cos(a) * r, Math.sin(a) * r - len / 2]); }
  for (let i = 0; i <= rings; i++) { const a = (i / rings) * Math.PI / 2; prof.push([Math.cos(a) * r, Math.sin(a) * r + len / 2]); }
  prof[0][0] = 0; prof[prof.length - 1][0] = 0;
  return lathe(prof, seg);
}

export function pyramid(s = 2, h = 2) {
  const m = new PolyMesh(); const a = s / 2;
  m.addVert(-a, 0, -a); m.addVert(a, 0, -a); m.addVert(a, 0, a); m.addVert(-a, 0, a); m.addVert(0, h, 0);
  m.f = [[0, 1, 2, 3], [3, 2, 4], [2, 1, 4], [1, 0, 4], [0, 3, 4]];
  return m;
}

// perfil [[radio, y], ...] girado alrededor de Y
export function lathe(profile, seg = 32) {
  const m = new PolyMesh(); const rows = [];
  for (const [r, y] of profile) {
    if (Math.abs(r) < 1e-6) { rows.push([m.addVert(0, y, 0)]); continue; }
    const row = []; for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU; row.push(m.addVert(Math.cos(a) * r, y, -Math.sin(a) * r)); } rows.push(row);
  }
  for (let j = 0; j < rows.length - 1; j++) {
    const A = rows[j], B = rows[j + 1];
    for (let i = 0; i < seg; i++) {
      const a0 = A[A.length === 1 ? 0 : i], a1 = A[A.length === 1 ? 0 : (i + 1) % seg], b0 = B[B.length === 1 ? 0 : i], b1 = B[B.length === 1 ? 0 : (i + 1) % seg];
      if (A.length === 1 && B.length === 1) continue;
      if (A.length === 1) m.f.push([a0, b1, b0]);
      else if (B.length === 1) m.f.push([a0, a1, b0]);
      else m.f.push([a0, a1, b1, b0]);
    }
  }
  return m;
}

// tubo a lo largo de una curva (Catmull-Rom) con transporte paralelo
export function tube(points, radius = 0.2, radiusEnd = -1, seg = 12, steps = 32, caps = true) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(steps, false);
  const m = new PolyMesh(); const rEnd = radiusEnd < 0 ? radius : radiusEnd;
  const rad = Array.isArray(radius) ? radius : null;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps; const p = curve.getPointAt(t);
    const N = frames.normals[s], B = frames.binormals[s];
    const r = rad ? sampleArr(rad, t) : radius + (rEnd - radius) * t;
    for (let i = 0; i < seg; i++) { const a = (i / seg) * TAU; const c = Math.cos(a), sn = Math.sin(a); m.addVert(p.x + r * (c * N.x + sn * B.x), p.y + r * (c * N.y + sn * B.y), p.z + r * (c * N.z + sn * B.z)); }
  }
  for (let s = 0; s < steps; s++) for (let i = 0; i < seg; i++) { const a = s * seg + i, b = s * seg + (i + 1) % seg; m.f.push([a, b, b + seg, a + seg]); }
  if (caps) { m.f.push(Array.from({ length: seg }, (_, i) => seg - 1 - i)); m.f.push(Array.from({ length: seg }, (_, i) => steps * seg + i)); }
  recalcNormals(m);
  return m;
}
function sampleArr(arr, t) { const x = t * (arr.length - 1); const i = Math.min(arr.length - 2, Math.floor(x)); const f = x - i; return arr[i] * (1 - f) + arr[i + 1] * f; }

export function gear({ radius = 1, teeth = 16, toothDepth = 0.2, depth = 0.4, hole = 0.3 }) {
  const prof = []; const n = teeth * 4;
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; const r = (i % 4 === 1 || i % 4 === 2) ? radius : radius - toothDepth; prof.push([Math.cos(a) * r, -Math.sin(a) * r]); }
  return extrudeOutline(prof, depth, hole > 0 ? hole : 0, 32);
}

// extruye un contorno 2D (x,z) en Y; con agujero circular opcional
export function extrudeOutline(pts, depth = 0.5, hole = 0, holeSeg = 32) {
  const m = new PolyMesh(); const n = pts.length;
  const bot = pts.map(([x, z]) => m.addVert(x, -depth / 2, z));
  const top = pts.map(([x, z]) => m.addVert(x, depth / 2, z));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; m.f.push([bot[i], bot[j], top[j], top[i]]); }
  if (!hole) { m.f.push(bot.slice().reverse()); m.f.push(top.slice()); }
  else {
    // anillos con agujero: puente radial entre contorno y círculo interior remuestreado
    const hb = [], ht = [];
    for (let i = 0; i < n; i++) { const [x, z] = pts[i]; const a = Math.atan2(z, x); hb.push(m.addVert(Math.cos(a) * hole, -depth / 2, Math.sin(a) * hole)); ht.push(m.addVert(Math.cos(a) * hole, depth / 2, Math.sin(a) * hole)); }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.f.push([top[i], top[j], ht[j], ht[i]]);
      m.f.push([bot[j], bot[i], hb[i], hb[j]]);
      m.f.push([hb[j], hb[i], ht[i], ht[j]]);
    }
  }
  recalcNormals(m);
  return m;
}
export function stairs({ steps = 8, width = 2, stepHeight = 0.2, stepDepth = 0.3 }) {
  const prof = [[0, 0]];
  for (let i = 0; i < steps; i++) { prof.push([i * stepDepth, (i + 1) * stepHeight]); prof.push([(i + 1) * stepDepth, (i + 1) * stepHeight]); }
  prof.push([steps * stepDepth, 0]);
  // contorno en plano (z,y) extruido en X
  const m = new PolyMesh(); const n = prof.length;
  const L = prof.map(([z, y]) => m.addVert(-width / 2, y, -z));
  const R = prof.map(([z, y]) => m.addVert(width / 2, y, -z));
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; m.f.push([L[i], L[j], R[j], R[i]]); }
  m.f.push(L.slice()); m.f.push(R.slice().reverse());
  recalcNormals(m);
  return m;
}

export function rock({ radius = 1, detail = 3, roughness = 0.35, seed = 1 }) {
  const m = icoSphere(radius, detail);
  displace(m, roughness * radius, 1.2 / radius, 5, seed);
  // aplanar un poco por debajo
  for (let i = 0; i < m.nv; i++) if (m.v[i * 3 + 1] < -radius * 0.5) m.v[i * 3 + 1] = -radius * 0.5 + (m.v[i * 3 + 1] + radius * 0.5) * 0.3;
  return m;
}
