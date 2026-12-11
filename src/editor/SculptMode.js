// Modo Escultura y Pintura de vértices: pinceles con radio/fuerza/caída, simetría y máscara
import * as THREE from 'three';
import { ensureBVH } from './Editor.js';
import { catmullClark } from '../core/ops.js';

const V = () => new THREE.Vector3();

export const BRUSHES = {
  draw: { label: 'Dibujar', icon: '✎', key: 'x' },
  clay: { label: 'Arcilla', icon: '◐', key: 'c' },
  claystrips: { label: 'Tiras de arcilla', icon: '▤' },
  layer: { label: 'Capa', icon: '▭', key: 'l' },
  inflate: { label: 'Inflar', icon: '◯', key: 'i' },
  blob: { label: 'Gota', icon: '●' },
  crease: { label: 'Pliegue', icon: '⌄', key: 'shift+c' },
  smooth: { label: 'Suavizar', icon: '≈', key: 's' },
  flatten: { label: 'Aplanar', icon: '▬', key: 'shift+t' },
  fill: { label: 'Rellenar', icon: '▲' },
  scrape: { label: 'Raspar', icon: '▼' },
  pinch: { label: 'Pellizcar', icon: '⟩⟨', key: 'p' },
  grab: { label: 'Agarrar', icon: '✋', key: 'g' },
  snake: { label: 'Gancho serpiente', icon: '§', key: 'k' },
  nudge: { label: 'Empujar', icon: '➜' },
  rotate: { label: 'Rotar', icon: '⟳' },
  mask: { label: 'Máscara', icon: '▒', key: 'm' },
};

export const PAINT_BRUSHES = {
  paint: { label: 'Pintar', icon: '🖌' },
  blur: { label: 'Difuminar', icon: '≈' },
  sample: { label: 'Cuentagotas', icon: '⊙' },
};

export class SculptMode {
  constructor(editor) {
    this.editor = editor;
    this.brush = 'draw';
    this.paintBrush = 'paint';
    this.settings = { radius: 60, strength: 0.5, falloff: 'smooth', symmetry: { x: true, y: false, z: false }, invert: false, spacing: 0.12, color: '#d04030', paintStrength: 1, frontFaces: true, autoSmooth: 0 };
    this.cursor = null;
  }

  enter(obj, mode) {
    this.obj = obj; this.mode = mode;
    this.obj.rebuild();
    this.prepare();
    // círculo del pincel
    const g = new THREE.RingGeometry(0.97, 1, 64);
    this.cursor = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    this.cursor.renderOrder = 1000; this.cursor.visible = false; this.editor.overlay.add(this.cursor);
    if (mode === 'paint') { this.obj.mesh.ensureColors(...hexToRgb(this.obj.mat.color)); this.obj.mat.color = '#ffffff'; this.obj.mat.vertexColors = true; this.obj.touch(); this.obj.rebuild(); }
  }

  exit() {
    if (this.cursor) { this.editor.overlay.remove(this.cursor); this.cursor.geometry.dispose(); this.cursor = null; }
    const o = this.obj; this.obj = null; this.stroke = null;
    if (o) o.rebuild && setTimeout(() => o.rebuild(), 0);
  }

  prepare() {
    const m = this.obj.mesh;
    this.nb = m.vertNeighbors();
    this.geom = this.obj.node.geometry;
    ensureBVH(this.geom);
  }

  // subdividir para tener resolución de escultura
  subdivide(levels = 1) {
    catmullClark(this.obj.mesh, levels); this.obj.touch(); this.obj.rebuild(); this.prepare(); this.editor.changed('mesh');
  }

  screenToWorldRadius(hitPoint) {
    const ed = this.editor, r = ed.renderer.domElement.getBoundingClientRect();
    const cam = ed.camera;
    if (cam.isOrthographicCamera) return this.settings.radius * (cam.top - cam.bottom) / cam.zoom / r.height;
    const d = hitPoint.distanceTo(cam.position);
    return this.settings.radius * 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / r.height;
  }

