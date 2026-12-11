// Modo Edición: selección de vértices/aristas/caras, overlays y operaciones de malla
import * as THREE from 'three';
import * as ops from '../core/ops.js';
import { PolyMesh, EK } from '../core/PolyMesh.js';
import { ensureBVH } from './Editor.js';

const V = () => new THREE.Vector3();
const COL_SEL = new THREE.Color(0xff8c1a), COL_VERT = new THREE.Color(0x111111), COL_EDGE = new THREE.Color(0x101010), COL_ACT = new THREE.Color(0xffffff);

export class EditMode {
  constructor(editor) {
    this.editor = editor;
    this.selectMode = 'vert';
    this.showModifiers = true;
    this.proportional = false; this.propRadius = 1;
  }

  enter(obj) {
    this.obj = obj; this.selV = new Set(); this.selE = new Set(); this.selF = new Set();
    this.group = new THREE.Group(); this.editor.overlay.add(this.group);
    this.buildOverlays();
  }

  exit(skip = false) {
    if (this.group) { this.editor.overlay.remove(this.group); this.group.traverse(o => { o.geometry?.dispose?.(); }); }
    if (this.cage) { this.obj.node.remove(this.cage); this.cage.geometry.dispose(); }
    this.group = null; this.cage = null;
    const o = this.obj; this.obj = null;
    if (!skip && o) { o.mesh.mergeByDistance(0); o.rebuild(); }
  }

  get mesh() { return this.obj.mesh; }

