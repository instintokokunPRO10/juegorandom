// Operaciones de modelado sobre PolyMesh (todas modifican la malla in situ salvo que se indique)
import * as THREE from 'three';
import { PolyMesh } from './PolyMesh.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

const V = () => new THREE.Vector3();

// ------------------------------------------------------------------ extruir caras
// individual=false: región (comparten lados); devuelve {faces, verts, dirs: Map(vert->dir)}
export function extrudeFaces(m, faces, individual = false) {
  faces = Array.from(new Set(faces));
  const groups = individual ? faces.map(f => [f]) : [faces];
  const newVerts = new Set(); const dirs = new Map(); const n = V();
  for (const group of groups) {
    const map = new Map();
    const cnt = new Map();
    for (const fi of group) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) { const k = m.ek(f[i], f[(i + 1) % f.length]); cnt.set(k, (cnt.get(k) || 0) + 1); } }
    const dup = i => { let j = map.get(i); if (j === undefined) { j = m.addVert(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], i); map.set(i, j); newVerts.add(j); } return j; };
    const sides = [];
    for (const fi of group) {
      const f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length];
        if (cnt.get(m.ek(a, b)) === 1) sides.push([a, b]);
      }
    }
    for (const fi of group) {
      m.faceNormal(fi, n);
      m.f[fi] = m.f[fi].map(i => { const j = dup(i); const d = dirs.get(j) || V(); d.add(n); dirs.set(j, d); return j; });
    }
    for (const [a, b] of sides) m.f.push([a, b, map.get(b), map.get(a)]);
  }
  for (const d of dirs.values()) d.normalize();
  return { faces, verts: Array.from(newVerts), dirs };
}

export function moveVerts(m, verts, dirs, dist) {
  for (const i of verts) { const d = dirs.get(i); if (!d) continue; m.v[i * 3] += d.x * dist; m.v[i * 3 + 1] += d.y * dist; m.v[i * 3 + 2] += d.z * dist; }
}

export function extrudeFacesBy(m, faces, dist = 0.5, individual = false) {
  const r = extrudeFaces(m, faces, individual);
  // región: dirección media; individual: normal de cada cara
  if (!individual) {
    const avg = V(); for (const fi of r.faces) avg.add(m.faceNormal(fi, V())); avg.normalize();
    for (const k of r.dirs.keys()) r.dirs.set(k, avg.clone());
  }
  moveVerts(m, r.verts, r.dirs, dist);
  return r;
}

// ------------------------------------------------------------------ extruir aristas (bordes)
export function extrudeEdges(m, edges /* [[a,b],...] */) {
  const map = new Map(), newVerts = [];
  const dup = i => { let j = map.get(i); if (j === undefined) { j = m.addVert(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], i); map.set(i, j); newVerts.push(j); } return j; };
  const em = m.edgeMap();
  const newFaces = [];
  for (let [a, b] of edges) {
    const e = em.get(m.ek(a, b));
    if (e && e.faces.length) {
      const f = m.f[e.faces[0]]; const ia = f.indexOf(a);
      if (f[(ia + 1) % f.length] !== b) [a, b] = [b, a]; // ahora a->b va en el sentido de la cara
    }
    newFaces.push(m.f.length); m.f.push([b, a, dup(a), dup(b)]);
  }
  return { verts: newVerts, faces: newFaces };
}

// ------------------------------------------------------------------ inset
export function insetFaces(m, faces, thickness = 0.1, individual = false, depth = 0) {
  faces = Array.from(new Set(faces));
  const groups = individual ? faces.map(f => [f]) : [faces];
  const inner = new Set();
  const n = V(), a = V(), b = V(), c = V(), d1 = V(), d2 = V();
  for (const group of groups) {
    const cnt = new Map();
    for (const fi of group) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) { const k = m.ek(f[i], f[(i + 1) % f.length]); cnt.set(k, (cnt.get(k) || 0) + 1); } }
    // aristas frontera dirigidas
    const outE = new Map(), inE = new Map(), edgeFace = new Map();
    for (const fi of group) {
      const f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const p = f[i], q = f[(i + 1) % f.length];
        if (cnt.get(m.ek(p, q)) === 1) { outE.set(p, q); inE.set(q, p); edgeFace.set(p + '>' + q, fi); }
      }
    }
    const map = new Map();
    for (const [vtx, next] of outE) {
      const prev = inE.get(vtx); if (prev === undefined) continue;
      m.faceNormal(edgeFace.get(vtx + '>' + next), n);
      m.getV(vtx, a); m.getV(next, b); m.getV(prev, c);
      d1.subVectors(b, a).normalize().cross(n).negate(); // hacia dentro (izquierda de arista saliente)
      const nIn = m.faceNormal(edgeFace.get(prev + '>' + vtx), V());
      d2.subVectors(a, c).normalize().cross(nIn).negate();
      d1.crossVectors(n, b.clone().sub(a).normalize());
      d2.crossVectors(nIn, a.clone().sub(c).normalize());
      const dir = d1.clone().add(d2); if (dir.lengthSq() < 1e-12) dir.copy(d1); dir.normalize();
      const cosv = Math.max(0.2, dir.dot(d1));
      const p = a.clone().addScaledVector(dir, thickness / cosv).addScaledVector(n.clone().add(nIn).normalize(), depth);
      const j = m.addVert(p.x, p.y, p.z, vtx);
      map.set(vtx, j); inner.add(j);
    }
    for (const [p, q] of outE) { if (map.has(p) && map.has(q)) m.f.push([p, q, map.get(q), map.get(p)]); }
    for (const fi of group) m.f[fi] = m.f[fi].map(i => map.has(i) ? map.get(i) : i);
    // desplazar interiores si hay profundidad
    if (depth) {
      const interior = new Set(); for (const fi of group) for (const i of m.f[fi]) if (!inner.has(i)) interior.add(i);
      const avg = V(); for (const fi of group) avg.add(m.faceNormal(fi, V())); avg.normalize();
      for (const i of interior) { m.v[i * 3] += avg.x * depth; m.v[i * 3 + 1] += avg.y * depth; m.v[i * 3 + 2] += avg.z * depth; }
    }
  }
  return { faces, verts: Array.from(inner) };
}

