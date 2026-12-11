// Transformaciones modales estilo Blender: G (mover), R (rotar), S (escalar) con X/Y/Z, entrada numérica, Ctrl = ajuste
import * as THREE from 'three';

const V = () => new THREE.Vector3();

export class TransformModal {
  constructor(editor) {
    this.editor = editor;
    this.active = false;
  }

  // target: { pivot: Vector3 world, orientation: Quaternion (ejes locales), apply(deltaWorld: Matrix4, info), cancel(), commit(), onWheel?(dir) }
  start(kind, target, mouse, opts = {}) {
    const ed = this.editor;
    this.kind = kind; this.target = target; this.opts = opts;
    this.axis = opts.axis || null; this.axisSpace = opts.axisSpace || 'global';
    this.numeric = ''; this.active = true;
    this.startMouse = mouse.clone(); this.mouse = mouse.clone();
    this.pivot = target.pivot.clone();
    this.sp = this.toScreen(this.pivot);
    this.prevAngle = null; this.angleAcc = 0;
    ed.controls.enabled = false;
    this.updateAxisLine();
    this.update();
    ed.emit('modal', this.status());
  }

  toScreen(p) {
    const ed = this.editor, r = ed.renderer.domElement.getBoundingClientRect();
    const v = p.clone().project(ed.camera);
    return new THREE.Vector2((v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height);
  }
  ray(m) {
    const ed = this.editor, r = ed.renderer.domElement.getBoundingClientRect();
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(m.x / r.width * 2 - 1, -(m.y / r.height) * 2 + 1), ed.camera); return rc.ray;
  }

  axisVec() {
    if (!this.axis) return null;
    if (this.axisSpace === 'normal') return this.opts.normal ? this.opts.normal.clone().normalize() : null;
    const v = V(); v.setComponent('xyz'.indexOf(this.axis), 1);
    if (this.axisSpace === 'local' && this.target.orientation) v.applyQuaternion(this.target.orientation);
    return v;
  }

  setAxis(a) {
    if (this.axis === a) { if (this.axisSpace === 'global') this.axisSpace = 'local'; else { this.axis = null; this.axisSpace = 'global'; } }
    else { this.axis = a; this.axisSpace = 'global'; }
    this.updateAxisLine(); this.update();
  }