  // ---------------------------------------------------------------- overlays
  buildOverlays() {
    const m = this.mesh, ed = this.editor;
    this.group.clear();
    this.edges = Array.from(m.edgeMap().values()).map(e => [e.a, e.b]);
    const xray = ed.xray;
    // vértices
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.v), 3));
    pg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.nv * 3), 3));
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ size: this.selectMode === 'vert' ? 6 : 3, sizeAttenuation: false, vertexColors: true, depthTest: !xray }));
    this.points.visible = this.selectMode === 'vert';
    // aristas
    const lg = new THREE.BufferGeometry(); const lp = new Float32Array(this.edges.length * 6);
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.edges.length * 6), 3));
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: !xray, transparent: true, opacity: 0.9 }));
    // caras seleccionadas
    this.faceMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0.22, depthTest: !xray, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false }));
    // puntos centrales de cara (modo cara)
    this.group.add(this.faceMesh, this.lines, this.points);
    this.group.matrixAutoUpdate = false;
    this.renderOrderFix();
    // jaula para raycast
    if (this.cage) { this.obj.node.remove(this.cage); this.cage.geometry.dispose(); }
    this.cage = new THREE.Mesh(m.toGeometry('flat'), new THREE.MeshBasicMaterial({ visible: false }));
    this.cage.userData.helper = true; this.obj.node.add(this.cage);
    this.updateOverlayPositions(); this.updateColors();
  }
  renderOrderFix() { this.points.renderOrder = 3; this.lines.renderOrder = 2; this.faceMesh.renderOrder = 1; }

  syncMatrix() { this.obj.node.updateMatrixWorld(true); this.group.matrix.copy(this.obj.node.matrixWorld); this.group.matrixWorldNeedsUpdate = true; }

  updateOverlayPositions() {
    const m = this.mesh; this.syncMatrix();
    const pa = this.points.geometry.attributes.position;
    if (pa.count !== m.nv) { this.buildOverlays(); return; }
    pa.array.set(m.v); pa.needsUpdate = true; this.points.geometry.computeBoundingSphere();
    const la = this.lines.geometry.attributes.position.array; let k = 0;
    for (const [a, b] of this.edges) { la[k++] = m.v[a * 3]; la[k++] = m.v[a * 3 + 1]; la[k++] = m.v[a * 3 + 2]; la[k++] = m.v[b * 3]; la[k++] = m.v[b * 3 + 1]; la[k++] = m.v[b * 3 + 2]; }
    this.lines.geometry.attributes.position.needsUpdate = true; this.lines.geometry.computeBoundingSphere();
    this.updateFaceOverlay();
  }

  updateFaceOverlay() {
    const m = this.mesh; const faces = this.selectMode === 'face' || this.selectMode === 'vert' || this.selectMode === 'edge' ? this.faces() : [];
    const pos = [];
    for (const fi of faces) { const t = m.triangulateFace(fi); for (const i of t) pos.push(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]); }
    const g = this.faceMesh.geometry; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.computeBoundingSphere();
  }

  updateColors() {
    const ca = this.points.geometry.attributes.color.array;
    for (let i = 0; i < this.mesh.nv; i++) { const c = this.selV.has(i) ? COL_SEL : COL_VERT; ca[i * 3] = c.r; ca[i * 3 + 1] = c.g; ca[i * 3 + 2] = c.b; }
    this.points.geometry.attributes.color.needsUpdate = true;
    const la = this.lines.geometry.attributes.color.array; const es = new Set(this.edgeKeys());
    this.edges.forEach(([a, b], i) => { const c = es.has(this.mesh.ek(a, b)) ? COL_SEL : COL_EDGE; la.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6); });
    this.lines.geometry.attributes.color.needsUpdate = true;
    this.points.visible = this.selectMode === 'vert';
    this.points.material.size = 6;
    this.updateFaceOverlay();
    this.editor.updateGizmo();
    this.editor.emit('edit-selection');
    this.editor.requestRender();
  }

  // tras modificar la malla
  refresh(topology = true) {
    this.obj.touch();
    this.obj.rebuild();
    if (topology) this.buildOverlays(); else { this.updateOverlayPositions(); this.cage.geometry.dispose(); this.cage.geometry = this.mesh.toGeometry('flat'); }
    this.updateColors();
    this.editor.changed('mesh');
  }

  // ---------------------------------------------------------------- selección
  faces() {
    if (this.selectMode === 'face') return Array.from(this.selF);
    const out = []; this.mesh.f.forEach((f, i) => { if (f.every(v => this.selV.has(v))) out.push(i); }); return out;
  }
  edgeKeys() {
    if (this.selectMode === 'edge') return Array.from(this.selE);
    if (this.selectMode === 'face') { const s = new Set(); for (const fi of this.selF) { const f = this.mesh.f[fi]; if (!f) continue; for (let i = 0; i < f.length; i++) s.add(this.mesh.ek(f[i], f[(i + 1) % f.length])); } return Array.from(s); }
    return this.edges.filter(([a, b]) => this.selV.has(a) && this.selV.has(b)).map(([a, b]) => this.mesh.ek(a, b));
  }
  edgePairs() { return this.edgeKeys().map(k => PolyMesh.ekDecode(k)); }
  verts() { return Array.from(this.selV); }

  setSelectMode(mode) {
    if (mode === this.selectMode) return;
    const m = this.mesh;
    if (mode === 'edge') { this.selE = new Set(this.edges.filter(([a, b]) => this.selV.has(a) && this.selV.has(b)).map(([a, b]) => m.ek(a, b))); }
    if (mode === 'face') { this.selF = new Set(); m.f.forEach((f, i) => { if (f.every(v => this.selV.has(v))) this.selF.add(i); }); this.rebuildVertsFromFaces(); }
    if (mode === 'vert' && this.selectMode === 'edge') this.rebuildVertsFromEdges();
    this.selectMode = mode;
    this.updateColors(); this.editor.emit('select-mode', mode);
  }
  rebuildVertsFromFaces() { this.selV = new Set(); for (const fi of this.selF) for (const v of this.mesh.f[fi] || []) this.selV.add(v); }
  rebuildVertsFromEdges() { this.selV = new Set(); for (const k of this.selE) { const [a, b] = PolyMesh.ekDecode(k); this.selV.add(a); this.selV.add(b); } }

  setSelection({ verts = null, edges = null, faces = null }) {
    if (faces) { this.selF = new Set(faces); if (this.selectMode !== 'face') { this.selV = new Set(); faces.forEach(fi => this.mesh.f[fi].forEach(v => this.selV.add(v))); } else this.rebuildVertsFromFaces(); }
    if (edges) { this.selE = new Set(edges.map(e => Array.isArray(e) ? this.mesh.ek(e[0], e[1]) : e)); this.rebuildVertsFromEdges(); }
    if (verts) { this.selV = new Set(verts); if (this.selectMode === 'edge') this.selE = new Set(this.edges.filter(([a, b]) => this.selV.has(a) && this.selV.has(b)).map(([a, b]) => this.mesh.ek(a, b))); if (this.selectMode === 'face') { this.selF = new Set(); this.mesh.f.forEach((f, i) => { if (f.every(v => this.selV.has(v))) this.selF.add(i); }); } }
    this.updateColors();
  }

  selectAll(v = true) {
    if (!v) { this.selV.clear(); this.selE.clear(); this.selF.clear(); }
    else { this.selV = new Set(Array.from({ length: this.mesh.nv }, (_, i) => i)); this.selE = new Set(this.edges.map(([a, b]) => this.mesh.ek(a, b))); this.selF = new Set(this.mesh.f.map((_, i) => i)); }
    this.updateColors();
  }
  invert() {
    if (this.selectMode === 'face') { const s = new Set(); this.mesh.f.forEach((_, i) => { if (!this.selF.has(i)) s.add(i); }); this.selF = s; this.rebuildVertsFromFaces(); }
    else if (this.selectMode === 'edge') { const s = new Set(); this.edges.forEach(([a, b]) => { const k = this.mesh.ek(a, b); if (!this.selE.has(k)) s.add(k); }); this.selE = s; this.rebuildVertsFromEdges(); }
    else { const s = new Set(); for (let i = 0; i < this.mesh.nv; i++) if (!this.selV.has(i)) s.add(i); this.selV = s; }
    this.updateColors();
  }
  selectLinked() {
    const seeds = []; const vf = this.mesh.vertFaces(); for (const v of this.selV) seeds.push(...vf[v]);
    const fs = ops.linkedFaces(this.mesh, Array.from(new Set(seeds)));
    const vs = new Set(); fs.forEach(fi => this.mesh.f[fi].forEach(v => vs.add(v)));
    this.selF = new Set(fs); this.selV = vs; this.selE = new Set(this.edges.filter(([a, b]) => vs.has(a) && vs.has(b)).map(([a, b]) => this.mesh.ek(a, b)));
    this.updateColors();
  }
  growShrink(grow = true) {
    const m = this.mesh, vf = m.vertFaces();
    if (grow) { const add = new Set(this.selV); for (const v of this.selV) for (const fi of vf[v]) m.f[fi].forEach(x => add.add(x)); this.setSelection({ verts: Array.from(add) }); }
    else { const keep = new Set(); for (const v of this.selV) { if (vf[v].every(fi => m.f[fi].every(x => this.selV.has(x)))) keep.add(v); } this.setSelection({ verts: Array.from(keep) }); }
  }
  selectByNormal(dir, threshold = 0.7) {
    const d = new THREE.Vector3(...dir).normalize(); const fs = [];
    this.mesh.f.forEach((_, i) => { if (this.mesh.faceNormal(i, V()).dot(d) >= threshold) fs.push(i); });
    if (this.selectMode !== 'face') this.setSelectMode('face');
    this.setSelection({ faces: fs });
  }

  saveSelection() { return { mode: this.selectMode, v: Array.from(this.selV), e: Array.from(this.selE), f: Array.from(this.selF) }; }
  loadSelection(s) { this.selectMode = s.mode; this.selV = new Set(s.v); this.selE = new Set(s.e); this.selF = new Set(s.f); this.buildOverlays(); this.updateColors(); this.editor.emit('select-mode', s.mode); }

  // ---------------------------------------------------------------- picking
  screenVerts() {
    const ed = this.editor, r = ed.renderer.domElement.getBoundingClientRect(), m = this.mesh;
    this.obj.node.updateMatrixWorld(true);
    const M = new THREE.Matrix4().multiplyMatrices(ed.camera.projectionMatrix, ed.camera.matrixWorldInverse).multiply(this.obj.node.matrixWorld);
    const e = M.elements, out = new Float32Array(m.nv * 3);
    for (let i = 0; i < m.nv; i++) {
      const x = m.v[i * 3], y = m.v[i * 3 + 1], z = m.v[i * 3 + 2];
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w, py = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
      out[i * 3] = (px + 1) / 2 * r.width; out[i * 3 + 1] = (1 - py) / 2 * r.height; out[i * 3 + 2] = w > 0 ? 1 : 0;
    }
    return out;
  }

  isVisible(worldP) {
    if (this.editor.xray) return true;
    const cam = this.editor.camera; const rc = new THREE.Raycaster();
    const origin = cam.isOrthographicCamera ? worldP.clone().addScaledVector(cam.getWorldDirection(V()), -1000) : cam.position.clone();
    const dir = worldP.clone().sub(origin); const dist = dir.length(); dir.normalize();
    rc.set(origin, dir); rc.far = dist; ensureBVH(this.cage.geometry); rc.firstHitOnly = true;
    const h = rc.intersectObject(this.cage, false)[0];
    return !h || h.distance > dist - Math.max(1e-3, dist * 2e-3);
  }

  worldV(i) { return this.mesh.getV(i, V()).applyMatrix4(this.obj.node.matrixWorld); }

  pick(mouse, ndc, { extend = false, loop = false, ring = false } = {}) {
    const m = this.mesh, mode = this.selectMode;
    let hit = null;
    if (mode === 'vert') {
      const sv = this.screenVerts(); const cands = [];
      for (let i = 0; i < m.nv; i++) { if (!sv[i * 3 + 2]) continue; const d = Math.hypot(sv[i * 3] - mouse.x, sv[i * 3 + 1] - mouse.y); if (d < 14) cands.push([d, i]); }
      cands.sort((a, b) => a[0] - b[0]);
      for (const [, i] of cands) if (this.isVisible(this.worldV(i))) { hit = i; break; }
      if (hit === null) { if (!extend) this.selectAll(false); return; }
      if (extend) { if (this.selV.has(hit)) this.selV.delete(hit); else this.selV.add(hit); } else this.selV = new Set([hit]);
      this.updateColors(); return;
    }
    if (mode === 'edge' || loop || ring) {
      const sv = this.screenVerts(); let best = null;
      const cands = [];
      for (const [a, b] of this.edges) {
        if (!sv[a * 3 + 2] || !sv[b * 3 + 2]) continue;
        const d = segDist(mouse.x, mouse.y, sv[a * 3], sv[a * 3 + 1], sv[b * 3], sv[b * 3 + 1]);
        if (d < 12) cands.push([d, a, b]);
      }
      cands.sort((x, y) => x[0] - y[0]);
      for (const [, a, b] of cands) { const mid = this.worldV(a).add(this.worldV(b)).multiplyScalar(0.5); if (this.isVisible(mid)) { best = [a, b]; break; } }
      if (!best) { if (!extend) this.selectAll(false); return; }
      const [a, b] = best;
      if (loop || ring) {
        const pairs = ring ? ops.edgeRing(m, a, b).edges : ops.edgeLoop(m, a, b);
        if (mode === 'face') {
          // bucle de caras: caras del anillo
          const fr = ops.edgeRing(m, a, b).faces; const s = extend ? new Set(this.selF) : new Set(); fr.forEach(f => s.add(f)); this.selF = s; this.rebuildVertsFromFaces();
        } else {
          const keys = pairs.map(([p, q]) => m.ek(p, q));
          if (mode === 'edge') { const s = extend ? new Set(this.selE) : new Set(); keys.forEach(k => s.add(k)); this.selE = s; this.rebuildVertsFromEdges(); }
          else { const s = extend ? new Set(this.selV) : new Set(); pairs.forEach(([p, q]) => { s.add(p); s.add(q); }); this.selV = s; }
        }
        this.updateColors(); return;
      }
      const k = m.ek(a, b);
      if (extend) { if (this.selE.has(k)) this.selE.delete(k); else this.selE.add(k); } else this.selE = new Set([k]);
      this.rebuildVertsFromEdges(); this.updateColors(); return;
    }
    // caras
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.editor.camera); ensureBVH(this.cage.geometry);
    const h = rc.intersectObject(this.cage, false)[0];
    if (!h) { if (!extend) this.selectAll(false); return; }
    const fi = this.cage.geometry.userData.triFace[h.faceIndex];
    if (extend) { if (this.selF.has(fi)) this.selF.delete(fi); else this.selF.add(fi); } else this.selF = new Set([fi]);
    this.rebuildVertsFromFaces(); this.updateColors();
  }

  pickLinked(ndc, deselect = false) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.editor.camera); ensureBVH(this.cage.geometry);
    const h = rc.intersectObject(this.cage, false)[0]; if (!h) return;
    const fi = this.cage.geometry.userData.triFace[h.faceIndex];
    const fs = ops.linkedFaces(this.mesh, [fi]);
    const vs = new Set(); fs.forEach(f => this.mesh.f[f].forEach(v => vs.add(v)));
    if (deselect) { vs.forEach(v => this.selV.delete(v)); fs.forEach(f => this.selF.delete(f)); }
    else { vs.forEach(v => this.selV.add(v)); fs.forEach(f => this.selF.add(f)); }
    this.selE = new Set(this.edges.filter(([a, b]) => this.selV.has(a) && this.selV.has(b)).map(([a, b]) => this.mesh.ek(a, b)));
    this.updateColors();
  }

  boxSelect(x0, y0, x1, y1, mode = 'set') {
    const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
    const sv = this.screenVerts(), m = this.mesh;
    const inside = new Set();
    for (let i = 0; i < m.nv; i++) { if (!sv[i * 3 + 2]) continue; const x = sv[i * 3], y = sv[i * 3 + 1]; if (x >= ax && x <= bx && y >= ay && y <= by && this.isVisible(this.worldV(i))) inside.add(i); }
    const apply = (set, items) => { if (mode === 'set') { set.clear(); items.forEach(i => set.add(i)); } else if (mode === 'add') items.forEach(i => set.add(i)); else items.forEach(i => set.delete(i)); };
    if (this.selectMode === 'vert') apply(this.selV, inside);
    else if (this.selectMode === 'edge') { apply(this.selE, this.edges.filter(([a, b]) => inside.has(a) && inside.has(b)).map(([a, b]) => m.ek(a, b))); this.rebuildVertsFromEdges(); }
    else { const fs = []; m.f.forEach((f, i) => { if (f.every(v => inside.has(v))) fs.push(i); }); apply(this.selF, fs); this.rebuildVertsFromFaces(); }
    this.updateColors();
  }

  selectionCenterLocal() {
    if (!this.selV.size) return null; const c = V();
    for (const i of this.selV) c.add(this.mesh.getV(i, V())); return c.multiplyScalar(1 / this.selV.size);
  }
  selectionCenterWorld() { const c = this.selectionCenterLocal(); return c ? c.applyMatrix4(this.obj.node.matrixWorld) : null; }
  selectionBox() { const b = new THREE.Box3(); for (const i of this.selV) b.expandByPoint(this.worldV(i)); if (b.isEmpty()) b.setFromObject(this.obj.node); return b; }
  selectionNormalWorld() {
    const n = V(); const fs = this.faces();
    if (fs.length) fs.forEach(fi => n.add(this.mesh.faceNormal(fi, V())));
    else { const vn = this.mesh.vertexNormals(); for (const i of this.selV) n.add(V().set(vn[i * 3], vn[i * 3 + 1], vn[i * 3 + 2])); }
    if (n.lengthSq() < 1e-9) return null;
    return n.normalize().transformDirection(this.obj.node.matrixWorld);
  }

  // ---------------------------------------------------------------- transformación de vértices
  transformTarget(extraCancel = null) {
    const ed = this.editor, m = this.mesh, obj = this.obj;
    obj.node.updateMatrixWorld(true);
    const W = obj.node.matrixWorld.clone(), Wi = W.clone().invert();
    const sel = Array.from(this.selV);
    const initial = m.v.slice();
    const self = this;
    // pesos proporcionales
    let weights = null;
    const computeWeights = () => {
      weights = null; if (!this.proportional) return;
      weights = new Map(); const R = this.propRadius;
      const sp = sel.map(i => this.worldV(i));
      for (let i = 0; i < m.nv; i++) {
        if (this.selV.has(i)) continue;
        const p = V().set(initial[i * 3], initial[i * 3 + 1], initial[i * 3 + 2]).applyMatrix4(W);
        let d = Infinity; for (const q of sp) { const dd = p.distanceTo(q); if (dd < d) d = dd; }
        if (d < R) { const t = 1 - d / R; weights.set(i, t * t * (3 - 2 * t)); }
      }
    };
    computeWeights();
    let pivot = this.selectionCenterWorld() || V();
    if (ed.pivotMode === 'cursor') pivot = ed.cursor.clone();
    return {
      pivot, orientation: obj.node.getWorldQuaternion(new THREE.Quaternion()),
      apply(D) {
        const L = Wi.clone().multiply(D).multiply(W); const p = V();
        for (const i of sel) { p.set(initial[i * 3], initial[i * 3 + 1], initial[i * 3 + 2]).applyMatrix4(L); m.v[i * 3] = p.x; m.v[i * 3 + 1] = p.y; m.v[i * 3 + 2] = p.z; }
        if (weights) for (const [i, w] of weights) {
          p.set(initial[i * 3], initial[i * 3 + 1], initial[i * 3 + 2]); const q = p.clone().applyMatrix4(L); p.lerp(q, w);
          m.v[i * 3] = p.x; m.v[i * 3 + 1] = p.y; m.v[i * 3 + 2] = p.z;
        }
        obj.rebuild(); self.updateOverlayPositions(); ed.requestRender();
      },
      onWheel(dir) { if (!self.proportional) return; self.propRadius *= dir > 0 ? 0.9 : 1.1; computeWeights(); },
      statusExtra() { return self.proportional ? `Proporcional r=${self.propRadius.toFixed(2)} (rueda)` : ''; },
      cancel() { m.v = initial; obj.rebuild(); self.updateOverlayPositions(); extraCancel?.(); ed.requestRender(); },
      commit() { self.refresh(false); },
    };
  }

  // ---------------------------------------------------------------- operaciones
  requireFaces() { const f = this.faces(); if (!f.length) throw new Error('Selecciona caras'); return f; }

  extrude(individual = false) {
    const m = this.mesh; const fs = this.faces();
    if (fs.length) {
      const r = ops.extrudeFaces(m, fs, individual);
      this.refresh(true);
      if (this.selectMode !== 'face') this.selV = new Set(r.verts);
      this.selF = new Set(fs); this.rebuildVertsFromFaces(); this.updateColors();
      return { kind: 'faces', normal: this.selectionNormalWorld() };
    }
    const es = this.edgePairs();
    if (es.length) {
      const r = ops.extrudeEdges(m, es); this.refresh(true);
      this.selE = new Set(); for (let k = 0; k < r.verts.length; k++) {}
      // seleccionar las nuevas aristas
      const nv = new Set(r.verts); const keys = []; this.edges.forEach(([a, b]) => { if (nv.has(a) && nv.has(b)) keys.push(m.ek(a, b)); });
      if (this.selectMode === 'edge') { this.selE = new Set(keys); this.rebuildVertsFromEdges(); } else this.selV = nv;
      this.updateColors(); return { kind: 'edges' };
    }
    throw new Error('Selecciona caras o aristas para extruir');
  }

  // aplica una operación paramétrica sobre una copia base (para ajustes interactivos)
  paramOp(fn) {
    const base = this.mesh.clone(); const sel = this.saveSelection();
    return (value) => {
      this.obj.mesh = base.clone(); this.selectMode = sel.mode; this.selV = new Set(sel.v); this.selE = new Set(sel.e); this.selF = new Set(sel.f);
      const res = fn(this.obj.mesh, value);
      this.obj.rebuild(); this.buildOverlays();
      if (res && res.select) this.setSelection(res.select); else this.updateColors();
      this.editor.requestRender();
      return res;
    };
  }
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay; const l = dx * dx + dy * dy; let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
