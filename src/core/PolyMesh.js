// PolyMesh: malla poligonal editable (n-gons) — base de todas las operaciones del modelador.
// v: array plano [x,y,z,...]   f: array de caras (arrays de índices de vértice, orden CCW)
// colors: array plano [r,g,b,...] por vértice (opcional)   mask: máscara de escultura por vértice (opcional)
import * as THREE from 'three';

export const EK = 4194304; // multiplicador estable para claves de arista
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class PolyMesh {
  constructor(v = [], f = [], colors = null) {
    this.v = v;
    this.f = f;
    this.colors = colors;
    this.mask = null;
  }

  get nv() { return this.v.length / 3; }

  clone() {
    const m = new PolyMesh(this.v.slice(), this.f.map(f => f.slice()), this.colors ? this.colors.slice() : null);
    if (this.mask) m.mask = this.mask.slice();
    return m;
  }

  // ---------- vértices ----------
  addVert(x, y, z, src = -1) {
    const i = this.v.length / 3;
    this.v.push(x, y, z);
    if (this.colors) {
      if (src >= 0) this.colors.push(this.colors[src * 3], this.colors[src * 3 + 1], this.colors[src * 3 + 2]);
      else this.colors.push(1, 1, 1);
    }
    if (this.mask) this.mask.push(src >= 0 ? this.mask[src] : 0);
    return i;
  }

  // crea un vértice mezcla ponderada de otros (posición + atributos)
  addBlend(ids, ws) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < ids.length; k++) { const i = ids[k] * 3, w = ws[k]; x += this.v[i] * w; y += this.v[i + 1] * w; z += this.v[i + 2] * w; }
    const n = this.v.length / 3;
    this.v.push(x, y, z);
    if (this.colors) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < ids.length; k++) { const i = ids[k] * 3, w = ws[k]; r += this.colors[i] * w; g += this.colors[i + 1] * w; b += this.colors[i + 2] * w; }
      this.colors.push(r, g, b);
    }
    if (this.mask) { let m = 0; for (let k = 0; k < ids.length; k++) m += this.mask[ids[k]] * ws[k]; this.mask.push(m); }
    return n;
  }

  addMid(a, b, t = 0.5) { return this.addBlend([a, b], [1 - t, t]); }

  getV(i, out = new THREE.Vector3()) { return out.set(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]); }
  setV(i, p) { this.v[i * 3] = p.x; this.v[i * 3 + 1] = p.y; this.v[i * 3 + 2] = p.z; }

  ensureColors(r = 1, g = 1, b = 1) {
    if (!this.colors) { this.colors = new Array(this.v.length); for (let i = 0; i < this.v.length; i += 3) { this.colors[i] = r; this.colors[i + 1] = g; this.colors[i + 2] = b; } }
    return this.colors;
  }
  ensureMask() { if (!this.mask) this.mask = new Array(this.nv).fill(0); return this.mask; }

  // ---------- caras ----------
  faceNormal(fi, out = new THREE.Vector3(), normalize = true) {
    // método de Newell (robusto para n-gons)
    const f = this.f[fi], v = this.v; let x = 0, y = 0, z = 0;
    for (let i = 0, n = f.length; i < n; i++) {
      const a = f[i] * 3, b = f[(i + 1) % n] * 3;
      x += (v[a + 1] - v[b + 1]) * (v[a + 2] + v[b + 2]);
      y += (v[a + 2] - v[b + 2]) * (v[a] + v[b]);
      z += (v[a] - v[b]) * (v[a + 1] + v[b + 1]);
    }
    out.set(x, y, z);
    if (normalize) { const l = out.length(); if (l > 1e-12) out.multiplyScalar(1 / l); else out.set(0, 1, 0); }
    return out;
  }

  faceCenter(fi, out = new THREE.Vector3()) {
    const f = this.f[fi], v = this.v; out.set(0, 0, 0);
    for (const i of f) { out.x += v[i * 3]; out.y += v[i * 3 + 1]; out.z += v[i * 3 + 2]; }
    return out.multiplyScalar(1 / f.length);
  }

  faceArea(fi) { return this.faceNormal(fi, _a, false).length() * 0.5; }

  // mapa de aristas: clave numérica -> {a,b,faces:[]}
  edgeMap() {
    const N = EK, m = new Map();
    for (let fi = 0; fi < this.f.length; fi++) {
      const f = this.f[fi];
      for (let i = 0, n = f.length; i < n; i++) {
        const a = f[i], b = f[(i + 1) % n];
        const k = a < b ? a * N + b : b * N + a;
        let e = m.get(k);
        if (!e) { e = { a: Math.min(a, b), b: Math.max(a, b), faces: [] }; m.set(k, e); }
        e.faces.push(fi);
      }
    }
    return m;
  }
  ek(a, b) { return a < b ? a * EK + b : b * EK + a; }
  static ekDecode(k) { return [Math.floor(k / EK), k % EK]; }

  vertFaces() {
    const vf = Array.from({ length: this.nv }, () => []);
    this.f.forEach((f, fi) => { for (const i of f) vf[i].push(fi); });
    return vf;
  }

  vertNeighbors() {
    const nb = Array.from({ length: this.nv }, () => new Set());
    for (const f of this.f) for (let i = 0, n = f.length; i < n; i++) { const a = f[i], b = f[(i + 1) % n]; nb[a].add(b); nb[b].add(a); }
    return nb.map(s => Array.from(s));
  }

  // normales por vértice (ponderadas por área)
  vertexNormals() {
    const nv = this.nv, out = new Float32Array(nv * 3);
    for (let fi = 0; fi < this.f.length; fi++) {
      this.faceNormal(fi, _a, false);
      for (const i of this.f[fi]) { out[i * 3] += _a.x; out[i * 3 + 1] += _a.y; out[i * 3 + 2] += _a.z; }
    }
    for (let i = 0; i < nv; i++) {
      const x = out[i * 3], y = out[i * 3 + 1], z = out[i * 3 + 2]; const l = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
    }
    return out;
  }

  bbox() {
    const b = new THREE.Box3();
    for (let i = 0; i < this.v.length; i += 3) b.expandByPoint(_a.set(this.v[i], this.v[i + 1], this.v[i + 2]));
    return b;
  }

  // triangula una cara -> lista de índices (de vértice) en tríos
  triangulateFace(fi) {
    const f = this.f[fi], n = f.length;
    if (n === 3) return [f[0], f[1], f[2]];
    if (n === 4) {
      const d02 = this.getV(f[0], _a).distanceToSquared(this.getV(f[2], _b));
      const d13 = this.getV(f[1], _a).distanceToSquared(this.getV(f[3], _b));
      return d02 <= d13 ? [f[0], f[1], f[2], f[0], f[2], f[3]] : [f[0], f[1], f[3], f[1], f[2], f[3]];
    }
    // n-gon: proyectar a 2D y usar earcut
    const nrm = this.faceNormal(fi, _c);
    const u = new THREE.Vector3(), w = new THREE.Vector3();
    if (Math.abs(nrm.x) < 0.9) u.set(1, 0, 0); else u.set(0, 1, 0);
    u.cross(nrm).normalize(); w.crossVectors(nrm, u);
    const pts = f.map(i => { this.getV(i, _a); return new THREE.Vector2(_a.dot(u), _a.dot(w)); });
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { tris = null; }
    const out = [];
    if (tris && tris.length === n - 2) {
      // earcut puede invertir el orden: corregir según área
      const rev = THREE.ShapeUtils.isClockWise(pts);
      for (const t of tris) { if (rev) out.push(f[t[0]], f[t[2]], f[t[1]]); else out.push(f[t[0]], f[t[1]], f[t[2]]); }
    } else {
      for (let i = 1; i < n - 1; i++) out.push(f[0], f[i], f[i + 1]);
    }
    return out;
  }

  // ---------- limpieza ----------
  // elimina vértices no usados; devuelve mapa viejo->nuevo (-1 si se elimina)
  compact() {
    const nv = this.nv, used = new Uint8Array(nv);
    for (const f of this.f) for (const i of f) used[i] = 1;
    const map = new Int32Array(nv).fill(-1);
    const v = [], col = this.colors ? [] : null, mask = this.mask ? [] : null;
    let k = 0;
    for (let i = 0; i < nv; i++) if (used[i]) {
      map[i] = k++;
      v.push(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]);
      if (col) col.push(this.colors[i * 3], this.colors[i * 3 + 1], this.colors[i * 3 + 2]);
      if (mask) mask.push(this.mask[i]);
    }
    this.v = v; this.colors = col; this.mask = mask;
    this.f = this.f.map(f => f.map(i => map[i]));
    return map;
  }

  // reasigna índices y elimina caras degeneradas
  remap(map) {
    const out = [];
    for (const f of this.f) {
      const g = [];
      for (const i of f) { const j = map[i]; if (g.length === 0 || g[g.length - 1] !== j) g.push(j); }
      while (g.length > 1 && g[0] === g[g.length - 1]) g.pop();
      if (new Set(g).size >= 3 && g.length >= 3) out.push(g);
    }
    this.f = out;
  }

  // fusionar por distancia; only = Set de vértices candidatos (opcional)
  mergeByDistance(eps = 1e-4, only = null) {
    const nv = this.nv, v = this.v, map = new Int32Array(nv);
    const cell = Math.max(eps, 1e-9), grid = new Map();
    const key = (x, y, z) => x + ',' + y + ',' + z;
    let merged = 0;
    for (let i = 0; i < nv; i++) {
      map[i] = i;
      if (only && !only.has(i)) continue;
      const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      let found = -1;
      for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dz = -1; dz <= 1 && found < 0; dz++) {
        const arr = grid.get(key(cx + dx, cy + dy, cz + dz)); if (!arr) continue;
        for (const j of arr) { if (Math.hypot(v[j * 3] - x, v[j * 3 + 1] - y, v[j * 3 + 2] - z) <= eps) { found = j; break; } }
      }
      if (found >= 0) { map[i] = found; merged++; }
      else { const k = key(cx, cy, cz); let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(i); }
    }
    if (merged) { this.remap(map); this.compact(); }
    return merged;
  }

  // ---------- conversión a geometría de three.js ----------
  // shading: 'flat' | 'smooth' | 'auto' (suavizado automático por ángulo)
  toGeometry(shading = 'flat', autoAngle = 30) {
    const v = this.v, tris = [], triFace = [];
    for (let fi = 0; fi < this.f.length; fi++) {
      const t = this.triangulateFace(fi);
      for (let k = 0; k < t.length; k += 3) { tris.push(t[k], t[k + 1], t[k + 2]); triFace.push(fi); }
    }
    const g = new THREE.BufferGeometry();
    const nf = this.f.length;
    const fn = new Float32Array(nf * 3);
    for (let fi = 0; fi < nf; fi++) { this.faceNormal(fi, _a); fn[fi * 3] = _a.x; fn[fi * 3 + 1] = _a.y; fn[fi * 3 + 2] = _a.z; }

    if (shading === 'smooth') {
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
      g.setIndex(tris.length > 65535 * 3 || this.nv > 65535 ? new THREE.Uint32BufferAttribute(tris, 1) : new THREE.Uint16BufferAttribute(tris, 1));
      g.computeVertexNormals();
      const nrm = g.attributes.normal.array, uv = new Float32Array(this.nv * 2);
      for (let i = 0; i < this.nv; i++) boxUV(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], uv, i * 2);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (this.colors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.colors), 3));
      g.userData.cornerVert = null; // indexado: corner == vértice
    } else {
      const nc = tris.length;
      const pos = new Float32Array(nc * 3), nrm = new Float32Array(nc * 3), uv = new Float32Array(nc * 2);
      const cornerVert = new Int32Array(nc);
      let vf = null, cosA = 0;
      if (shading === 'auto') { vf = this.vertFaces(); cosA = Math.cos(autoAngle * Math.PI / 180); }
      const areas = shading === 'auto' ? new Float32Array(nf) : null;
      if (areas) for (let fi = 0; fi < nf; fi++) areas[fi] = this.faceArea(fi);
      for (let c = 0; c < nc; c++) {
        const vi = tris[c], fi = triFace[(c / 3) | 0];
        cornerVert[c] = vi;
        pos[c * 3] = v[vi * 3]; pos[c * 3 + 1] = v[vi * 3 + 1]; pos[c * 3 + 2] = v[vi * 3 + 2];
        let nx = fn[fi * 3], ny = fn[fi * 3 + 1], nz = fn[fi * 3 + 2];
        if (vf) {
          let sx = 0, sy = 0, sz = 0;
          for (const fj of vf[vi]) {
            const d = fn[fj * 3] * nx + fn[fj * 3 + 1] * ny + fn[fj * 3 + 2] * nz;
            if (d >= cosA) { const w = areas[fj] + 1e-9; sx += fn[fj * 3] * w; sy += fn[fj * 3 + 1] * w; sz += fn[fj * 3 + 2] * w; }
          }
          const l = Math.hypot(sx, sy, sz); if (l > 1e-12) { nx = sx / l; ny = sy / l; nz = sz / l; }
        }
        nrm[c * 3] = nx; nrm[c * 3 + 1] = ny; nrm[c * 3 + 2] = nz;
        boxUV(pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2], fn[fi * 3], fn[fi * 3 + 1], fn[fi * 3 + 2], uv, c * 2);
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (this.colors) {
        const col = new Float32Array(nc * 3);
        for (let c = 0; c < nc; c++) { const vi = cornerVert[c] * 3; col[c * 3] = this.colors[vi]; col[c * 3 + 1] = this.colors[vi + 1]; col[c * 3 + 2] = this.colors[vi + 2]; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      g.userData.cornerVert = cornerVert;
    }
    g.userData.triFace = new Int32Array(triFace);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }

  // ---------- serialización compacta ----------
  serialize() {
    let total = 0; for (const f of this.f) total += f.length;
    const counts = new Uint16Array(this.f.length), idx = new Uint32Array(total);
    let k = 0; this.f.forEach((f, i) => { counts[i] = f.length; for (const j of f) idx[k++] = j; });
    return { v: new Float32Array(this.v), counts, idx, colors: this.colors ? new Float32Array(this.colors) : null, mask: this.mask ? new Float32Array(this.mask) : null };
  }
  static deserialize(d) {
    const f = []; let k = 0;
    const counts = d.counts, idx = d.idx;
    for (let i = 0; i < counts.length; i++) { const n = counts[i]; const a = new Array(n); for (let j = 0; j < n; j++) a[j] = idx[k++]; f.push(a); }
    const m = new PolyMesh(Array.from(d.v), f, d.colors ? Array.from(d.colors) : null);
    if (d.mask) m.mask = Array.from(d.mask);
    return m;
  }
  toJSON() {
    const s = this.serialize();
    return { v: Array.from(s.v, x => Math.round(x * 1e5) / 1e5), f: this.f, colors: this.colors ? Array.from(s.colors, x => Math.round(x * 1000) / 1000) : null };
  }
  static fromJSON(j) { return new PolyMesh(j.v.slice(), j.f.map(f => f.slice()), j.colors ? j.colors.slice() : null); }

  // desde BufferGeometry (fusiona vértices por posición)
  static fromGeometry(geom, weld = 1e-5) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const p = g.attributes.position, col = g.attributes.color;
    const v = [], f = [], colors = col ? [] : null;
    for (let i = 0; i < p.count; i++) {
      v.push(p.getX(i), p.getY(i), p.getZ(i));
      if (colors) colors.push(col.getX(i), col.getY(i), col.getZ(i));
    }
    for (let i = 0; i + 2 < p.count; i += 3) f.push([i, i + 1, i + 2]);
    const m = new PolyMesh(v, f, colors);
    m.mergeByDistance(weld);
    return m;
  }
}

function boxUV(x, y, z, nx, ny, nz, out, o) {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ax >= ay && ax >= az) { out[o] = nx > 0 ? -z : z; out[o + 1] = y; }
  else if (ay >= az) { out[o] = x; out[o + 1] = ny > 0 ? -z : z; }
  else { out[o] = nz > 0 ? x : -x; out[o + 1] = y; }
  out[o] = out[o] * 0.5 + 0.5; out[o + 1] = out[o + 1] * 0.5 + 0.5;
}