  updateAxisLine() {
    const ed = this.editor;
    if (this.axisLine) { ed.overlay.remove(this.axisLine); this.axisLine.geometry.dispose(); this.axisLine = null; }
    const a = this.axisVec(); if (!a) return;
    const col = this.axisSpace === 'normal' ? 0xffd040 : ({ x: 0xff4060, y: 0x80ff40, z: 0x4080ff })[this.axis];
    const g = new THREE.BufferGeometry().setFromPoints([this.pivot.clone().addScaledVector(a, -1000), this.pivot.clone().addScaledVector(a, 1000)]);
    this.axisLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, depthTest: false }));
    this.axisLine.renderOrder = 998; ed.overlay.add(this.axisLine);
  }

  onMouseMove(m, ev) { this.mouse.copy(m); this.ctrl = ev.ctrlKey; this.shift = ev.shiftKey; this.update(); }

  onKey(ev) {
    const k = ev.key.toLowerCase();
    if (k === 'escape') { this.cancel(); return true; }
    if (k === 'enter' || k === ' ') { this.confirm(); return true; }
    if (k === 'x' || k === 'y' || k === 'z') { this.setAxis(k); return true; }
    if (k === 'n' && this.opts.normal) { this.axis = 'n'; this.axisSpace = 'normal'; this.updateAxisLine(); this.update(); return true; }
    if (/^[0-9.]$/.test(ev.key) || (ev.key === '-' )) { if (ev.key === '-') this.numeric = this.numeric.startsWith('-') ? this.numeric.slice(1) : '-' + this.numeric; else this.numeric += ev.key; this.update(); return true; }
    if (k === 'backspace') { this.numeric = this.numeric.slice(0, -1); this.update(); return true; }
    if (k === 'g' || k === 'r' || k === 's') {
      if (k !== this.kind[0]) { const kinds = { g: 'grab', r: 'rotate', s: 'scale' }; this.kind = kinds[k]; this.startMouse.copy(this.mouse); this.update(); }
      return true;
    }
    return false;
  }

  onWheel(dir) { if (this.target.onWheel) { this.target.onWheel(dir); this.update(); } }

  compute() {
    const ed = this.editor, P = this.pivot, a = this.axisVec();
    const num = this.numeric !== '' && this.numeric !== '-' ? parseFloat(this.numeric) : null;
    const M = new THREE.Matrix4();
    let info = '';
    if (this.kind === 'grab') {
      const t = V();
      if (a) {
        if (num !== null) t.copy(a).multiplyScalar(num);
        else {
          const s0 = closestOnAxis(this.ray(this.startMouse), P, a), s1 = closestOnAxis(this.ray(this.mouse), P, a);
          let d = s1 - s0; if (this.ctrl) d = snap(d, this.shift ? 0.05 : 0.25);
          t.copy(a).multiplyScalar(d);
        }
      } else {
        const camDir = ed.camera.getWorldDirection(V());
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, P);
        const p0 = V(), p1 = V();
        if (this.ray(this.startMouse).intersectPlane(plane, p0) && this.ray(this.mouse).intersectPlane(plane, p1)) t.subVectors(p1, p0);
        if (this.ctrl) { const g = this.shift ? 0.05 : 0.25; t.set(snap(t.x, g), snap(t.y, g), snap(t.z, g)); }
      }
      M.makeTranslation(t.x, t.y, t.z);
      info = `Mover  Δ ${t.x.toFixed(3)}, ${t.y.toFixed(3)}, ${t.z.toFixed(3)}`;
      this.value = t;
    } else if (this.kind === 'rotate') {
      let ang;
      const viewAxis = ed.camera.isOrthographicCamera ? ed.camera.getWorldDirection(V()).negate() : ed.camera.position.clone().sub(P).normalize();
      const axis = a ? a.clone() : viewAxis.clone();
      if (num !== null) ang = THREE.MathUtils.degToRad(num);
      else {
        const v0 = this.startMouse.clone().sub(this.sp), v1 = this.mouse.clone().sub(this.sp);
        const a1 = Math.atan2(-v1.y, v1.x);
        if (this.prevAngle === null) { this.prevAngle = Math.atan2(-v0.y, v0.x); this.angleAcc = 0; }
        let d = a1 - this.prevAngle; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        this.angleAcc += d; this.prevAngle = a1;
        ang = this.angleAcc * (axis.dot(viewAxis) < 0 ? -1 : 1);
        if (this.ctrl) ang = snap(ang, THREE.MathUtils.degToRad(this.shift ? 1 : 5));
      }
      M.makeRotationAxis(axis.normalize(), ang);
      info = `Rotar  ${THREE.MathUtils.radToDeg(ang).toFixed(1)}°`;
      this.value = ang;
    } else {
      let f;
      if (num !== null) f = num;
      else { const d0 = this.startMouse.distanceTo(this.sp) || 1; f = this.mouse.distanceTo(this.sp) / d0; if (this.ctrl) f = snap(f, this.shift ? 0.01 : 0.1); }
      if (a) { const n = a.clone().normalize(); const e = n.toArray(); const k = f - 1; M.set(1 + k * e[0] * e[0], k * e[0] * e[1], k * e[0] * e[2], 0, k * e[1] * e[0], 1 + k * e[1] * e[1], k * e[1] * e[2], 0, k * e[2] * e[0], k * e[2] * e[1], 1 + k * e[2] * e[2], 0, 0, 0, 0, 1); }
      else M.makeScale(f, f, f);
      info = `Escalar  ${f.toFixed(3)}`;
      this.value = f;
    }
    const T = new THREE.Matrix4().makeTranslation(P.x, P.y, P.z), Ti = new THREE.Matrix4().makeTranslation(-P.x, -P.y, -P.z);
    const D = T.multiply(M).multiply(Ti);
    return { D, info };
  }

  update() {
    if (!this.active) return;
    const { D, info } = this.compute();
    this.target.apply(D, this);
    this.info = info;
    this.editor.emit('modal', this.status());
    this.editor.requestRender();
  }

  status() {
    if (!this.active) return null;
    const ax = this.axis ? ` | eje ${this.axis === 'n' ? 'normal' : this.axis.toUpperCase()}${this.axisSpace === 'local' ? ' (local)' : ''}` : '';
    const num = this.numeric ? ` | valor: ${this.numeric}` : '';
    const extra = this.target.statusExtra ? ' | ' + this.target.statusExtra() : '';
    return `${this.info || ''}${ax}${num}${extra}   —  Clic/Enter confirmar · Esc/Clic der. cancelar · X/Y/Z eje · Ctrl ajustar`;
  }

  confirm() { if (!this.active) return; this.end(); this.target.commit?.(); this.editor.emit('modal', null); }
  cancel() { if (!this.active) return; this.end(); this.target.cancel?.(); this.editor.emit('modal', null); }
  end() {
    this.active = false; this.editor.controls.enabled = true;
    if (this.axisLine) { this.editor.overlay.remove(this.axisLine); this.axisLine = null; }
    this.editor.requestRender();
  }
}