// "Bisel de caras" = inset + extrusión
export function bevelFaces(m, faces, width = 0.1, height = 0.1) {
  insetFaces(m, faces, width, false);
  return extrudeFacesBy(m, faces, height, false);
}

// ------------------------------------------------------------------ bisel de aristas (chaflán)
// Bisela todas las aristas cuyo ángulo diedro supere 'angle' (o las dadas). Implementación por chaflán de vértices/aristas:
// se recortan las caras a 'width' de cada arista marcada y se crean caras puente. Funciona bien en mallas de cuads/hard surface.
export function bevelEdges(m, edgeKeys = null, width = 0.05, angle = 30) {
  const em = m.edgeMap();
  const marked = new Set();
  const cosA = Math.cos(angle * Math.PI / 180);
  const n1 = V(), n2 = V();
  for (const [k, e] of em) {
    if (edgeKeys) { if (edgeKeys.has(k)) marked.add(k); continue; }
    if (e.faces.length === 2) { m.faceNormal(e.faces[0], n1); m.faceNormal(e.faces[1], n2); if (n1.dot(n2) < cosA) marked.add(k); }
  }
  if (!marked.size) return 0;
  // para cada cara, cada esquina con aristas marcadas se desplaza hacia dentro de la cara
  const cornerNew = new Map(); // fi:vi -> nuevo vert
  const a = V(), b = V(), c = V(), p = V();
  const oldF = m.f.map(f => f.slice());
  for (let fi = 0; fi < oldF.length; fi++) {
    const f = oldF[fi], n = f.length; const nf = [];
    for (let i = 0; i < n; i++) {
      const vi = f[i], prev = f[(i - 1 + n) % n], next = f[(i + 1) % n];
      const mPrev = marked.has(m.ek(prev, vi)), mNext = marked.has(m.ek(vi, next));
      if (!mPrev && !mNext) { nf.push(vi); continue; }
      m.getV(vi, a); m.getV(prev, b); m.getV(next, c);
      p.copy(a);
      const toPrev = b.clone().sub(a), toNext = c.clone().sub(a);
      const lp = toPrev.length(), ln = toNext.length();
      // desplazar a lo largo de la arista no marcada (o ambas)
      if (mNext) p.addScaledVector(toPrev.clone().normalize(), Math.min(width, lp * 0.45) * (mPrev ? 1 : 1));
      if (mPrev) p.addScaledVector(toNext.clone().normalize(), Math.min(width, ln * 0.45));
      const j = m.addVert(p.x, p.y, p.z, vi);
      cornerNew.set(fi + ':' + vi, j); nf.push(j);
    }
    m.f[fi] = nf;
  }
  // caras puente para cada arista marcada
  for (const k of marked) {
    const e = em.get(k); if (e.faces.length !== 2) continue;
    const [f0, f1] = e.faces;
    const f = oldF[f0]; const ia = f.indexOf(e.a);
    let A = e.a, B = e.b; if (f[(ia + 1) % f.length] !== e.b) { A = e.b; B = e.a; }
    const a0 = cornerNew.get(f0 + ':' + A) ?? A, b0 = cornerNew.get(f0 + ':' + B) ?? B;
    const a1 = cornerNew.get(f1 + ':' + A) ?? A, b1 = cornerNew.get(f1 + ':' + B) ?? B;
    m.f.push([b0, a0, a1, b1]);
  }
  // caras de esquina en vértices originales: polígono formado por los nuevos vértices alrededor
  const vf = new Map();
  for (const [key, j] of cornerNew) { const [fi, vi] = key.split(':').map(Number); if (!vf.has(vi)) vf.set(vi, []); vf.get(vi).push({ fi, j }); }
  for (const [vi, list] of vf) {
    const uniq = Array.from(new Set(list.map(x => x.j)));
    if (uniq.length < 3) continue;
    // ordenar alrededor de la normal del vértice
    const cen = V(); uniq.forEach(j => cen.add(m.getV(j, V()))); cen.multiplyScalar(1 / uniq.length);
    const nrm = V(); list.forEach(x => nrm.add(m.faceNormal(x.fi, V()))); nrm.normalize();
    const u = V(); m.getV(uniq[0], u).sub(cen).normalize(); const w = V().crossVectors(nrm, u);
    uniq.sort((x, y) => { const px = m.getV(x, V()).sub(cen), py = m.getV(y, V()).sub(cen); return Math.atan2(px.dot(w), px.dot(u)) - Math.atan2(py.dot(w), py.dot(u)); });
    m.f.push(uniq);
  }
  m.mergeByDistance(1e-6);
  m.compact();
  return marked.size;
}