  raycast(ndc) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.editor.camera); rc.firstHitOnly = true;
    const g = this.obj.node.geometry; if (g !== this.geom) { this.geom = g; } ensureBVH(g);
    return rc.intersectObject(this.obj.node, false)[0] || null;
  }

  hover(ndc) {
    if (!this.cursor) return null;
    const h = this.raycast(ndc);
    if (!h) { this.cursor.visible = false; this.editor.requestRender(); return null; }
    const R = this.screenToWorldRadius(h.point);
    const n = h.face.normal.clone().transformDirection(this.obj.node.matrixWorld);
    this.cursor.position.copy(h.point).addScaledVector(n, R * 0.01); this.cursor.lookAt(h.point.clone().add(n)); this.cursor.scale.setScalar(R);
    this.cursor.material.color.set(this.mode === 'paint' ? this.settings.color : (this.settings.invert ? 0x60a0ff : 0xffffff));
    this.cursor.visible = true; this.editor.requestRender();
    return h;
  }

  // -------------------------------------------------------------- trazo
  beginStroke(ndc, ev, screen) {
    const h = this.raycast(ndc); if (!h) return false;
    this.editor.pushUndo(this.mode === 'paint' ? 'Pintar' : 'Esculpir');
    const inv = this.obj.node.matrixWorld.clone().invert();
    this.stroke = { last: screen.clone(), inv, invert: ev.ctrlKey !== this.settings.invert, smooth: ev.shiftKey, layerBase: null, grab: null, lastHit: h.point.clone(), lastNdc: ndc.clone() };
    if (this.mode === 'paint' && this.paintBrush === 'sample') { this.sample(h); this.stroke = null; this.editor.undoStack.pop(); return true; }
    if (this.brush === 'layer') this.stroke.layerBase = this.obj.mesh.v.slice();
    if (this.brush === 'grab' || this.brush === 'rotate') this.startGrab(h);
    else this.dab(h, ndc);
    return true;
  }

  moveStroke(ndc, ev, screen) {
    const s = this.stroke; if (!s) return;
    if (this.mode === 'sculpt' && (this.brush === 'grab' || this.brush === 'rotate')) { this.updateGrab(ndc); return; }
    // espaciado en píxeles
    const dist = screen.distanceTo(s.last); const step = Math.max(2, this.settings.radius * this.settings.spacing);
    if (dist < step) return;
    const n = Math.min(20, Math.floor(dist / step));
    for (let i = 1; i <= n; i++) {
      const t = i / n; const p = s.lastNdc.clone().lerp(ndc, t);
      const h = this.raycast(p); if (h) { s.dir = h.point.clone().sub(s.lastHit); this.dab(h, p); s.lastHit.copy(h.point); }
    }
    s.last.copy(screen); s.lastNdc.copy(ndc);
  }

  endStroke() {
    if (!this.stroke) return;
    this.stroke = null; this.obj.touch();
    ensureBVH(this.obj.node.geometry);
    this.editor.changed('mesh');
  }

  falloff(t) { // t: 0 centro .. 1 borde
    if (t >= 1) return 0;
    switch (this.settings.falloff) {
      case 'linear': return 1 - t;
      case 'sharp': return (1 - t) * (1 - t);
      case 'sphere': return Math.sqrt(1 - t * t);
      case 'constant': return 1;
      default: { const x = 1 - t; return x * x * (3 - 2 * x); }
    }
  }

  symmetryCenters(p) {
    const S = this.settings.symmetry; const out = [{ p: p.clone(), f: [1, 1, 1] }];
    const axes = ['x', 'y', 'z'].filter(a => S[a]);
    for (const a of axes) { const k = 'xyz'.indexOf(a); for (const c of out.slice()) { const q = c.p.clone(); q.setComponent(k, -q.getComponent(k)); const f = c.f.slice(); f[k] = -1; out.push({ p: q, f }); } }
    return out;
  }

  dab(hit, ndc) {
    const m = this.obj.mesh, s = this.stroke, set = this.settings;
    const P = hit.point.clone().applyMatrix4(s.inv);
    const Rw = this.screenToWorldRadius(hit.point);
    const scale = this.obj.node.getWorldScale(V()); const R = Rw / ((scale.x + scale.y + scale.z) / 3);
    const Nw = hit.face.normal.clone();
    const N = Nw.clone().normalize();
    const camLocal = this.editor.camera.position.clone().applyMatrix4(s.inv);
    if (this.mode === 'paint') {
      for (const c of this.symmetryCenters(P)) this.paintAt(c.p, R);
      this.updateGeometry(true); return;
    }
    const brush = s.smooth ? 'smooth' : this.brush;
    for (const c of this.symmetryCenters(P)) {
      const n = N.clone().multiply(V().fromArray(c.f));
      this.applyBrush(brush, c.p, n, R, s.invert, c.f, camLocal);
    }
    if (set.autoSmooth > 0 && brush !== 'smooth' && brush !== 'mask') for (const c of this.symmetryCenters(P)) this.applyBrush('smooth', c.p, N, R, false, c.f, camLocal, set.autoSmooth);
    this.updateGeometry(false);
  }

  affected(C, R) {
    const m = this.obj.mesh, v = m.v, out = [], R2 = R * R;
    for (let i = 0, n = m.nv; i < n; i++) {
      const dx = v[i * 3] - C.x, dy = v[i * 3 + 1] - C.y, dz = v[i * 3 + 2] - C.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < R2) out.push(i, Math.sqrt(d2) / R);
    }
    return out;
  }

  applyBrush(brush, C, N, R, invert, flip, camLocal, strengthOverride) {
    const m = this.obj.mesh, v = m.v, set = this.settings;
    const S = (strengthOverride ?? set.strength) * (invert ? -1 : 1);
    const aff = this.affected(C, R); if (!aff.length) return;
    const mask = m.mask;
    const w = i => (mask ? 1 - mask[i] : 1);
    // normal y centro medio del área
    const an = V(), ac = V(); let cnt = 0;
    const vn = this._vn = (this._vn && this._vn.length === m.nv * 3) ? this._vn : null;
    const nrm = this.obj.node.geometry.attributes.normal.array; // indexado en esculpir: vértice == corner
    for (let k = 0; k < aff.length; k += 2) { const i = aff[k]; an.x += nrm[i * 3]; an.y += nrm[i * 3 + 1]; an.z += nrm[i * 3 + 2]; ac.x += v[i * 3]; ac.y += v[i * 3 + 1]; ac.z += v[i * 3 + 2]; cnt++; }
    if (an.lengthSq() < 1e-12) an.copy(N); an.normalize(); ac.multiplyScalar(1 / cnt);
    // en zonas simétricas usamos la normal promedio local (ya reflejada por geometría)
    const front = set.frontFaces && camLocal;
    const amt = R * 0.25;
    switch (brush) {
      case 'draw': case 'blob': case 'crease': case 'claystrips': case 'clay': case 'layer': case 'inflate': break;
    }
    if (brush === 'smooth') {
      const f = Math.abs(S) * 0.6 + 0.1; const nb = this.nb; const tmp = [];
      for (let k = 0; k < aff.length; k += 2) {
        const i = aff[k], fo = this.falloff(aff[k + 1]) * f * w(i); const n = nb[i]; if (!n || !n.length) continue;
        let x = 0, y = 0, z = 0; for (const j of n) { x += v[j * 3]; y += v[j * 3 + 1]; z += v[j * 3 + 2]; }
        x /= n.length; y /= n.length; z /= n.length;
        tmp.push(i, v[i * 3] + (x - v[i * 3]) * fo, v[i * 3 + 1] + (y - v[i * 3 + 1]) * fo, v[i * 3 + 2] + (z - v[i * 3 + 2]) * fo);
      }
      for (let k = 0; k < tmp.length; k += 4) { const i = tmp[k]; v[i * 3] = tmp[k + 1]; v[i * 3 + 1] = tmp[k + 2]; v[i * 3 + 2] = tmp[k + 3]; }
      return;
    }
    if (brush === 'mask') {
      const mk = m.ensureMask();
      for (let k = 0; k < aff.length; k += 2) { const i = aff[k]; const fo = this.falloff(aff[k + 1]) * Math.abs(S) * 2; mk[i] = Math.min(1, Math.max(0, mk[i] + (invert ? -fo : fo))); }
      return;
    }
    for (let k = 0; k < aff.length; k += 2) {
      const i = aff[k], t = aff[k + 1]; let fo = this.falloff(t) * w(i); if (fo <= 0) continue;
      const px = v[i * 3], py = v[i * 3 + 1], pz = v[i * 3 + 2];
      const vnx = nrm[i * 3], vny = nrm[i * 3 + 1], vnz = nrm[i * 3 + 2];
      if (front && (vnx * (camLocal.x - px) + vny * (camLocal.y - py) + vnz * (camLocal.z - pz)) < 0 && brush !== 'nudge') continue;
      let dx = 0, dy = 0, dz = 0;
      switch (brush) {
        case 'draw': { const a = S * amt * fo * 0.5; dx = an.x * a; dy = an.y * a; dz = an.z * a; break; }
        case 'blob': { const a = S * amt * fo * 0.5; dx = (an.x * 0.5 + vnx * 0.5) * a; dy = (an.y * 0.5 + vny * 0.5) * a; dz = (an.z * 0.5 + vnz * 0.5) * a; break; }
        case 'inflate': { const a = S * amt * fo * 0.4; dx = vnx * a; dy = vny * a; dz = vnz * a; break; }
        case 'crease': {
          const a = S * amt * fo * 0.4; dx = an.x * a; dy = an.y * a; dz = an.z * a;
          // pellizco hacia el centro
          const pf = Math.abs(S) * fo * 0.15; const qx = C.x - px, qy = C.y - py, qz = C.z - pz; const dn = qx * an.x + qy * an.y + qz * an.z;
          dx += (qx - an.x * dn) * pf; dy += (qy - an.y * dn) * pf; dz += (qz - an.z * dn) * pf; break;
        }
        case 'clay': case 'claystrips': {
          const off = Math.abs(S) * amt * 0.6 * (invert ? -1 : 1);
          const plx = ac.x + an.x * off, ply = ac.y + an.y * off, plz = ac.z + an.z * off;
          const d = (plx - px) * an.x + (ply - py) * an.y + (plz - pz) * an.z;
          if ((invert ? d < 0 : d > 0)) { const f2 = (brush === 'claystrips' ? Math.min(1, fo * 1.6) : fo) * Math.min(1, Math.abs(S) * 1.2); dx = an.x * d * f2; dy = an.y * d * f2; dz = an.z * d * f2; }
          break;
        }
        case 'layer': {
          const base = this.stroke.layerBase; if (!base) break;
          const h = Math.abs(S) * R * 0.15 * (invert ? -1 : 1);
          const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2];
          const cur = (px - bx) * vnx + (py - by) * vny + (pz - bz) * vnz;
          const target = h * fo; const diff = target - cur;
          if ((h > 0 && diff > 0) || (h < 0 && diff < 0)) { dx = vnx * diff * 0.5; dy = vny * diff * 0.5; dz = vnz * diff * 0.5; }
          break;
        }
        case 'flatten': case 'fill': case 'scrape': {
          const d = (ac.x - px) * an.x + (ac.y - py) * an.y + (ac.z - pz) * an.z; // >0: vértice por debajo del plano
          if (brush === 'fill' && d < 0) break; if (brush === 'scrape' && d > 0) break;
          const f2 = fo * Math.min(1, Math.abs(S)) * (invert ? -1 : 1);
          dx = an.x * d * f2; dy = an.y * d * f2; dz = an.z * d * f2; break;
        }
        case 'pinch': {
          const f2 = S * fo * 0.15; const qx = C.x - px, qy = C.y - py, qz = C.z - pz; const dn = qx * an.x + qy * an.y + qz * an.z;
          dx = (qx - an.x * dn) * f2; dy = (qy - an.y * dn) * f2; dz = (qz - an.z * dn) * f2; break;
        }
        case 'nudge': case 'snake': {
          const dir = this.stroke.dir; if (!dir) break;
          const dl = dir.clone().transformDirection(this.stroke.inv).multiplyScalar(dir.length() / (this.obj.node.getWorldScale(V()).x || 1));
          dl.multiply(V().fromArray(flip));
          const f2 = fo * Math.min(1, Math.abs(S) * (brush === 'snake' ? 2 : 1));
          dx = dl.x * f2; dy = dl.y * f2; dz = dl.z * f2; break;
        }
      }
      v[i * 3] = px + dx; v[i * 3 + 1] = py + dy; v[i * 3 + 2] = pz + dz;
    }
  }

  // ---------- agarrar / rotar ----------
  startGrab(h) {
    const s = this.stroke; const P = h.point.clone().applyMatrix4(s.inv);
    const R = this.screenToWorldRadius(h.point) / (this.obj.node.getWorldScale(V()).x || 1);
    s.grab = { start: h.point.clone(), centers: this.symmetryCenters(P).map(c => ({ ...c, aff: this.affected(c.p, R) })), base: this.obj.mesh.v.slice(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(this.editor.camera.getWorldDirection(V()), h.point), startNdc: null };
  }
  updateGrab(ndc) {
    const s = this.stroke, g = s.grab; if (!g) return;
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.editor.camera);
    const p = V(); if (!rc.ray.intersectPlane(g.plane, p)) return;
    const m = this.obj.mesh, v = m.v;
    for (let i = 0; i < g.base.length; i++) v[i] = g.base[i];
    const dW = p.clone().sub(g.start);
    const d = dW.clone().transformDirection(s.inv).multiplyScalar(dW.length() / (this.obj.node.getWorldScale(V()).x || 1));
    const mask = m.mask; const S = Math.min(1, this.settings.strength * 2);
    for (const c of g.centers) {
      const dd = d.clone().multiply(V().fromArray(c.f));
      if (this.brush === 'rotate') {
        const ang = dd.length() * 2 * (dd.x + dd.y >= 0 ? 1 : -1);
        const axis = this.editor.camera.getWorldDirection(V()).transformDirection(s.inv).multiply(V().fromArray(c.f)).normalize();
        for (let k = 0; k < c.aff.length; k += 2) {
          const i = c.aff[k]; const fo = this.falloff(c.aff[k + 1]) * (mask ? 1 - mask[i] : 1) * S;
          const q = V().set(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]).sub(c.p).applyAxisAngle(axis, ang * fo).add(c.p);
          v[i * 3] = q.x; v[i * 3 + 1] = q.y; v[i * 3 + 2] = q.z;
        }
      } else {
        for (let k = 0; k < c.aff.length; k += 2) {
          const i = c.aff[k]; const fo = this.falloff(c.aff[k + 1]) * (mask ? 1 - mask[i] : 1) * S;
          v[i * 3] += dd.x * fo; v[i * 3 + 1] += dd.y * fo; v[i * 3 + 2] += dd.z * fo;
        }
      }
    }
    this.updateGeometry(false);
  }

  // ---------- pintura ----------
  paintAt(C, R) {
    const m = this.obj.mesh, col = m.ensureColors(), set = this.settings;
    const [r, g, b] = hexToRgb(set.color);
    const aff = this.affected(C, R);
    if (this.paintBrush === 'blur') {
      const nb = this.nb;
      for (let k = 0; k < aff.length; k += 2) {
        const i = aff[k], fo = this.falloff(aff[k + 1]) * set.paintStrength * 0.5; const n = nb[i]; if (!n.length) continue;
        let x = 0, y = 0, z = 0; for (const j of n) { x += col[j * 3]; y += col[j * 3 + 1]; z += col[j * 3 + 2]; }
        col[i * 3] += (x / n.length - col[i * 3]) * fo; col[i * 3 + 1] += (y / n.length - col[i * 3 + 1]) * fo; col[i * 3 + 2] += (z / n.length - col[i * 3 + 2]) * fo;
      }
      return;
    }
    const inv = this.stroke.invert;
    for (let k = 0; k < aff.length; k += 2) {
      const i = aff[k], fo = this.falloff(aff[k + 1]) * set.paintStrength;
      const tr = inv ? 1 : r, tg = inv ? 1 : g, tb = inv ? 1 : b;
      col[i * 3] += (tr - col[i * 3]) * fo; col[i * 3 + 1] += (tg - col[i * 3 + 1]) * fo; col[i * 3 + 2] += (tb - col[i * 3 + 2]) * fo;
    }
  }
  sample(h) {
    const m = this.obj.mesh; if (!m.colors) return;
    const P = h.point.clone().applyMatrix4(this.obj.node.matrixWorld.clone().invert());
    let best = 0, bd = Infinity; for (let i = 0; i < m.nv; i++) { const d = (m.v[i * 3] - P.x) ** 2 + (m.v[i * 3 + 1] - P.y) ** 2 + (m.v[i * 3 + 2] - P.z) ** 2; if (d < bd) { bd = d; best = i; } }
    this.settings.color = '#' + new THREE.Color(m.colors[best * 3], m.colors[best * 3 + 1], m.colors[best * 3 + 2]).getHexString();
    this.editor.emit('sculpt-settings');
  }
  fillColor(hex) {
    const m = this.obj.mesh; const [r, g, b] = hexToRgb(hex); m.ensureColors(); for (let i = 0; i < m.nv; i++) { m.colors[i * 3] = r; m.colors[i * 3 + 1] = g; m.colors[i * 3 + 2] = b; }
    this.obj.touch(); this.updateGeometry(true);
  }

  // ---------- actualizar geometría ----------
  updateGeometry(colorsOnly) {
    const o = this.obj, m = o.mesh, g = o.node.geometry;
    const cv = g.userData.cornerVert;
    if (colorsOnly) {
      let ca = g.attributes.color;
      if (!ca) { o.rebuild(); this.prepare(); this.editor.requestRender(); return; }
      const a = ca.array;
      if (cv) for (let c = 0; c < cv.length; c++) { const i = cv[c] * 3; a[c * 3] = m.colors[i]; a[c * 3 + 1] = m.colors[i + 1]; a[c * 3 + 2] = m.colors[i + 2]; }
      else a.set(m.colors);
      ca.needsUpdate = true; o.node.material.vertexColors = true; o.node.material.needsUpdate = true;
      this.editor.requestRender(); return;
    }
    const pa = g.attributes.position;
    if (cv || pa.count !== m.nv) { o.rebuild(); this.prepare(); this.editor.requestRender(); return; }
    pa.array.set(m.v); pa.needsUpdate = true;
    g.computeVertexNormals();
    // máscara: oscurecer
    if (m.mask) {
      let ca = g.attributes.color; if (!ca || ca.count !== m.nv) { ca = new THREE.BufferAttribute(new Float32Array(m.nv * 3), 3); g.setAttribute('color', ca); }
      for (let i = 0; i < m.nv; i++) { const k = 1 - m.mask[i] * 0.75; const c = m.colors; ca.array[i * 3] = (c ? c[i * 3] : 1) * k; ca.array[i * 3 + 1] = (c ? c[i * 3 + 1] : 1) * k; ca.array[i * 3 + 2] = (c ? c[i * 3 + 2] : 1) * k; }
      ca.needsUpdate = true; if (!o.node.material.vertexColors) { o.node.material.vertexColors = true; o.node.material.needsUpdate = true; }
    }
    if (g.boundsTree) g.boundsTree.refit(); g.computeBoundingSphere();
    this.editor.requestRender();
  }

  clearMask() { if (this.obj?.mesh.mask) { this.obj.mesh.mask = null; this.obj.rebuild(); this.prepare(); this.editor.requestRender(); } }
  invertMask() { const mk = this.obj.mesh.ensureMask(); for (let i = 0; i < mk.length; i++) mk[i] = 1 - mk[i]; this.updateGeometry(false); }
}

export function hexToRgb(hex) { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