function snap(x, g) { return Math.round(x / g) * g; }

// parámetro s del punto de la recta (P + s·a) más cercano al rayo
function closestOnAxis(ray, P, a) {
  const w0 = P.clone().sub(ray.origin);
  const b = a.dot(ray.direction), d = a.dot(w0), e = ray.direction.dot(w0);
  const den = 1 - b * b; if (Math.abs(den) < 1e-6) return 0;
  return (b * e - d) / den;
}

// ---- objetivo para modo objeto ----
export function objectTransformTarget(editor, objs) {
  const ed = editor;
  const init = objs.map(o => ({ o, world: o.node.matrixWorld.clone(), pos: o.node.position.clone(), quat: o.node.quaternion.clone(), scl: o.node.scale.clone() }));
  const pivot = V();
  if (ed.pivotMode === 'cursor') pivot.copy(ed.cursor);
  else { objs.forEach(o => pivot.add(o.node.getWorldPosition(V()))); pivot.multiplyScalar(1 / Math.max(1, objs.length)); }
  const active = ed.activeObj && objs.includes(ed.activeObj) ? ed.activeObj : objs[0];
  const individual = ed.pivotMode === 'individual';
  return {
    pivot, orientation: active ? active.node.getWorldQuaternion(new THREE.Quaternion()) : null,
    apply(D, modal) {
      for (const it of init) {
        let Dm = D;
        if (individual && modal.kind !== 'grab') { const p = V().setFromMatrixPosition(it.world); const T = new THREE.Matrix4().makeTranslation(p.x - modal.pivot.x, p.y - modal.pivot.y, p.z - modal.pivot.z); Dm = T.clone().multiply(D).multiply(T.clone().invert()); }
        const W = Dm.clone().multiply(it.world);
        const parentInv = it.o.node.parent ? it.o.node.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
        W.premultiply(parentInv).decompose(it.o.node.position, it.o.node.quaternion, it.o.node.scale);
      }
      ed.emit('transform');
    },
    cancel() { for (const it of init) { it.o.node.position.copy(it.pos); it.o.node.quaternion.copy(it.quat); it.o.node.scale.copy(it.scl); } ed.changed('transform'); },
    commit() { ed.rebuildDependents(objs); ed.changed('transform'); },
  };
}