// ------------------------------------------------------------------ subdividir (simple)
export function subdivideFaces(m, faces) {
  const sel = new Set(faces);
  const mids = new Map();
  const mid = (a, b) => { const k = m.ek(a, b); let j = mids.get(k); if (j === undefined) { j = m.addMid(a, b); mids.set(k, j); } return j; };
  const out = [], newFaces = [];
  for (let fi = 0; fi < m.f.length; fi++) {
    const f = m.f[fi];
    if (!sel.has(fi)) { out.push(f); continue; }
    const n = f.length;
    const ms = f.map((a, i) => mid(a, f[(i + 1) % n]));
    if (n === 3) {
      newFaces.push(out.length, out.length + 1, out.length + 2, out.length + 3);
      out.push([f[0], ms[0], ms[2]], [ms[0], f[1], ms[1]], [ms[2], ms[1], f[2]], [ms[0], ms[1], ms[2]]);
    } else {
      const c = m.addBlend(f, f.map(() => 1 / n));
      for (let i = 0; i < n; i++) { newFaces.push(out.length); out.push([f[i], ms[i], c, ms[(i - 1 + n) % n]]); }
    }
  }
  // insertar puntos medios en caras vecinas no seleccionadas (evita grietas)
  const newSet = new Set(newFaces);
  for (let fi = 0; fi < out.length; fi++) {
    if (newSet.has(fi)) continue;
    const f = out[fi], g = [];
    for (let i = 0; i < f.length; i++) { g.push(f[i]); const j = mids.get(m.ek(f[i], f[(i + 1) % f.length])); if (j !== undefined) g.push(j); }
    out[fi] = g;
  }
  m.f = out;
  return { faces: newFaces };
}

// ------------------------------------------------------------------ Catmull-Clark
export function catmullClark(m, levels = 1) {
  for (let l = 0; l < levels; l++) catmullClarkOnce(m);
  return m;
}
function catmullClarkOnce(m) {
  const nv = m.nv, v = m.v, F = m.f, hasC = !!m.colors, hasM = !!m.mask;
  const em = m.edgeMap();
  const out = new PolyMesh([], [], hasC ? [] : null); if (hasM) out.mask = [];
  const attr = (ids, ws) => { // mezcla sobre la malla original
    let x = 0, y = 0, z = 0, r = 0, g = 0, b = 0, mk = 0;
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k], w = ws[k]; x += v[i * 3] * w; y += v[i * 3 + 1] * w; z += v[i * 3 + 2] * w;
      if (hasC) { r += m.colors[i * 3] * w; g += m.colors[i * 3 + 1] * w; b += m.colors[i * 3 + 2] * w; }
      if (hasM) mk += m.mask[i] * w;
    }
    out.v.push(x, y, z); if (hasC) out.colors.push(r, g, b); if (hasM) out.mask.push(mk);
    return out.v.length / 3 - 1;
  };
  // puntos de cara (índices relativos: guardamos posición para cálculos)
  const fp = new Float32Array(F.length * 3);
  for (let fi = 0; fi < F.length; fi++) { const f = F[fi]; let x = 0, y = 0, z = 0; for (const i of f) { x += v[i * 3]; y += v[i * 3 + 1]; z += v[i * 3 + 2]; } fp[fi * 3] = x / f.length; fp[fi * 3 + 1] = y / f.length; fp[fi * 3 + 2] = z / f.length; }
  // vértices nuevos para vértices originales
  const vFaces = Array.from({ length: nv }, () => []), vEdges = Array.from({ length: nv }, () => []);
  F.forEach((f, fi) => f.forEach(i => vFaces[i].push(fi)));
  for (const e of em.values()) { vEdges[e.a].push(e); vEdges[e.b].push(e); }
  const vNew = new Int32Array(nv).fill(-1);
  for (let i = 0; i < nv; i++) {
    const fs = vFaces[i], es = vEdges[i]; if (!fs.length) continue;
    const bnd = es.filter(e => e.faces.length !== 2);
    const P = [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
    let pos;
    if (bnd.length >= 2) {
      const o1 = bnd[0].a === i ? bnd[0].b : bnd[0].a, o2 = bnd[1].a === i ? bnd[1].b : bnd[1].a;
      pos = [0, 1, 2].map(k => 0.75 * P[k] + 0.125 * (v[o1 * 3 + k] + v[o2 * 3 + k]));
      const j = attr([i, o1, o2], [0.75, 0.125, 0.125]); out.v[j * 3] = pos[0]; out.v[j * 3 + 1] = pos[1]; out.v[j * 3 + 2] = pos[2]; vNew[i] = j; continue;
    }
    const n = fs.length;
    const Q = [0, 0, 0]; for (const fi of fs) for (let k = 0; k < 3; k++) Q[k] += fp[fi * 3 + k] / n;
    const R = [0, 0, 0]; for (const e of es) for (let k = 0; k < 3; k++) R[k] += (v[e.a * 3 + k] + v[e.b * 3 + k]) * 0.5 / es.length;
    pos = [0, 1, 2].map(k => (Q[k] + 2 * R[k] + (n - 3) * P[k]) / n);
    const j = attr([i], [1]); out.v[j * 3] = pos[0]; out.v[j * 3 + 1] = pos[1]; out.v[j * 3 + 2] = pos[2]; vNew[i] = j;
  }
  // puntos de arista
  const eNew = new Map();
  for (const [k, e] of em) {
    const j = attr([e.a, e.b], [0.5, 0.5]);
    if (e.faces.length === 2) {
      const [f0, f1] = e.faces;
      for (let c = 0; c < 3; c++) out.v[j * 3 + c] = (v[e.a * 3 + c] + v[e.b * 3 + c] + fp[f0 * 3 + c] + fp[f1 * 3 + c]) / 4;
    }
    eNew.set(k, j);
  }
  // caras
  for (let fi = 0; fi < F.length; fi++) {
    const f = F[fi], n = f.length;
    const c = attr(f, f.map(() => 1 / n));
    const ek = (a, b) => eNew.get(m.ek(a, b));
    for (let i = 0; i < n; i++) {
      const prev = f[(i - 1 + n) % n], cur = f[i], next = f[(i + 1) % n];
      out.f.push([vNew[cur], ek(cur, next), c, ek(prev, cur)]);
    }
  }
  m.v = out.v; m.f = out.f; m.colors = out.colors; m.mask = out.mask;
  m.compact();
}

