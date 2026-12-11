// Registro de operadores: usados por menús, atajos, panel "Ajustar última operación", scripts y MCP
import * as THREE from 'three';
import * as ops from '../core/ops.js';
import { createPrimitive, PRIMITIVES } from '../core/primitives.js';
import { makeModifier, evaluateModifiers, MODIFIERS } from '../core/modifiers.js';
import { PolyMesh } from '../core/PolyMesh.js';

const V = () => new THREE.Vector3();

function meshSel(ed) { return Array.from(ed.selected).filter(o => o.type === 'mesh'); }
function edit(ed) { if (ed.mode !== 'edit') throw new Error('Requiere modo Edición (Tab)'); return ed.edit; }
function activeMesh(ed) { const o = ed.activeObj; if (!o || o.type !== 'mesh') throw new Error('Selecciona una malla'); return o; }

export const OPERATORS = {
  // ------------------------------------------------------------ añadir
  add_primitive: {
    label: 'Añadir primitiva', mode: 'object',
    params: (p) => ({ type: 'cube', ...(PRIMITIVES[p?.type || 'cube']?.params || {}) }),
    run(ed, p) {
      const { type, name, ...rest } = p;
      const mesh = createPrimitive(type, rest);
      return ed.add({ type: 'mesh', name: name || PRIMITIVES[type].label.split(' ')[0], mesh, position: ed.cursor.toArray(), shading: ['cube', 'plane', 'grid', 'pyramid', 'stairs', 'gear'].includes(type) ? 'flat' : 'auto' });
    },
  },
  add_light: { label: 'Añadir luz', params: { kind: 'point', intensity: 3, color: '#ffffff' }, run(ed, p) { return ed.add({ type: 'light', name: 'Luz', light: { kind: p.kind, intensity: p.intensity, color: p.color }, position: ed.cursor.clone().add(V().set(0, p.kind === 'sun' ? 6 : 3, 0)).toArray() }); } },
  add_empty: { label: 'Añadir vacío', params: {}, run(ed) { return ed.add({ type: 'empty', name: 'Vacío', position: ed.cursor.toArray() }); } },

  // ------------------------------------------------------------ objeto
  delete_objects: { label: 'Eliminar', mode: 'object', params: {}, run(ed) { Array.from(ed.selected).forEach(o => ed.remove(o)); } },
  duplicate_objects: {
    label: 'Duplicar', mode: 'object', params: { linked: false },
    run(ed) {
      const out = [];
      for (const o of Array.from(ed.selected)) {
        const d = o.serialize(); const opts = { ...d, id: undefined, name: o.name };
        if (o.type === 'mesh') { opts.mesh = o.mesh.clone(); opts.modifiers = JSON.parse(JSON.stringify(o.modifiers)); }
        opts.position = o.node.position.toArray(); opts.rotation = [o.node.rotation.x, o.node.rotation.y, o.node.rotation.z]; opts.scale = o.node.scale.toArray();
        const n = ed.add(opts, { select: false }); out.push(n);
      }
      ed.selected = new Set(out); ed.activeObj = out[out.length - 1] || null; ed.updateGizmo(); ed.changed('selection');
      return out;
    },
  },
  join: {
    label: 'Unir (Ctrl+J)', mode: 'object', params: {},
    run(ed) {
      const t = activeMesh(ed); const others = meshSel(ed).filter(o => o !== t);
      if (!others.length) throw new Error('Selecciona varias mallas (la activa recibe la unión)');
      t.node.updateMatrixWorld(true); const inv = t.node.matrixWorld.clone().invert();
      for (const o of others) { o.node.updateMatrixWorld(true); const em = evaluateModifiers(o, o.mesh); ops.joinMeshes(t.mesh, em, inv.clone().multiply(o.node.matrixWorld)); ed.remove(o); }
      t.touch(); t.rebuild(); ed.selectOnly(t);
    },
  },
  apply_transform: {
    label: 'Aplicar transformación (Ctrl+A)', mode: 'object', params: { location: false, rotation: true, scale: true },
    run(ed, p) {
      for (const o of meshSel(ed)) {
        const n = o.node; const pos = n.position.clone(), q = n.quaternion.clone(), s = n.scale.clone();
        const M = new THREE.Matrix4().compose(p.location ? pos : V(), p.rotation ? q : new THREE.Quaternion(), p.scale ? s : V().set(1, 1, 1));
        ops.transformMesh(o.mesh, M);
        if (p.location) n.position.set(0, 0, 0); if (p.rotation) n.quaternion.identity(); if (p.scale) n.scale.set(1, 1, 1);
        if (M.determinant() < 0) ops.flipFaces(o.mesh);
        o.touch(); o.rebuild();
      }
    },
  },
  origin_to_geometry: {
    label: 'Origen a geometría', mode: 'object', params: { where: 'center' },
    run(ed, p) {
      for (const o of meshSel(ed)) {
        const b = o.mesh.bbox(); const c = b.getCenter(V()); if (p.where === 'bottom') c.y = b.min.y;
        ops.transformMesh(o.mesh, new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
        o.node.position.add(c.applyQuaternion(o.node.quaternion).multiply(o.node.scale));
        o.touch(); o.rebuild();
      }
    },
  },
  origin_to_cursor: {
    label: 'Origen al cursor 3D', mode: 'object', params: {},
    run(ed) {
      for (const o of meshSel(ed)) {
        o.node.updateMatrixWorld(true); const local = ed.cursor.clone().applyMatrix4(o.node.matrixWorld.clone().invert());
        ops.transformMesh(o.mesh, new THREE.Matrix4().makeTranslation(-local.x, -local.y, -local.z));
        o.node.position.add(local.applyQuaternion(o.node.quaternion).multiply(o.node.scale)); o.touch(); o.rebuild();
      }
    },
  },
  shade: { label: 'Sombreado', params: { shading: 'smooth', angle: 35 }, run(ed, p) { for (const o of meshSel(ed).concat(ed.mode !== 'object' && ed.activeObj ? [ed.activeObj] : [])) { o.shading = p.shading; o.autoAngle = p.angle; o.touch(); o.rebuild(); } } },
  convert_to_mesh: {
    label: 'Aplicar todos los modificadores', mode: 'object', params: {},
    run(ed) { for (const o of meshSel(ed)) { o.mesh = evaluateModifiers(o, o.mesh); o.modifiers = []; o.touch(); o.rebuild(); } },
  },
  add_modifier: {
    label: 'Añadir modificador', params: (p) => ({ type: 'subdivision', ...(MODIFIERS[p?.type || 'subdivision']?.params || {}) }),
    run(ed, p) { const { type, object, ...rest } = p; const o = object ? ed.get(object) : activeMesh(ed); const md = makeModifier(type, rest); o.modifiers.push(md); if (type === 'boolean' && md.hideTarget && md.target) { const t = ed.byName(md.target); if (t) { t.visible = false; t.node.visible = false; } } o.touch(); o.rebuild(); return md; },
  },
  apply_modifier: {
    label: 'Aplicar modificador', params: { index: 0 },
    run(ed, p) { const o = activeMesh(ed); const i = p.index | 0; if (!o.modifiers[i]) throw new Error('Índice inválido'); const pre = o.modifiers.slice(0, i + 1); const rest = o.modifiers.slice(i + 1); const keep = o.modifiers; o.modifiers = pre; o.mesh = evaluateModifiers(o, o.mesh); o.modifiers = rest; o.touch(); o.rebuild(); },
  },
  remove_modifier: { label: 'Quitar modificador', params: { index: 0 }, run(ed, p) { const o = activeMesh(ed); o.modifiers.splice(p.index | 0, 1); o.touch(); o.rebuild(); } },
  boolean: {
    label: 'Booleana', mode: 'object', params: { operation: 'difference', keepCutters: false },
    run(ed, p) {
      const t = activeMesh(ed); const cutters = meshSel(ed).filter(o => o !== t);
      if (!cutters.length) throw new Error('Selecciona el cortador y después (Mayús+clic) el objeto base activo');
      let m = evaluateModifiers(t, t.mesh); t.node.updateMatrixWorld(true);
      for (const c of cutters) { c.node.updateMatrixWorld(true); m = ops.booleanOp({ mesh: m, matrix: t.node.matrixWorld.clone() }, { mesh: c.evaluated, matrix: c.node.matrixWorld.clone() }, p.operation); if (!p.keepCutters) ed.remove(c); }
      t.mesh = m; t.modifiers = []; t.touch(); t.rebuild(); ed.selectOnly(t);
    },
  },
  set_parent: { label: 'Emparentar (Ctrl+P)', mode: 'object', params: {}, run(ed) { const p = ed.activeObj; if (!p) return; for (const o of ed.selected) if (o !== p) ed.setParent(o, p); } },
  clear_parent: { label: 'Quitar parentesco', mode: 'object', params: {}, run(ed) { for (const o of ed.selected) ed.setParent(o, null); } },
  hide: { label: 'Ocultar', mode: 'object', params: { unselected: false }, run(ed, p) { const list = p.unselected ? ed.objects.filter(o => !ed.selected.has(o)) : Array.from(ed.selected); list.forEach(o => { o.visible = false; o.node.visible = false; }); ed.selectAll(false); } },
  unhide: { label: 'Mostrar todo', mode: 'object', params: {}, run(ed) { ed.objects.forEach(o => { if (!o.visible) { o.visible = true; o.node.visible = true; } }); } },
  cursor_to_selected: { label: 'Cursor a selección', params: {}, run(ed) { const c = ed.mode === 'edit' ? ed.edit.selectionCenterWorld() : (ed.activeObj ? ed.activeObj.node.getWorldPosition(V()) : null); if (c) ed.cursor.copy(c); } },
  cursor_to_origin: { label: 'Cursor al origen', params: {}, run(ed) { ed.cursor.set(0, 0, 0); } },
  selection_to_cursor: { label: 'Selección a cursor', mode: 'object', params: {}, run(ed) { for (const o of ed.selected) { const p = ed.cursor.clone(); if (o.node.parent) o.node.parent.worldToLocal(p); o.node.position.copy(p); } } },
  mirror_object: { label: 'Reflejar objeto', mode: 'object', params: { axis: 'x' }, run(ed, p) { for (const o of meshSel(ed)) { const k = 'xyz'.indexOf(p.axis); const s = V().set(1, 1, 1); s.setComponent(k, -1); ops.transformMesh(o.mesh, new THREE.Matrix4().makeScale(s.x, s.y, s.z)); ops.flipFaces(o.mesh); o.touch(); o.rebuild(); } } },

  // ------------------------------------------------------------ malla (edición)
  extrude_by: {
    label: 'Extruir', mode: 'edit', params: { distance: 0.5, individual: false },
    run(ed, p) { const E = edit(ed); const m = E.mesh; const fs = E.faces(); if (!fs.length) throw new Error('Selecciona caras'); const r = ops.extrudeFacesBy(m, fs, p.distance, p.individual); E.refresh(true); E.setSelection({ faces: fs }); },
  },
  inset: { label: 'Insertar caras (I)', mode: 'edit', params: { thickness: 0.1, depth: 0, individual: false }, run(ed, p) { const E = edit(ed); const fs = E.requireFaces(); ops.insetFaces(E.mesh, fs, p.thickness, p.individual, p.depth); E.refresh(true); E.setSelection({ faces: fs }); } },
  bevel_faces: { label: 'Biselar caras', mode: 'edit', params: { width: 0.1, height: 0.1 }, run(ed, p) { const E = edit(ed); const fs = E.requireFaces(); ops.bevelFaces(E.mesh, fs, p.width, p.height); E.refresh(true); E.setSelection({ faces: fs }); } },
  bevel_edges: {
    label: 'Biselar aristas (Ctrl+B)', mode: 'edit', params: { width: 0.08 },
    run(ed, p) { const E = edit(ed); const keys = new Set(E.edgeKeys()); if (!keys.size) throw new Error('Selecciona aristas'); ops.bevelEdges(E.mesh, keys, p.width); E.selectAll(false); E.refresh(true); },
  },
  subdivide: { label: 'Subdividir', mode: 'edit', params: { iterations: 1 }, run(ed, p) { const E = edit(ed); let fs = E.requireFaces(); for (let i = 0; i < p.iterations; i++) { fs = ops.subdivideFaces(E.mesh, fs).faces; } E.refresh(true); E.setSelection({ faces: fs }); } },
  subdivide_smooth: { label: 'Subdividir suave (toda la malla)', params: { levels: 1 }, run(ed, p) { const o = activeMesh(ed); ops.catmullClark(o.mesh, p.levels); o.touch(); o.rebuild(); if (ed.mode === 'edit') { ed.edit.selectAll(false); ed.edit.refresh(true); } if (ed.mode === 'sculpt') ed.sculpt.prepare(); } },
  loopcut: {
    label: 'Corte en bucle (Ctrl+R)', mode: 'edit', params: { cuts: 1 },
    run(ed, p) { const E = edit(ed); const es = E.edgePairs(); if (!es.length) throw new Error('Selecciona una arista (modo arista) que cruce el bucle'); const r = ops.loopCut(E.mesh, es[0][0], es[0][1], Math.max(1, p.cuts | 0)); E.refresh(true); E.setSelectMode('vert'); E.setSelection({ verts: r.verts }); },
  },
  delete_elements: {
    label: 'Eliminar', mode: 'edit', params: { what: 'auto' },
    run(ed, p) {
      const E = edit(ed); const what = p.what === 'auto' ? ({ vert: 'verts', edge: 'edges', face: 'faces' })[E.selectMode] : p.what;
      if (what === 'faces') ops.deleteFaces(E.mesh, E.faces()); else if (what === 'edges') ops.deleteEdges(E.mesh, E.edgeKeys()); else ops.deleteVerts(E.mesh, E.verts());
      E.selectAll(false); E.refresh(true);
    },
  },
  dissolve: { label: 'Disolver', mode: 'edit', params: { what: 'auto' }, run(ed, p) { const E = edit(ed); const what = p.what === 'auto' ? (E.selectMode === 'edge' ? 'edges' : 'faces') : p.what; if (what === 'edges') ops.dissolveEdges(E.mesh, E.edgeKeys()); else ops.dissolveFaces(E.mesh, E.faces()); E.selectAll(false); E.refresh(true); } },
  merge: { label: 'Fusionar (M)', mode: 'edit', params: { mode: 'center' }, run(ed, p) { const E = edit(ed); ops.mergeVerts(E.mesh, E.verts(), p.mode); E.selectAll(false); E.refresh(true); } },
  merge_by_distance: { label: 'Fusionar por distancia', params: { distance: 0.001 }, run(ed, p) { const o = activeMesh(ed); const sel = ed.mode === 'edit' && ed.edit.selV.size ? new Set(ed.edit.verts()) : null; const n = o.mesh.mergeByDistance(p.distance, sel); o.touch(); if (ed.mode === 'edit') { ed.edit.selectAll(false); ed.edit.refresh(true); } else o.rebuild(); ed.emit('message', `Fusionados ${n} vértices`); } },
  fill: { label: 'Rellenar (F)', mode: 'edit', params: {}, run(ed) { const E = edit(ed); const fi = ops.fillVerts(E.mesh, E.verts()); E.refresh(true); if (fi >= 0) E.setSelection({ faces: [fi] }); } },
  bridge: { label: 'Puentear bucles', mode: 'edit', params: {}, run(ed) { const E = edit(ed); const fs = ops.bridgeLoops(E.mesh, E.edgePairs()); E.refresh(true); E.setSelection({ faces: fs }); } },
  flip_normals: { label: 'Invertir normales', params: {}, run(ed) { const o = activeMesh(ed); ops.flipFaces(o.mesh, ed.mode === 'edit' ? ed.edit.faces() : null); o.touch(); ed.mode === 'edit' ? ed.edit.refresh(true) : o.rebuild(); } },
  recalc_normals: { label: 'Recalcular normales (Mayús+N)', params: {}, run(ed) { for (const o of ed.mode === 'edit' ? [activeMesh(ed)] : meshSel(ed)) { ops.recalcNormals(o.mesh); o.touch(); o.rebuild(); } if (ed.mode === 'edit') ed.edit.refresh(true); } },
  smooth_verts: { label: 'Suavizar vértices', params: { factor: 0.5, iterations: 2 }, run(ed, p) { const o = activeMesh(ed); ops.smoothVerts(o.mesh, ed.mode === 'edit' ? ed.edit.verts() : null, p.factor, p.iterations, false); o.touch(); ed.mode === 'edit' ? ed.edit.refresh(false) : o.rebuild(); } },
  randomize: { label: 'Aleatorizar', params: { amount: 0.05, seed: 1 }, run(ed, p) { const o = activeMesh(ed); ops.randomizeVerts(o.mesh, ed.mode === 'edit' ? ed.edit.verts() : null, p.amount, p.seed); o.touch(); ed.mode === 'edit' ? ed.edit.refresh(false) : o.rebuild(); } },
  to_sphere: { label: 'A esfera', params: { factor: 1 }, run(ed, p) { const o = activeMesh(ed); ops.toSphere(o.mesh, ed.mode === 'edit' ? ed.edit.verts() : null, p.factor); o.touch(); ed.mode === 'edit' ? ed.edit.refresh(false) : o.rebuild(); } },
  triangulate: { label: 'Triangular', params: {}, run(ed) { const o = activeMesh(ed); ops.triangulate(o.mesh, ed.mode === 'edit' ? ed.edit.faces() : null); o.touch(); ed.mode === 'edit' ? (ed.edit.selectAll(false), ed.edit.refresh(true)) : o.rebuild(); } },
  tris_to_quads: { label: 'Triángulos a cuads', params: { angle: 40 }, run(ed, p) { const o = activeMesh(ed); ops.trisToQuads(o.mesh, p.angle); o.touch(); ed.mode === 'edit' ? (ed.edit.selectAll(false), ed.edit.refresh(true)) : o.rebuild(); } },
  duplicate_elements: {
    label: 'Duplicar caras', mode: 'edit', params: {},
    run(ed) { const E = edit(ed); const fs = E.requireFaces(); const m = E.mesh; const map = new Map(); const nf = []; for (const fi of fs) { nf.push(m.f.length); m.f.push(m.f[fi].map(i => { if (!map.has(i)) map.set(i, m.addVert(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], i)); return map.get(i); })); } E.refresh(true); E.setSelection({ faces: nf }); },
  },
  separate: {
    label: 'Separar selección (P)', mode: 'edit', params: {},
    run(ed) { const E = edit(ed); const fs = E.requireFaces(); const o = E.obj; const part = ops.separateFaces(o.mesh, fs); E.selectAll(false); E.refresh(true); const n = ed.add({ type: 'mesh', name: o.name + '.sep', mesh: part, mat: { ...o.mat }, shading: o.shading, position: o.node.position.toArray(), rotation: [o.node.rotation.x, o.node.rotation.y, o.node.rotation.z], scale: o.node.scale.toArray() }, { select: false }); return n; },
  },
  mirror_mesh: { label: 'Simetrizar malla', params: { axis: 'x' }, run(ed, p) { const o = activeMesh(ed); ops.mirror(o.mesh, 'xyz'.indexOf(p.axis), 1e-4, true); o.touch(); ed.mode === 'edit' ? (ed.edit.selectAll(false), ed.edit.refresh(true)) : o.rebuild(); } },
  select_by_normal: { label: 'Seleccionar por normal', mode: 'edit', undo: false, params: { x: 0, y: 1, z: 0, threshold: 0.7 }, run(ed, p) { edit(ed).selectByNormal([p.x, p.y, p.z], p.threshold); } },
};

export function runOperator(ed, name, params = {}, { undo = true, record = true } = {}) {
  const op = OPERATORS[name]; if (!op) throw new Error('Operador desconocido: ' + name);
  if (op.mode === 'edit' && ed.mode !== 'edit') throw new Error(`"${op.label}" requiere modo Edición`);
  if (op.mode === 'object' && ed.mode !== 'object') ed.setMode('object');
  const defaults = typeof op.params === 'function' ? op.params(params) : op.params;
  const p = { ...defaults, ...params };
  if (undo && op.undo !== false) ed.pushUndo(op.label);
  const res = op.run(ed, p);
  if (record && op.undo !== false) { ed.lastOp = { name, params: p }; ed.emit('lastop', ed.lastOp); }
  ed.changed('op');
  return res;
}

// re-ejecutar la última operación con parámetros nuevos (panel de ajuste)
export function redoLast(ed, params) {
  const L = ed.lastOp; if (!L) return;
  ed.undo();
  ed.redoStack.length = 0;
  return runOperator(ed, L.name, { ...L.params, ...params });
}
