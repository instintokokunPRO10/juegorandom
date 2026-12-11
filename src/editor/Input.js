// Ratón y teclado (atajos estilo Blender)
import * as THREE from 'three';
import { TransformModal, objectTransformTarget } from './TransformModal.js';
import { runOperator } from './operators.js';
import { BRUSHES } from './SculptMode.js';

const V = () => new THREE.Vector3();

export class Input {
  constructor(editor, ui) {
    this.ed = editor; this.ui = ui;
    this.modal = new TransformModal(editor);
    this.paramModal = null;
    this.mouse = new THREE.Vector2(); this.ndc = new THREE.Vector2();
    const el = this.el = editor.renderer.domElement;
    this.box = document.createElement('div'); this.box.className = 'select-box'; editor.container.appendChild(this.box);
    el.addEventListener('pointerdown', e => this.down(e));
    window.addEventListener('pointermove', e => this.move(e));
    window.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('wheel', e => this.wheel(e), { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('dblclick', e => this.dbl(e));
    window.addEventListener('keydown', e => this.key(e));
    window.addEventListener('keyup', e => { if (e.key === 'Alt') this.ed.controls.mouseButtons.LEFT = null; });
    this.initGizmo();
  }

  setMouse(e) {
    const r = this.el.getBoundingClientRect();
    this.mouse.set(e.clientX - r.left, e.clientY - r.top);
    this.ndc.set(this.mouse.x / r.width * 2 - 1, -(this.mouse.y / r.height) * 2 + 1);
    return this.mouse;
  }

  // ------------------------------------------------------------------ gizmo
  initGizmo() {
    const ed = this.ed, g = ed.gizmo;
    g.addEventListener('mouseDown', () => {
      ed.pushUndo('Transformar');
      if (ed.mode === 'edit') {
        this.gz = { target: ed.edit.transformTarget(), init: ed.gizmoTarget.matrixWorld.clone() };
      } else {
        const a = ed.activeObj; a.node.updateMatrixWorld(true);
        this.gz = { active: a, init: a.node.matrixWorld.clone(), others: Array.from(ed.selected).filter(o => o !== a).map(o => { o.node.updateMatrixWorld(true); return { o, w: o.node.matrixWorld.clone() }; }) };
      }
    });
    g.addEventListener('objectChange', () => {
      if (!this.gz) return;
      if (ed.mode === 'edit') { ed.gizmoTarget.updateMatrixWorld(true); const D = ed.gizmoTarget.matrixWorld.clone().multiply(this.gz.init.clone().invert()); this.gz.target.apply(D); }
      else {
        const a = this.gz.active; a.node.updateMatrixWorld(true);
        const D = a.node.matrixWorld.clone().multiply(this.gz.init.clone().invert());
        for (const { o, w } of this.gz.others) { const W = D.clone().multiply(w); if (o.node.parent) W.premultiply(o.node.parent.matrixWorld.clone().invert()); W.decompose(o.node.position, o.node.quaternion, o.node.scale); }
        ed.emit('transform');
      }
    });
    g.addEventListener('mouseUp', () => {
      if (!this.gz) return;
      if (ed.mode === 'edit') { this.gz.target.commit(); ed.updateGizmo(); }
      else { ed.rebuildDependents(ed.selected); ed.changed('transform'); }
      this.gz = null;
    });
  }

  // ------------------------------------------------------------------ ratón
  down(e) {
    const ed = this.ed; this.setMouse(e); this.el.focus();
    if (this.modal.active) { if (e.button === 0) this.modal.confirm(); else if (e.button === 2) this.cancelModal(); e.preventDefault(); return; }
    if (this.paramModal) { if (e.button === 0) this.paramModal.confirm(); else this.paramModal.cancel(); return; }
    if (e.button === 2 && e.shiftKey) { const p = ed.raycastScene(this.ndc); if (p) { ed.cursor.copy(p); ed.requestRender(); } return; }
    if (e.button !== 0 || e.altKey) return;
    if (ed.gizmo.object && ed.gizmo.axis) return; // arrastrando gizmo
    if (ed.mode === 'sculpt' || ed.mode === 'paint') {
      if (ed.sculpt.beginStroke(this.ndc, e, this.mouse.clone())) { this.stroking = true; ed.controls.enabled = false; }
      return;
    }
    this.press = { x: this.mouse.x, y: this.mouse.y, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, dragging: false, e };
  }

  move(e) {
    const ed = this.ed; this.setMouse(e);
    if (this.modal.active) { this.modal.onMouseMove(this.mouse, e); return; }
    if (this.paramModal) { this.paramModal.move(this.mouse, e); return; }
    if (ed.mode === 'sculpt' || ed.mode === 'paint') {
      if (e.target === this.el || this.stroking) ed.sculpt.hover(this.ndc);
      if (this.stroking) ed.sculpt.moveStroke(this.ndc, e, this.mouse.clone());
      return;
    }
    const p = this.press; if (!p) return;
    if (!p.dragging && Math.hypot(this.mouse.x - p.x, this.mouse.y - p.y) > 5) {
      p.dragging = true;
      // con herramienta "mover" y clic sobre selección: arrastre rápido
    }
    if (p.dragging) {
      const x = Math.min(p.x, this.mouse.x), y = Math.min(p.y, this.mouse.y);
      Object.assign(this.box.style, { display: 'block', left: x + 'px', top: y + 'px', width: Math.abs(this.mouse.x - p.x) + 'px', height: Math.abs(this.mouse.y - p.y) + 'px' });
    }
  }

  up(e) {
    const ed = this.ed;
    if (this.stroking) { this.stroking = false; ed.sculpt.endStroke(); ed.controls.enabled = true; return; }
    const p = this.press; this.press = null; if (!p) return;
    this.setMouse(e); this.box.style.display = 'none';
    const mode = p.shift ? 'add' : p.ctrl ? 'sub' : 'set';
    if (p.dragging) {
      if (ed.mode === 'edit') ed.edit.boxSelect(p.x, p.y, this.mouse.x, this.mouse.y, mode);
      else this.boxSelectObjects(p.x, p.y, this.mouse.x, this.mouse.y, mode);
      return;
    }
    if (ed.mode === 'edit') { ed.edit.pick(this.mouse, this.ndc, { extend: p.shift, loop: p.alt && !p.ctrl, ring: p.alt && p.ctrl }); return; }
    const hit = ed.pickObject(this.ndc);
    if (!hit) { if (!p.shift) ed.selectAll(false); return; }
    if (p.shift) ed.toggleSelect(hit.obj); else ed.selectOnly(hit.obj);
  }

  dbl(e) {
    const ed = this.ed; this.setMouse(e);
    if (ed.mode === 'object') { const h = ed.pickObject(this.ndc); if (h && h.obj.type === 'mesh') { ed.selectOnly(h.obj); ed.setMode('edit'); } }
  }

  boxSelectObjects(x0, y0, x1, y1, mode) {
    const ed = this.ed, r = this.el.getBoundingClientRect();
    const [ax, bx, ay, by] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    if (mode === 'set') ed.selected.clear();
    for (const o of ed.objects) {
      if (!o.visible) continue;
      const c = o.type === 'mesh' ? new THREE.Box3().setFromObject(o.node).getCenter(V()) : o.node.getWorldPosition(V());
      const v = c.project(ed.camera); const x = (v.x + 1) / 2 * r.width, y = (1 - v.y) / 2 * r.height;
      if (x >= ax && x <= bx && y >= ay && y <= by && v.z < 1) { if (mode === 'sub') ed.selected.delete(o); else { ed.selected.add(o); ed.activeObj = o; } }
    }
    if (!ed.selected.has(ed.activeObj)) ed.activeObj = Array.from(ed.selected).pop() || null;
    ed.updateGizmo(); ed.changed('selection');
  }

  wheel(e) {
    if (this.modal.active) { e.preventDefault(); this.modal.onWheel(Math.sign(e.deltaY)); return; }
    if ((this.ed.mode === 'sculpt' || this.ed.mode === 'paint') && e.ctrlKey) { e.preventDefault(); const s = this.ed.sculpt.settings; s.radius = Math.max(5, Math.min(400, s.radius * (e.deltaY > 0 ? 0.9 : 1.1))); this.ed.emit('sculpt-settings'); this.ed.sculpt.hover(this.ndc); }
  }

  // ------------------------------------------------------------------ modales
  startTransform(kind, opts = {}) {
    const ed = this.ed;
    if (ed.mode === 'sculpt' || ed.mode === 'paint') return;
    let target;
    if (ed.mode === 'edit') { if (!ed.edit.selV.size) return; if (!opts.noUndo) ed.pushUndo(kind); target = ed.edit.transformTarget(); }
    else { const objs = Array.from(ed.selected); if (!objs.length) return; if (!opts.noUndo) ed.pushUndo(kind); target = objectTransformTarget(ed, objs); }
    const origCancel = target.cancel;
    target.cancel = () => { origCancel.call(target); if (opts.onCancel) opts.onCancel(); else ed.undoStack.pop(); };
    ed.gizmo.detach();
    const origCommit = target.commit;
    target.commit = () => { origCommit?.call(target); ed.updateGizmo(); ed.changed('transform'); };
    this.modal.start(kind, target, this.mouse.clone(), opts);
  }
  cancelModal() { this.modal.cancel(); this.ed.updateGizmo(); }

  startParamModal(label, opName, param, fn, { base = 0, scale = 0.01, min = 0, max = Infinity } = {}) {
    const ed = this.ed; const E = ed.edit;
    ed.pushUndo(label);
    const apply = E.paramOp(fn);
    const center = E.selectionCenterWorld(); if (!center) { ed.undoStack.pop(); return; }
    const sc = center.clone().project(ed.camera); const r = this.el.getBoundingClientRect();
    const sp = new THREE.Vector2((sc.x + 1) / 2 * r.width, (1 - sc.y) / 2 * r.height);
    const d0 = this.mouse.distanceTo(sp);
    const camD = ed.camera.position.distanceTo(center);
    const self = this; let value = base; let numeric = '';
    const run = () => { try { apply(value); } catch (err) { ed.emit('message', err.message); } ed.emit('modal', `${label}: ${value.toFixed(3)}${numeric ? ' (' + numeric + ')' : ''}  — clic/Enter confirmar · Esc cancelar`); };
    this.paramModal = {
      move(m, e) { if (numeric) return; value = Math.min(max, Math.max(min, base + (m.distanceTo(sp) - d0) * scale * camD * (e.shiftKey ? 0.1 : 1))); if (e.ctrlKey) value = Math.round(value * 20) / 20; run(); },
      key(e) {
        if (/^[0-9.]$/.test(e.key)) { numeric += e.key; value = parseFloat(numeric) || 0; run(); return true; }
        if (e.key === 'Backspace') { numeric = numeric.slice(0, -1); value = parseFloat(numeric) || 0; run(); return true; }
        if (e.key === 'Enter') { this.confirm(); return true; } if (e.key === 'Escape') { this.cancel(); return true; } return false;
      },
      confirm() { self.paramModal = null; ed.emit('modal', null); ed.lastOp = { name: opName, params: { [param]: value } }; ed.emit('lastop', ed.lastOp); E.refresh(true); },
      cancel() { self.paramModal = null; ed.emit('modal', null); ed.undo(); ed.redoStack.pop(); },
    };
    run();
  }

  // ------------------------------------------------------------------ teclado
  key(e) {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const ed = this.ed, k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey, alt = e.altKey;
    if (this.ui.handleKey && this.ui.handleKey(e)) return;
    if (this.modal.active) { if (this.modal.onKey(e)) { if (k === 'escape') this.ed.updateGizmo(); e.preventDefault(); } return; }
    if (this.paramModal) { if (this.paramModal.key(e)) e.preventDefault(); return; }
    if (e.key === 'Alt') { ed.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE; }
    const run = (name, p) => { try { return runOperator(ed, name, p); } catch (err) { ed.emit('message', '⚠ ' + err.message); } };
    const done = () => { e.preventDefault(); e.stopPropagation(); };

    // globales
    if (ctrl && k === 'z') { shift ? ed.redo() : ed.undo(); return done(); }
    if (ctrl && k === 'y') { ed.redo(); return done(); }
    if (ctrl && k === 's') { this.ui.saveProject(); return done(); }
    if (ctrl && k === 'o') { this.ui.openProject(); return done(); }
    if (k === 'f3' || (ctrl && k === 'k')) { this.ui.openSearch(); return done(); }
    if (k === 'tab') { ed.setMode(ed.mode === 'edit' ? 'object' : (ed.mode === 'object' ? 'edit' : 'object')); return done(); }
    if (alt && k === 'z') { ed.setXray(!ed.xray); if (ed.mode === 'edit') ed.edit.buildOverlays(); return done(); }
    if (k === 'z' && !ctrl) { const order = ['solid', 'material', 'wireframe']; ed.setViewShading(order[(order.indexOf(ed.viewShading) + 1) % 3]); return done(); }
    if (e.code === 'Numpad1') { ed.viewAxis(ctrl ? 'back' : 'front'); return done(); }
    if (e.code === 'Numpad3') { ed.viewAxis(ctrl ? 'left' : 'right'); return done(); }
    if (e.code === 'Numpad7') { ed.viewAxis(ctrl ? 'bottom' : 'top'); return done(); }
    if (e.code === 'Numpad5') { ed.setCamera(!ed.camera.isOrthographicCamera); return done(); }
    if (e.code === 'NumpadDecimal' || k === 'home') { ed.frameObjects(k === 'home' ? ed.objects.filter(o => o.visible) : null); return done(); }
    if (k === 'n' && !ctrl && !shift && ed.mode !== 'sculpt') { this.ui.togglePanel('right'); return done(); }
    if (k === 't' && !ctrl && !shift && ed.mode !== 'sculpt') { this.ui.togglePanel('left'); return done(); }
    if (k === 'f2') { this.ui.rename(); return done(); }

    if (ed.mode === 'sculpt' || ed.mode === 'paint') return this.sculptKey(e, k, ctrl, shift, alt, done);

    if (k === 'g' && !ctrl) { this.startTransform('grab'); return done(); }
    if (k === 'r' && !ctrl) { this.startTransform('rotate'); return done(); }
    if (k === 's' && !ctrl) { this.startTransform('scale'); return done(); }
    if (k === 'a' && !ctrl) { if (shift) { this.ui.openAddMenu(this.mouse); return done(); } if (ed.mode === 'edit') ed.edit.selectAll(!alt); else ed.selectAll(!alt); return done(); }
    if (ctrl && k === 'i') { ed.mode === 'edit' ? ed.edit.invert() : (() => { const ns = new Set(ed.objects.filter(o => o.visible && !ed.selected.has(o))); ed.selected = ns; ed.activeObj = Array.from(ns)[0] || null; ed.updateGizmo(); ed.changed('selection'); })(); return done(); }
    if (k === 'b' && !ctrl) { this.ui.message('Arrastra con el botón izquierdo para seleccionar en caja'); return done(); }

    if (ed.mode === 'object') {
      if (k === 'x' || k === 'delete') { run('delete_objects'); return done(); }
      if (shift && k === 'd') { run('duplicate_objects'); this.startTransform('grab', { noUndo: true }); return done(); }
      if (ctrl && k === 'j') { run('join'); return done(); }
      if (ctrl && k === 'a') { run('apply_transform'); return done(); }
      if (ctrl && k === 'p') { run('set_parent'); return done(); }
      if (alt && k === 'p') { run('clear_parent'); return done(); }
      if (k === 'h' && !alt) { run('hide', { unselected: shift }); return done(); }
      if (k === 'h' && alt) { run('unhide'); return done(); }
      if (ctrl && /^[0-5]$/.test(e.key)) { const o = ed.activeObj; if (o && o.type === 'mesh') { const md = o.modifiers.find(m => m.type === 'subdivision'); if (md) { ed.pushUndo('Subdivisión'); md.levels = +e.key; o.touch(); o.rebuild(); ed.changed('modifiers'); } else run('add_modifier', { type: 'subdivision', levels: +e.key }); } return done(); }
      if (shift && k === 'c') { run('cursor_to_origin'); ed.frameObjects(ed.objects.filter(o => o.visible)); return done(); }
      if (shift && k === 's') { this.ui.openSnapMenu(this.mouse); return done(); }
      if (k === '.' ) { this.ui.openPivotMenu(this.mouse); return done(); }
      return;
    }

    // modo edición
    const E = ed.edit;
    if (!ctrl && !alt && k === '1') { E.setSelectMode('vert'); return done(); }
    if (!ctrl && !alt && k === '2') { E.setSelectMode('edge'); return done(); }
    if (!ctrl && !alt && k === '3') { E.setSelectMode('face'); return done(); }
    if (k === 'e' && !ctrl) {
      ed.pushUndo('Extruir');
      try {
        const r = alt ? (() => { const fs = E.faces(); const res = E.extrude(true); return res; })() : E.extrude(false);
        if (r.kind === 'faces' && r.normal) this.startTransform('grab', { noUndo: true, axis: 'n', axisSpace: alt ? 'normal' : 'normal', normal: r.normal, onCancel: () => { ed.undo(); ed.redoStack.pop(); } });
        else this.startTransform('grab', { noUndo: true, onCancel: () => { ed.undo(); ed.redoStack.pop(); } });
      } catch (err) { ed.undoStack.pop(); ed.emit('message', '⚠ ' + err.message); }
      return done();
    }
    if (k === 'i' && !ctrl) { if (!E.faces().length) { ed.emit('message', 'Selecciona caras'); return done(); } this.startParamModal('Insertar', 'inset', 'thickness', (m, v) => { const fs = E.faces(); import_ops().insetFaces(m, fs, v, shift || alt ? true : false); return { select: { faces: fs } }; }, { base: 0, scale: 0.0015 }); return done(); }
    if (ctrl && k === 'b') { if (!E.edgeKeys().length) { ed.emit('message', 'Selecciona aristas'); return done(); } const keys = new Set(E.edgeKeys()); this.startParamModal('Biselar', 'bevel_edges', 'width', (m, v) => { import_ops().bevelEdges(m, keys, Math.max(0.0005, v)); return { select: { verts: [] } }; }, { base: 0.02, scale: 0.0012, min: 0.0005 }); return done(); }
    if (ctrl && k === 'r') {
      // usa la arista bajo el cursor si existe
      const prevMode = E.selectMode; E.setSelectMode('edge'); E.pick(this.mouse, this.ndc, {}); if (!E.selE.size) { E.setSelectMode(prevMode); ed.emit('message', 'Pasa el cursor sobre una arista'); return done(); }
      run('loopcut', { cuts: 1 }); return done();
    }
    if (k === 'x' || k === 'delete') { this.ui.openDeleteMenu(this.mouse); return done(); }
    if (k === 'm' && !ctrl) { run('merge', { mode: 'center' }); return done(); }
    if (k === 'f' && !ctrl) { run(E.edgeKeys().length >= 2 && E.selectMode === 'edge' && E.faces().length === 0 && E.verts().length > 3 && false ? 'bridge' : 'fill'); return done(); }
    if (k === 'l' && !ctrl) { E.pickLinked(this.ndc, shift); return done(); }
    if (ctrl && k === 'l') { E.selectLinked(); return done(); }
    if (ctrl && (e.key === '+' || e.code === 'NumpadAdd')) { E.growShrink(true); return done(); }
    if (ctrl && (e.key === '-' || e.code === 'NumpadSubtract')) { E.growShrink(false); return done(); }
    if (shift && k === 'n') { run('recalc_normals'); return done(); }
    if (k === 'p' && !ctrl) { run('separate'); return done(); }
    if (shift && k === 'd') { run('duplicate_elements'); this.startTransform('grab', { noUndo: true }); return done(); }
    if (k === 'o') { E.proportional = !E.proportional; ed.emit('message', 'Edición proporcional: ' + (E.proportional ? 'SÍ' : 'NO')); ed.emit('edit-selection'); return done(); }
    if (k === 'w' && !ctrl) { run('subdivide', { iterations: 1 }); return done(); }
    if (k === 'j' && !ctrl) { run('dissolve'); return done(); }
    if (shift && k === 's') { this.ui.openSnapMenu(this.mouse); return done(); }
  }

  sculptKey(e, k, ctrl, shift, alt, done) {
    const ed = this.ed, S = ed.sculpt, set = S.settings;
    if (k === '[' || k === ']') { if (shift) set.strength = Math.max(0.01, Math.min(1, set.strength + (k === ']' ? 0.05 : -0.05))); else set.radius = Math.max(5, Math.min(400, set.radius * (k === ']' ? 1.15 : 0.87))); ed.emit('sculpt-settings'); S.hover(this.ndc); return done(); }
    if (k === 'f' && !ctrl) { set.radius = Math.max(5, Math.min(400, set.radius * (shift ? 0.8 : 1.25))); ed.emit('sculpt-settings'); S.hover(this.ndc); return done(); }
    if (alt && k === 'm') { S.clearMask(); return done(); }
    if (ctrl && k === 'i') { S.invertMask(); return done(); }
    if (ed.mode === 'sculpt') {
      for (const [id, b] of Object.entries(BRUSHES)) {
        if (!b.key) continue;
        const want = b.key.startsWith('shift+') ? (shift && k === b.key.slice(6)) : (!shift && !ctrl && !alt && k === b.key);
        if (want) { S.brush = id; ed.emit('sculpt-settings'); return done(); }
      }
    }
  }
}

import * as OPS from '../core/ops.js';
function import_ops() { return OPS; }