// ------------------------------------------------------------------ anillos y bucles de aristas
export function edgeRing(m, a, b) {
  const em = m.edgeMap();
  const edges = [[a, b]], faces = new Set(), seenE = new Set([m.ek(a, b)]);
  const e0 = em.get(m.ek(a, b)); if (!e0) return { edges, faces: [], closed: false };
  let closed = false;
  const walk = (startFace) => {
    let ca = a, cb = b, face = startFace;
    while (face !== undefined) {
      if (faces.has(face)) { closed = true; return; }
      const f = m.f[face]; if (f.length !== 4) return;
      faces.add(face);
      const ia = f.indexOf(ca);
      let c, d;
      if (f[(ia + 1) % 4] === cb) { c = f[(ia + 3) % 4]; d = f[(ia + 2) % 4]; } else { c = f[(ia + 1) % 4]; d = f[(ia + 2) % 4]; }
      const k = m.ek(c, d); if (seenE.has(k)) { closed = true; return; }
      seenE.add(k); edges.push([c, d]);
      const e = em.get(k); const prevFace = face; face = e.faces.find(x => x !== prevFace); ca = c; cb = d;
    }
  };
  walk(e0.faces[0]);
  if (!closed && e0.faces[1] !== undefined) walk(e0.faces[1]);
  return { edges, faces: Array.from(faces), closed };
}

export function edgeLoop(m, a, b) {
  const nb = m.vertNeighbors(); const vf = m.vertFaces();
  const loop = [[a, b]]; const seen = new Set([m.ek(a, b)]);
  const go = (prev, cur) => {
    for (let guard = 0; guard < 100000; guard++) {
      if (nb[cur].length !== 4) return;
      const facesPrev = new Set(vf[cur].filter(fi => m.f[fi].includes(prev)));
      const next = nb[cur].find(x => x !== prev && !vf[cur].some(fi => facesPrev.has(fi) && m.f[fi].includes(x)));
      if (next === undefined) return;
      const k = m.ek(cur, next); if (seen.has(k)) return; seen.add(k);
      loop.push([cur, next]); prev = cur; cur = next;
    }
  };
  go(a, b); go(b, a);
  return loop;
}

// ------------------------------------------------------------------ corte en bucle (loop cut)
export function loopCut(m, a, b, cuts = 1) {
  const { edges, faces } = edgeRing(m, a, b);
  const pts = new Map(); // ek -> [verts] ordenados de min a max
  for (const [p, q] of edges) {
    const k = m.ek(p, q); if (pts.has(k)) continue;
    const lo = Math.min(p, q), hi = Math.max(p, q), arr = [];
    for (let i = 1; i <= cuts; i++) arr.push(m.addMid(lo, hi, i / (cuts + 1)));
    pts.set(k, arr);
  }
  const get = (p, q) => { const arr = pts.get(m.ek(p, q)); return p < q ? arr : arr.slice().reverse(); };
  const ringFaces = new Set(faces);
  const out = [];
  const newVerts = []; for (const arr of pts.values()) newVerts.push(...arr);
  for (let fi = 0; fi < m.f.length; fi++) {
    const f = m.f[fi];
    if (ringFaces.has(fi) && f.length === 4) {
      // encontrar qué par de aristas opuestas está en el anillo
      let s = -1;
      for (let i = 0; i < 4; i++) if (pts.has(m.ek(f[i], f[(i + 1) % 4])) && pts.has(m.ek(f[(i + 2) % 4], f[(i + 3) % 4]))) { s = i; break; }
      if (s >= 0) {
        const p0 = f[s], p1 = f[(s + 1) % 4], p2 = f[(s + 2) % 4], p3 = f[(s + 3) % 4];
        const A = [p0, ...get(p0, p1), p1];
        const B = [p3, ...get(p3, p2), p2];
        for (let i = 0; i < A.length - 1; i++) out.push([A[i], A[i + 1], B[i + 1], B[i]]);
        continue;
      }
    }
    // otras caras: insertar puntos en aristas cortadas
    const g = [];
    for (let i = 0; i < f.length; i++) { g.push(f[i]); const k = m.ek(f[i], f[(i + 1) % f.length]); if (pts.has(k)) g.push(...get(f[i], f[(i + 1) % f.length])); }
    out.push(g);
  }
  m.f = out;
  return { verts: newVerts };
}

// ------------------------------------------------------------------ borrar / fusionar / rellenar
export function deleteFaces(m, faces) {
  const s = new Set(faces); m.f = m.f.filter((_, i) => !s.has(i)); m.compact();
}
export function deleteVerts(m, verts) {
  const s = new Set(verts); m.f = m.f.filter(f => !f.some(i => s.has(i))); m.compact();
}
export function deleteEdges(m, edgeKeys) {
  const em = m.edgeMap(); const del = new Set();
  for (const k of edgeKeys) { const e = em.get(k); if (e) e.faces.forEach(f => del.add(f)); }
  deleteFaces(m, Array.from(del));
}
// disolver aristas: une las dos caras adyacentes en una
export function dissolveEdges(m, edgeKeys) {
  for (const k of edgeKeys) {
    const em = m.edgeMap(); const e = em.get(k); if (!e || e.faces.length !== 2) continue;
    const [f0, f1] = e.faces; const A = m.f[f0], B = m.f[f1];
    // rotar A para que termine en a->b, B empiece tras b->a
    const ia = A.indexOf(e.a), ib = A.indexOf(e.b);
    let start = (A[(ia + 1) % A.length] === e.b) ? e.b : e.a; // arista en A va start_prev->start
    const end = start === e.b ? e.a : e.b;
    const s = A.indexOf(start); const ra = []; for (let i = 0; i < A.length; i++) ra.push(A[(s + i) % A.length]); // start ... end
    const t = B.indexOf(end); const rb = []; for (let i = 0; i < B.length; i++) rb.push(B[(t + i) % B.length]); // end ... start
    const merged = ra.concat(rb.slice(1, rb.length - 1));
    m.f[f0] = merged; m.f.splice(f1, 1);
  }
  m.remap(Array.from({ length: m.nv }, (_, i) => i));
}
export function dissolveFaces(m, faces) {
  // une regiones de caras contiguas en n-gons (por aristas interiores)
  const s = new Set(faces); const em = m.edgeMap(); const keys = [];
  for (const [k, e] of em) if (e.faces.length === 2 && s.has(e.faces[0]) && s.has(e.faces[1])) keys.push(k);
  dissolveEdges(m, keys);
}
export function mergeVerts(m, verts, mode = 'center') {
  if (verts.length < 2) return;
  const c = V(); for (const i of verts) c.add(m.getV(i, V())); c.multiplyScalar(1 / verts.length);
  if (mode === 'first') m.getV(verts[0], c); if (mode === 'last') m.getV(verts[verts.length - 1], c);
  const target = verts[0]; const map = Array.from({ length: m.nv }, (_, i) => i);
  for (const i of verts) map[i] = target;
  m.setV(target, c); m.remap(map); m.compact();
}
export function fillVerts(m, verts) {
  if (verts.length < 3) return -1;
  const c = V(); for (const i of verts) c.add(m.getV(i, V())); c.multiplyScalar(1 / verts.length);
  // normal por PCA simple (Newell sobre orden angular provisional)
  const pts = verts.map(i => m.getV(i, V()));
  let n = V();
  for (let i = 0; i < pts.length; i++) n.add(V().subVectors(pts[i], c).cross(V().subVectors(pts[(i + 1) % pts.length], c)));
  if (n.lengthSq() < 1e-12) n.set(0, 1, 0); n.normalize();
  const u = V().subVectors(pts[0], c).normalize(), w = V().crossVectors(n, u);
  const order = verts.map((i, k) => ({ i, a: Math.atan2(V().subVectors(pts[k], c).dot(w), V().subVectors(pts[k], c).dot(u)) })).sort((x, y) => x.a - y.a).map(x => x.i);
  m.f.push(order);
  // orientar consistentemente con vecinos
  const fi = m.f.length - 1; const em = m.edgeMap(); const f = m.f[fi];
  for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length]; const e = em.get(m.ek(a, b));
    if (e && e.faces.length === 2) { const o = m.f[e.faces.find(x => x !== fi)]; const ia = o.indexOf(a); if (o[(ia + 1) % o.length] === b) { f.reverse(); } break; }
  }
  return fi;
}

// puente entre dos bucles de aristas seleccionados (mismo número de vértices)
export function bridgeLoops(m, edges) {
  // agrupar aristas en cadenas conectadas
  const adj = new Map();
  for (const [a, b] of edges) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
  const seen = new Set(), chains = [];
  for (const s of adj.keys()) {
    if (seen.has(s)) continue;
    const comp = []; const st = [s]; seen.add(s);
    while (st.length) { const x = st.pop(); comp.push(x); for (const y of adj.get(x)) if (!seen.has(y)) { seen.add(y); st.push(y); } }
    // ordenar la cadena
    let start = comp.find(x => adj.get(x).length === 1) ?? comp[0];
    const ord = [start]; const used = new Set([start]);
    while (true) { const nx = adj.get(ord[ord.length - 1]).find(y => !used.has(y)); if (nx === undefined) break; ord.push(nx); used.add(nx); }
    chains.push({ ord, closed: comp.every(x => adj.get(x).length === 2) });
  }
  if (chains.length !== 2 || chains[0].ord.length !== chains[1].ord.length) throw new Error('Selecciona dos bucles de aristas con el mismo número de vértices');
  const A = chains[0].ord; let B = chains[1].ord.slice();
  const n = A.length;
  // alinear: elegir rotación/dirección de B que minimiza distancia
  let best = null;
  for (const dir of [1, -1]) {
    const Bd = dir === 1 ? B : B.slice().reverse();
    for (let s = 0; s < (chains[0].closed ? n : 1); s++) {
      let d = 0; for (let i = 0; i < n; i++) d += m.getV(A[i], V()).distanceTo(m.getV(Bd[(i + s) % n], V()));
      if (!best || d < best.d) best = { d, arr: Array.from({ length: n }, (_, i) => Bd[(i + s) % n]) };
    }
  }
  B = best.arr;
  const lim = chains[0].closed ? n : n - 1;
  const start = m.f.length;
  for (let i = 0; i < lim; i++) m.f.push([A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]]);
  // orientación coherente con caras existentes
  recalcNormals(m);
  return Array.from({ length: lim }, (_, i) => start + i);
}

// ------------------------------------------------------------------ normales
export function flipFaces(m, faces = null) {
  const s = faces ? new Set(faces) : null;
  m.f.forEach((f, i) => { if (!s || s.has(i)) f.reverse(); });
}
export function recalcNormals(m) {
  const em = m.edgeMap(); const nf = m.f.length; const vis = new Uint8Array(nf);
  const comps = [];
  for (let s = 0; s < nf; s++) {
    if (vis[s]) continue; vis[s] = 1; const comp = [s]; const q = [s];
    while (q.length) {
      const fi = q.pop(); const f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length]; const e = em.get(m.ek(a, b)); if (!e || e.faces.length !== 2) continue;
        const o = e.faces[0] === fi ? e.faces[1] : e.faces[0]; if (vis[o]) continue;
        const g = m.f[o]; const ia = g.indexOf(a);
        if (g[(ia + 1) % g.length] === b) g.reverse(); // mismo sentido -> invertir
        vis[o] = 1; comp.push(o); q.push(o);
      }
    }
    comps.push(comp);
  }
  // volumen con signo por componente: si negativo, invertir
  const a = V(), b = V(), c = V();
  for (const comp of comps) {
    let vol = 0; const cen = V();
    for (const fi of comp) cen.add(m.faceCenter(fi, V())); cen.multiplyScalar(1 / comp.length);
    for (const fi of comp) {
      const t = m.triangulateFace(fi);
      for (let k = 0; k < t.length; k += 3) { m.getV(t[k], a).sub(cen); m.getV(t[k + 1], b).sub(cen); m.getV(t[k + 2], c).sub(cen); vol += a.dot(b.cross(c)); }
    }
    if (vol < 0) for (const fi of comp) m.f[fi].reverse();
  }
}

export function triangulate(m, faces = null) {
  const s = faces ? new Set(faces) : null; const out = [];
  m.f.forEach((f, fi) => { if (s && !s.has(fi)) { out.push(f); return; } const t = m.triangulateFace(fi); for (let k = 0; k < t.length; k += 3) out.push([t[k], t[k + 1], t[k + 2]]); });
  m.f = out;
}

// tris -> quads (une parejas de triángulos casi coplanares)
export function trisToQuads(m, maxAngle = 40) {
  const em = m.edgeMap(); const used = new Set(); const cos = Math.cos(maxAngle * Math.PI / 180);
  const cand = [];
  for (const [k, e] of em) {
    if (e.faces.length !== 2) continue; const [f0, f1] = e.faces;
    if (m.f[f0].length !== 3 || m.f[f1].length !== 3) continue;
    const d = m.faceNormal(f0, V()).dot(m.faceNormal(f1, V())); if (d < cos) continue;
    const len = m.getV(e.a, V()).distanceTo(m.getV(e.b, V()));
    cand.push({ k, e, score: d + len * 0.01 });
  }
  cand.sort((x, y) => y.score - x.score);
  const keys = [];
  for (const c of cand) { const [f0, f1] = c.e.faces; if (used.has(f0) || used.has(f1)) continue; used.add(f0); used.add(f1); keys.push(c.k); }
  dissolveEdges(m, keys);
}

// ------------------------------------------------------------------ modificadores geométricos
export function mirror(m, axis = 0, eps = 1e-4, bisect = true) {
  const nv0 = m.nv;
  if (bisect) {
    // eliminar caras completamente en el lado negativo
    m.f = m.f.filter(f => !f.every(i => m.v[i * 3 + axis] < -eps));
    m.compact();
  }
  const nv = m.nv; const map = new Int32Array(nv);
  for (let i = 0; i < nv; i++) {
    const p = [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
    if (Math.abs(p[axis]) <= eps) { m.v[i * 3 + axis] = 0; map[i] = i; continue; }
    p[axis] = -p[axis]; map[i] = m.addVert(p[0], p[1], p[2], i);
  }
  const nf = m.f.length;
  for (let fi = 0; fi < nf; fi++) m.f.push(m.f[fi].map(i => map[i]).reverse());
  return m;
}

export function solidify(m, thickness = 0.1, offset = -1) {
  const vn = m.vertexNormals(); const nv = m.nv;
  const em = m.edgeMap();
  const inner = new Int32Array(nv);
  const t0 = thickness * (offset + 1) / 2, t1 = thickness * (offset - 1) / 2; // offset -1: hacia dentro
  for (let i = 0; i < nv; i++) {
    const x = m.v[i * 3], y = m.v[i * 3 + 1], z = m.v[i * 3 + 2];
    inner[i] = m.addVert(x + vn[i * 3] * t1, y + vn[i * 3 + 1] * t1, z + vn[i * 3 + 2] * t1, i);
    m.v[i * 3] = x + vn[i * 3] * t0; m.v[i * 3 + 1] = y + vn[i * 3 + 1] * t0; m.v[i * 3 + 2] = z + vn[i * 3 + 2] * t0;
  }
  const nf = m.f.length;
  for (let fi = 0; fi < nf; fi++) m.f.push(m.f[fi].map(i => inner[i]).reverse());
  for (const e of em.values()) {
    if (e.faces.length !== 1) continue;
    const f = m.f[e.faces[0]]; const ia = f.indexOf(e.a);
    let a = e.a, b = e.b; if (f[(ia + 1) % f.length] !== e.b) [a, b] = [b, a];
    m.f.push([b, a, inner[a], inner[b]]);
  }
  return m;
}

export function arrayMod(m, count = 3, offset = [2, 0, 0], merge = false) {
  const base = m.clone();
  for (let c = 1; c < count; c++) {
    const o = m.nv;
    for (let i = 0; i < base.nv; i++) m.addVert(base.v[i * 3] + offset[0] * c, base.v[i * 3 + 1] + offset[1] * c, base.v[i * 3 + 2] + offset[2] * c, -1);
    if (m.colors && base.colors) for (let i = 0; i < base.nv * 3; i++) m.colors[o * 3 + i] = base.colors[i];
    for (const f of base.f) m.f.push(f.map(i => i + o));
  }
  if (merge) m.mergeByDistance(1e-4);
  return m;
}

export function radialArray(m, count = 6, axis = 1, merge = false) {
  const base = m.clone(); const ax = new THREE.Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
  const p = V();
  for (let c = 1; c < count; c++) {
    const q = new THREE.Quaternion().setFromAxisAngle(ax, (Math.PI * 2 * c) / count);
    const o = m.nv;
    for (let i = 0; i < base.nv; i++) { base.getV(i, p).applyQuaternion(q); m.addVert(p.x, p.y, p.z, -1); }
    if (m.colors && base.colors) for (let i = 0; i < base.nv * 3; i++) m.colors[o * 3 + i] = base.colors[i];
    for (const f of base.f) m.f.push(f.map(i => i + o));
  }
  if (merge) m.mergeByDistance(1e-4);
  return m;
}

export function smoothVerts(m, verts = null, factor = 0.5, iterations = 1, preserveBoundary = true) {
  const nb = m.vertNeighbors(); const set = verts ? new Set(verts) : null;
  let bnd = null;
  if (preserveBoundary) { bnd = new Set(); for (const e of m.edgeMap().values()) if (e.faces.length === 1) { bnd.add(e.a); bnd.add(e.b); } }
  for (let it = 0; it < iterations; it++) {
    const nvv = m.v.slice();
    for (let i = 0; i < m.nv; i++) {
      if (set && !set.has(i)) continue; if (bnd && bnd.has(i)) continue;
      const n = nb[i]; if (!n.length) continue;
      let x = 0, y = 0, z = 0; for (const j of n) { x += m.v[j * 3]; y += m.v[j * 3 + 1]; z += m.v[j * 3 + 2]; }
      x /= n.length; y /= n.length; z /= n.length;
      nvv[i * 3] += (x - m.v[i * 3]) * factor; nvv[i * 3 + 1] += (y - m.v[i * 3 + 1]) * factor; nvv[i * 3 + 2] += (z - m.v[i * 3 + 2]) * factor;
    }
    m.v = nvv;
  }
  return m;
}

// ---------- ruido (Perlin mejorado) ----------
const perm = new Uint8Array(512);
(function seed(s = 1337) { const p = Array.from({ length: 256 }, (_, i) => i); let r = s; for (let i = 255; i > 0; i--) { r = (r * 16807) % 2147483647; const j = r % (i + 1); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; })();
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
function grad(h, x, y, z) { const u = (h & 15) < 8 ? x : y, v = (h & 15) < 4 ? y : ((h & 15) === 12 || (h & 15) === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); }
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z, B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
  return lerp(lerp(lerp(grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z), u), lerp(grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1), u), lerp(grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1), u), v), w);
}
export function fbm(x, y, z, oct = 4) { let a = 0.5, f = 1, s = 0; for (let i = 0; i < oct; i++) { s += a * noise3(x * f, y * f, z * f); a *= 0.5; f *= 2; } return s; }

export function displace(m, strength = 0.2, scale = 2, octaves = 4, seed = 0) {
  const vn = m.vertexNormals();
  for (let i = 0; i < m.nv; i++) {
    const x = m.v[i * 3], y = m.v[i * 3 + 1], z = m.v[i * 3 + 2];
    const d = fbm(x * scale + seed * 17.1, y * scale + seed * 3.7, z * scale - seed * 9.3, octaves) * strength;
    m.v[i * 3] += vn[i * 3] * d; m.v[i * 3 + 1] += vn[i * 3 + 1] * d; m.v[i * 3 + 2] += vn[i * 3 + 2] * d;
  }
  return m;
}

// deformaciones simples (eje 0=x 1=y 2=z)
export function twist(m, angleDeg = 90, axis = 1) {
  const b = m.bbox(); const lo = b.min.getComponent(axis), hi = b.max.getComponent(axis), len = (hi - lo) || 1;
  const [i1, i2] = [0, 1, 2].filter(k => k !== axis);
  for (let i = 0; i < m.nv; i++) {
    const t = (m.v[i * 3 + axis] - lo) / len; const a = t * angleDeg * Math.PI / 180;
    const p = m.v[i * 3 + i1], q = m.v[i * 3 + i2];
    m.v[i * 3 + i1] = p * Math.cos(a) - q * Math.sin(a); m.v[i * 3 + i2] = p * Math.sin(a) + q * Math.cos(a);
  }
  return m;
}
export function taper(m, factor = 0.5, axis = 1) {
  const b = m.bbox(); const lo = b.min.getComponent(axis), hi = b.max.getComponent(axis), len = (hi - lo) || 1;
  for (let i = 0; i < m.nv; i++) {
    const t = (m.v[i * 3 + axis] - lo) / len; const s = 1 + (factor - 1) * t;
    for (let k = 0; k < 3; k++) if (k !== axis) m.v[i * 3 + k] *= s;
  }
  return m;
}
export function bend(m, angleDeg = 90, axis = 0) {
  // dobla a lo largo de 'axis' alrededor de Z (o X si axis es z)
  const ang = angleDeg * Math.PI / 180; if (Math.abs(ang) < 1e-6) return m;
  const b = m.bbox(); const lo = b.min.getComponent(axis), hi = b.max.getComponent(axis), len = (hi - lo) || 1;
  const up = axis === 1 ? 2 : 1; // dirección hacia la que se dobla
  const R = len / ang;
  for (let i = 0; i < m.nv; i++) {
    const s = m.v[i * 3 + axis] - lo; const h = m.v[i * 3 + up];
    const th = (s / len) * ang; const r = R - h;
    m.v[i * 3 + axis] = lo + Math.sin(th) * r; m.v[i * 3 + up] = R - Math.cos(th) * r;
  }
  return m;
}

export function randomizeVerts(m, verts = null, amount = 0.05, seed = 1) {
  let s = seed * 9301 + 49297; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - 0.5; };
  const list = verts || Array.from({ length: m.nv }, (_, i) => i);
  for (const i of list) { m.v[i * 3] += rnd() * amount * 2; m.v[i * 3 + 1] += rnd() * amount * 2; m.v[i * 3 + 2] += rnd() * amount * 2; }
}

export function toSphere(m, verts = null, factor = 1) {
  const list = verts || Array.from({ length: m.nv }, (_, i) => i);
  const c = V(); for (const i of list) c.add(m.getV(i, V())); c.multiplyScalar(1 / list.length);
  let r = 0; for (const i of list) r += m.getV(i, V()).distanceTo(c); r /= list.length;
  const p = V();
  for (const i of list) { m.getV(i, p); const q = p.clone().sub(c).setLength(r).add(c); p.lerp(q, factor); m.setV(i, p); }
}

// ------------------------------------------------------------------ booleanas (CSG)
const csgEval = new Evaluator();
csgEval.attributes = ['position', 'normal'];
csgEval.useGroups = false;
// a, b: {mesh: PolyMesh, matrix: Matrix4 (mundo)}; devuelve PolyMesh en espacio local de a
export function booleanOp(a, b, op = 'difference') {
  const ga = toCSGGeom(a.mesh), gb = toCSGGeom(b.mesh);
  const ba = new Brush(ga), bb = new Brush(gb);
  a.matrix.decompose(ba.position, ba.quaternion, ba.scale); ba.updateMatrixWorld(true);
  b.matrix.decompose(bb.position, bb.quaternion, bb.scale); bb.updateMatrixWorld(true);
  const OP = op === 'union' ? ADDITION : op === 'intersect' ? INTERSECTION : SUBTRACTION;
  const res = csgEval.evaluate(ba, bb, OP);
  const g = res.geometry;
  const out = PolyMesh.fromGeometry(g, 1e-5);
  // color: si a tiene colores, perderlos es aceptable (se pinta de nuevo)
  out.f = out.f.filter(f => f.length >= 3);
  trisToQuads(out, 2);
  return out;
}
function toCSGGeom(m) {
  const g = m.toGeometry('flat');
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', g.attributes.position); ng.setAttribute('normal', g.attributes.normal);
  return ng;
}

// ------------------------------------------------------------------ utilidades de selección
export function linkedFaces(m, seedFaces) {
  const vf = m.vertFaces(); const seen = new Set(seedFaces); const st = [...seedFaces];
  while (st.length) { const fi = st.pop(); for (const i of m.f[fi]) for (const g of vf[i]) if (!seen.has(g)) { seen.add(g); st.push(g); } }
  return Array.from(seen);
}
export function separateFaces(m, faces) {
  const s = new Set(faces);
  const a = m.clone(); a.f = a.f.filter((_, i) => s.has(i)); a.compact();
  m.f = m.f.filter((_, i) => !s.has(i)); m.compact();
  return a;
}
export function joinMeshes(target, other, matrixOtherToTarget) {
  const o = target.nv; const p = V();
  if (other.colors && !target.colors) target.ensureColors();
  for (let i = 0; i < other.nv; i++) { other.getV(i, p).applyMatrix4(matrixOtherToTarget); target.addVert(p.x, p.y, p.z, -1); }
  if (target.colors) { if (other.colors) for (let i = 0; i < other.nv * 3; i++) target.colors[o * 3 + i] = other.colors[i]; }
  for (const f of other.f) target.f.push(f.map(i => i + o));
  return target;
}
export function transformMesh(m, mat) { const p = V(); for (let i = 0; i < m.nv; i++) { m.getV(i, p).applyMatrix4(mat); m.setV(i, p); } return m; }
