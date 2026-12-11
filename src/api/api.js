// API de scripting de Forja3D — la usan la consola integrada y el servidor MCP (run_script).
// Todas las rotaciones en GRADOS. Eje Y hacia arriba. Unidades en metros.
import * as THREE from 'three';
import * as ops from '../core/ops.js';
import { PolyMesh } from '../core/PolyMesh.js';
import { createPrimitive, PRIMITIVES, extrudeOutline } from '../core/primitives.js';
import { makeModifier, evaluateModifiers, MODIFIERS } from '../core/modifiers.js';
import { runOperator, OPERATORS } from '../editor/operators.js';
import { exportModel, addReferenceImage } from '../editor/io.js';

const D2R = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const arr3 = (v, d = 0) => v == null ? [d, d, d] : typeof v === 'number' ? [v, v, v] : Array.isArray(v) ? v : [v.x, v.y, v.z];

export const MATERIAL_PRESETS = {
  plastico: { metalness: 0, roughness: 0.4 }, plastic: { metalness: 0, roughness: 0.4 },
  metal: { metalness: 1, roughness: 0.25 }, oro: { color: '#ffc75a', metalness: 1, roughness: 0.2 }, gold: { color: '#ffc75a', metalness: 1, roughness: 0.2 },
  plata: { color: '#e8e8ee', metalness: 1, roughness: 0.15 }, cobre: { color: '#d9825b', metalness: 1, roughness: 0.3 }, cromo: { color: '#ffffff', metalness: 1, roughness: 0.03 },
  acero: { color: '#9aa0a6', metalness: 1, roughness: 0.4 }, oxido: { color: '#8a3f1d', metalness: 0.4, roughness: 0.9 },
  vidrio: { color: '#ffffff', metalness: 0, roughness: 0.02, transmission: 1, ior: 1.5, thickness: 0.5 }, glass: { color: '#ffffff', metalness: 0, roughness: 0.02, transmission: 1, ior: 1.5, thickness: 0.5 },
  agua: { color: '#a8d8ff', roughness: 0.02, transmission: 0.95, ior: 1.33 }, diamante: { color: '#ffffff', roughness: 0, transmission: 1, ior: 2.4, thickness: 1 },
  goma: { color: '#222222', metalness: 0, roughness: 0.9 }, piel: { color: '#e0ac8a', roughness: 0.55, sheen: 0.3 }, skin: { color: '#e0ac8a', roughness: 0.55, sheen: 0.3 },
  madera: { color: '#8b5a2b', roughness: 0.7 }, piedra: { color: '#808080', roughness: 0.95 }, ceramica: { color: '#f4f1ea', roughness: 0.15, clearcoat: 1 },
  pintura_coche: { color: '#b00020', metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }, tela: { color: '#556b8d', roughness: 1, sheen: 1 },
  neon: { color: '#00ffd0', emissive: '#00ffd0', emissiveIntensity: 3 }, lava: { color: '#ff4400', emissive: '#ff3300', emissiveIntensity: 2, roughness: 0.8 },
  hielo: { color: '#cdefff', roughness: 0.1, transmission: 0.7, ior: 1.31 }, arcilla: { color: '#c9a184', roughness: 0.8 }, clay: { color: '#c9a184', roughness: 0.8 },
};

export function createAPI(editor) {
  const ed = editor;

  function resolveMat(m) {
    if (!m) return {};
    if (typeof m === 'string') return MATERIAL_PRESETS[m.toLowerCase()] ? { ...MATERIAL_PRESETS[m.toLowerCase()] } : { color: m };
    const { preset, ...rest } = m;
    return { ...(preset ? MATERIAL_PRESETS[preset.toLowerCase()] || {} : {}), ...rest };
  }

  // ---------------------------------------------------------------- selectores de caras
  function selectFaces(o, sel) {
    const m = o.mesh;
    if (sel == null || sel === 'all') return m.f.map((_, i) => i);
    if (Array.isArray(sel)) return sel;
    const dirs = { top: [0, 1, 0], bottom: [0, -1, 0], up: [0, 1, 0], down: [0, -1, 0], right: [1, 0, 0], left: [-1, 0, 0], front: [0, 0, 1], back: [0, 0, -1] };
    const out = []; const n = V(), c = V();
    if (typeof sel === 'string') {
      const d = dirs[sel]; if (!d) throw new Error('Selector desconocido: ' + sel + ' (usa all/top/bottom/left/right/front/back, {normal,threshold}, {box}, función o índices)');
      sel = { normal: d, threshold: 0.7, extreme: true };
    }
    if (typeof sel === 'function') { m.f.forEach((_, i) => { if (sel(m.faceCenter(i, c).clone(), m.faceNormal(i, n).clone(), i)) out.push(i); }); return out; }
    const dn = sel.normal ? V(...sel.normal).normalize() : null;
    const th = sel.threshold ?? 0.7;
    let best = -Infinity;
    if (dn && sel.extreme) m.f.forEach((_, i) => { if (m.faceNormal(i, n).dot(dn) >= th) best = Math.max(best, m.faceCenter(i, c).dot(dn)); });
    m.f.forEach((_, i) => {
      m.faceNormal(i, n); m.faceCenter(i, c);
      if (dn && n.dot(dn) < th) return;
      if (dn && sel.extreme && c.dot(dn) < best - (sel.tolerance ?? 1e-3)) return;
      if (sel.box) { const b = sel.box; if (c.x < b.min[0] || c.y < b.min[1] || c.z < b.min[2] || c.x > b.max[0] || c.y > b.max[1] || c.z > b.max[2]) return; }
      if (sel.sphere) { const s = sel.sphere; if (c.distanceTo(V(...s.center)) > s.radius) return; }
      if (sel.where && !sel.where(c, n, i)) return;
      out.push(i);
    });
    return out;
  }

  function vertsOf(o, faces) { const s = new Set(); faces.forEach(fi => o.mesh.f[fi].forEach(v => s.add(v))); return Array.from(s); }

  function upd(o) { o.touch(); o.rebuild(); if (ed.mode !== 'object' && ed.activeObj === o) { if (ed.mode === 'edit') ed.edit.buildOverlays(); if (ed.mode === 'sculpt' || ed.mode === 'paint') ed.sculpt.prepare(); } ed.rebuildDependents([o]); ed.changed('mesh'); }

  // ---------------------------------------------------------------- envoltorio de objeto
  class Obj {
    constructor(o) { this.o = o; }
    get name() { return this.o.name; }
    get mesh() { return this.o.mesh; }
    get node() { return this.o.node; }
    get type() { return this.o.type; }
    info() { return this.o.info(); }
    update() { upd(this.o); return this; }
    rename(n) { this.o.name = ed.uniqueName(n); this.o.node.name = this.o.name; ed.changed('objects'); return this; }

    // transformación
    at(x, y, z) { const p = Array.isArray(x) ? x : [x, y, z]; this.o.node.position.fromArray(p); ed.rebuildDependents([this.o]); ed.changed('transform'); return this; }
    move(x, y, z) { const p = Array.isArray(x) ? x : [x, y ?? 0, z ?? 0]; this.o.node.position.add(V(...p)); ed.rebuildDependents([this.o]); ed.changed('transform'); return this; }
    rot(x, y, z) { const r = Array.isArray(x) ? x : [x, y, z]; this.o.node.rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R); ed.changed('transform'); return this; }
    rotate(x, y, z) { const r = Array.isArray(x) ? x : [x, y ?? 0, z ?? 0]; const n = this.o.node; n.rotation.set(n.rotation.x + r[0] * D2R, n.rotation.y + r[1] * D2R, n.rotation.z + r[2] * D2R); ed.changed('transform'); return this; }
    scale(x, y, z) { const s = typeof x === 'number' && y === undefined ? [x, x, x] : Array.isArray(x) ? x : [x, y, z]; this.o.node.scale.fromArray(s); ed.changed('transform'); return this; }
    lookAt(x, y, z) { this.o.node.lookAt(...(Array.isArray(x) ? x : [x, y, z])); ed.changed('transform'); return this; }
    applyTransform() { ed.selectOnly(this.o); runOperator(ed, 'apply_transform', { location: false }, { undo: false, record: false }); return this; }
    originToGeometry(where = 'center') { ed.selectOnly(this.o); runOperator(ed, 'origin_to_geometry', { where }, { undo: false, record: false }); return this; }
    show(v = true) { this.o.visible = v; this.o.node.visible = v; ed.changed('objects'); return this; }
    hide() { return this.show(false); }
    parent(p) { ed.setParent(this.o, p ? ed.get(p.name || p) : null); return this; }
    select(add = false) { if (ed.mode !== 'object') ed.setMode('object'); add ? ed.toggleSelect(this.o) : ed.selectOnly(this.o); return this; }

    // material
    material(m) { if (this.o.type === 'light') return this; Object.assign(this.o.mat, resolveMat(m)); this.o.touch(); this.o.updateMaterial(); ed.changed('material'); return this; }
    color(c) { return this.material({ color: c }); }
    shade(mode = 'smooth', angle = 35) { this.o.shading = mode === true ? 'smooth' : mode === false ? 'flat' : mode; this.o.autoAngle = angle; upd(this.o); return this; }
    smoothShade() { return this.shade('smooth'); }

    // modificadores
    modifier(type, params = {}) { this.o.modifiers.push(makeModifier(type, params)); if (type === 'boolean' && params.target && params.hideTarget !== false) { const t = ed.byName(params.target); if (t) { t.visible = false; t.node.visible = false; } } upd(this.o); return this; }
    removeModifier(i) { this.o.modifiers.splice(i, 1); upd(this.o); return this; }
    applyModifiers() { this.o.mesh = evaluateModifiers(this.o, this.o.mesh); this.o.modifiers = []; upd(this.o); return this; }

    // geometría (se aplica a la malla base, coordenadas locales)
    faces(sel) { return selectFaces(this.o, sel); }
    extrude(sel = 'top', distance = 0.5, { individual = false } = {}) { const fs = selectFaces(this.o, sel); if (!fs.length) throw new Error('extrude: ninguna cara coincide con el selector'); ops.extrudeFacesBy(this.o.mesh, fs, distance, individual); upd(this.o); return this; }
    // extrusión múltiple con escala/rotación por paso (para cuernos, colas, ramas…): steps=[{distance, scale, rotate:[x,y,z], move:[x,y,z]}]
    extrudeSteps(sel, steps) {
      let fs = selectFaces(this.o, sel); const m = this.o.mesh;
      for (const st of steps) {
        const r = ops.extrudeFacesBy(m, fs, st.distance ?? 0.3, false);
        const vs = r.verts; const c = V(); vs.forEach(i => c.add(m.getV(i, V()))); c.multiplyScalar(1 / vs.length);
        const M = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z);
        if (st.rotate) M.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(st.rotate[0] * D2R, st.rotate[1] * D2R, st.rotate[2] * D2R)));
        if (st.scale != null) { const s = arr3(st.scale, 1); M.multiply(new THREE.Matrix4().makeScale(...s)); }
        M.multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
        if (st.move) M.premultiply(new THREE.Matrix4().makeTranslation(...st.move));
        const p = V(); vs.forEach(i => { m.getV(i, p).applyMatrix4(M); m.setV(i, p); });
      }
      upd(this.o); return this;
    }
    inset(sel = 'top', thickness = 0.1, { depth = 0, individual = false } = {}) { const fs = selectFaces(this.o, sel); ops.insetFaces(this.o.mesh, fs, thickness, individual, depth); upd(this.o); return this; }
    bevelFaces(sel, width = 0.1, height = 0.1) { ops.bevelFaces(this.o.mesh, selectFaces(this.o, sel), width, height); upd(this.o); return this; }
    bevel(width = 0.05, angle = 30) { ops.bevelEdges(this.o.mesh, null, width, angle); upd(this.o); return this; }
    subdivideFaces(sel, iterations = 1) { let fs = selectFaces(this.o, sel); for (let i = 0; i < iterations; i++) fs = ops.subdivideFaces(this.o.mesh, fs).faces; upd(this.o); return this; }
    subdivide(levels = 1) { ops.catmullClark(this.o.mesh, levels); upd(this.o); return this; }
    deleteFaces(sel) { ops.deleteFaces(this.o.mesh, selectFaces(this.o, sel)); upd(this.o); return this; }
    flip() { ops.flipFaces(this.o.mesh); upd(this.o); return this; }
    recalcNormals() { ops.recalcNormals(this.o.mesh); upd(this.o); return this; }
    triangulate() { ops.triangulate(this.o.mesh); upd(this.o); return this; }
    mergeByDistance(d = 1e-4) { this.o.mesh.mergeByDistance(d); upd(this.o); return this; }
    loopCut(faceSel = 0, edgeIndex = 0, cuts = 1) { const fs = selectFaces(this.o, typeof faceSel === 'number' ? [faceSel] : faceSel); const f = this.o.mesh.f[fs[0]]; ops.loopCut(this.o.mesh, f[edgeIndex % f.length], f[(edgeIndex + 1) % f.length], cuts); upd(this.o); return this; }
    smooth(factor = 0.5, iterations = 2, sel = null) { ops.smoothVerts(this.o.mesh, sel ? vertsOf(this.o, selectFaces(this.o, sel)) : null, factor, iterations, true); upd(this.o); return this; }
    displace(strength = 0.1, scale = 2, octaves = 4, seed = 0) { ops.displace(this.o.mesh, strength, scale, octaves, seed); upd(this.o); return this; }
    twist(angle = 90, axis = 'y') { ops.twist(this.o.mesh, angle, 'xyz'.indexOf(axis)); upd(this.o); return this; }
    taper(factor = 0.5, axis = 'y') { ops.taper(this.o.mesh, factor, 'xyz'.indexOf(axis)); upd(this.o); return this; }
    bend(angle = 90, axis = 'x') { ops.bend(this.o.mesh, angle, 'xyz'.indexOf(axis)); upd(this.o); return this; }
    mirror(axis = 'x') { ops.mirror(this.o.mesh, 'xyz'.indexOf(axis), 1e-4, true); upd(this.o); return this; }
    solidify(t = 0.05) { ops.solidify(this.o.mesh, t); upd(this.o); return this; }
    toSphere(f = 1) { ops.toSphere(this.o.mesh, null, f); upd(this.o); return this; }
    randomize(a = 0.02, seed = 1) { ops.randomizeVerts(this.o.mesh, null, a, seed); upd(this.o); return this; }
    // deform(fn): fn(x,y,z,i, nx,ny,nz) => [x,y,z] | Vector3 | undefined (coordenadas locales)
    deform(fn) {
      const m = this.o.mesh; const vn = m.vertexNormals();
      for (let i = 0; i < m.nv; i++) { const r = fn(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], i, vn[i * 3], vn[i * 3 + 1], vn[i * 3 + 2]); if (!r) continue; const a = Array.isArray(r) ? r : [r.x, r.y, r.z]; m.v[i * 3] = a[0]; m.v[i * 3 + 1] = a[1]; m.v[i * 3 + 2] = a[2]; }
      upd(this.o); return this;
    }
    // colores de vértice: fn(x,y,z,i,nx,ny,nz) => '#hex' | [r,g,b] (0-1)
    colorize(fn) {
      const m = this.o.mesh; m.ensureColors(); const vn = m.vertexNormals(); const c = new THREE.Color();
      for (let i = 0; i < m.nv; i++) { const r = typeof fn === 'function' ? fn(m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2], i, vn[i * 3], vn[i * 3 + 1], vn[i * 3 + 2]) : fn; if (r == null) continue; if (Array.isArray(r)) c.setRGB(r[0], r[1], r[2]); else c.set(r); m.colors[i * 3] = c.r; m.colors[i * 3 + 1] = c.g; m.colors[i * 3 + 2] = c.b; }
      this.o.mat.color = '#ffffff'; this.o.mat.vertexColors = true; upd(this.o); return this;
    }
    paint(sel, color) {
      const m = this.o.mesh; if (!m.colors) { const base = new THREE.Color(this.o.mat.color); m.ensureColors(base.r, base.g, base.b); this.o.mat.color = '#ffffff'; }
      const c = new THREE.Color(color); for (const v of vertsOf(this.o, selectFaces(this.o, sel))) { m.colors[v * 3] = c.r; m.colors[v * 3 + 1] = c.g; m.colors[v * 3 + 2] = c.b; }
      this.o.mat.vertexColors = true; upd(this.o); return this;
    }
    // escultura sin interfaz: puntos en coordenadas MUNDO; brush: draw|inflate|smooth|flatten|pinch|crease|clay|grab
    sculpt(brush, points, { radius = 0.3, strength = 0.5, invert = false, delta = null, symmetry = null } = {}) {
      const o = this.o; o.node.updateMatrixWorld(true); const inv = o.node.matrixWorld.clone().invert();
      const sc = o.node.getWorldScale(V()); const R = radius / ((sc.x + sc.y + sc.z) / 3);
      const pts = (Array.isArray(points[0]) ? points : [points]).map(p => V(...p).applyMatrix4(inv));
      const all = [];
      for (const p of pts) {
        let cs = [{ p, f: [1, 1, 1] }];
        if (symmetry) for (const a of symmetry) { const k = 'xyz'.indexOf(a); cs = cs.concat(cs.map(c => { const q = c.p.clone(); q.setComponent(k, -q.getComponent(k)); const f = c.f.slice(); f[k] = -1; return { p: q, f }; })); }
        all.push(...cs);
      }
      const dl = delta ? V(...delta).transformDirection(inv).multiplyScalar(V(...delta).length() / ((sc.x + sc.y + sc.z) / 3)) : null;
      for (const c of all) headlessBrush(o.mesh, brush, c.p, R, strength * (invert ? -1 : 1), dl ? dl.clone().multiply(V(...c.f)) : null);
      upd(o); return this;
    }

    duplicate(name) {
      const o = this.o; const d = o.serialize(); const opts = { ...d, id: undefined, name: name || o.name };
      if (o.type === 'mesh') { opts.mesh = o.mesh.clone(); opts.modifiers = JSON.parse(JSON.stringify(o.modifiers)); }
      opts.position = o.node.position.toArray(); opts.rotation = [o.node.rotation.x, o.node.rotation.y, o.node.rotation.z]; opts.scale = o.node.scale.toArray();
      opts.parentId = o.parentId;
      return new Obj(ed.add(opts, { select: false }));
    }
    delete() { ed.remove(this.o); return null; }
  }

  // ---------------------------------------------------------------- funciones globales
  function wrap(o) { return o ? new Obj(o) : null; }
  function applyCommon(o, opts) {
    const w = new Obj(o);
    if (opts.rotation) w.rot(...arr3(opts.rotation));
    if (opts.scale != null) w.scale(...(typeof opts.scale === 'number' ? [opts.scale] : opts.scale));
    if (opts.material || opts.color) w.material({ ...resolveMat(opts.material), ...(opts.color ? { color: opts.color } : {}) });
    if (opts.shading || opts.smooth != null) { o.shading = opts.shading || (opts.smooth ? 'smooth' : 'flat'); }
    if (opts.modifiers) for (const md of opts.modifiers) { const { type, ...p } = md; o.modifiers.push(makeModifier(type, p)); }
    if (opts.parent) ed.setParent(o, ed.get(opts.parent), false);
    o.touch(); o.rebuild();
    return w;
  }

  const api = {
    THREE, V, ops, PolyMesh, presets: MATERIAL_PRESETS,
    primitives: () => Object.fromEntries(Object.entries(PRIMITIVES).map(([k, v]) => [k, v.params])),
    modifiers: () => Object.fromEntries(Object.entries(MODIFIERS).map(([k, v]) => [k, v.params])),
    operators: () => Object.fromEntries(Object.entries(OPERATORS).map(([k, v]) => [k, v.label])),

    clear() { ed.clear(); return true; },
    objects() { return ed.objects.map(o => o.name); },
    info() { return { objects: ed.objects.map(o => o.info()), stats: ed.stats(), mode: ed.mode, selected: Array.from(ed.selected).map(o => o.name), active: ed.activeObj?.name || null, cursor: ed.cursor.toArray(), world: ed.world }; },
    get(name) { return new Obj(ed.get(name)); },
    exists(name) { return !!ed.byName(name); },

    // add('cube', {size, position, rotation, scale, color, material, name, shading, modifiers, parent, ...params})
    add(type, opts = {}) {
      if (ed.mode !== 'object') ed.setMode('object');
      if (type === 'light') return api.light(opts.kind || 'point', opts);
      if (type === 'empty') { const o = ed.add({ type: 'empty', name: opts.name || 'Vacío', position: arr3(opts.position) }, { select: false }); return applyCommonLite(o, opts); }
      if (type === 'mesh') return api.mesh(opts.vertices, opts.faces, opts);
      const known = PRIMITIVES[type] ? Object.keys(PRIMITIVES[type].params) : [];
      const params = {}; for (const k of known) if (opts[k] !== undefined) params[k] = opts[k];
      const mesh = createPrimitive(type, params);
      const o = ed.add({ type: 'mesh', name: opts.name || PRIMITIVES[type].label.split(' ')[0], mesh, position: arr3(opts.position), shading: ['cube', 'plane', 'grid', 'pyramid', 'stairs', 'gear'].includes(type) ? 'flat' : 'auto' }, { select: false });
      return applyCommon(o, opts);
    },
    // malla desde vértices [[x,y,z],...] y caras [[i,j,k,(l...)],...] (orden antihorario visto desde fuera)
    mesh(vertices, faces, opts = {}) {
      const v = []; vertices.forEach(p => v.push(p[0], p[1], p[2]));
      const m = new PolyMesh(v, faces.map(f => f.slice()));
      if (opts.colors) m.colors = opts.colors.flat();
      if (opts.fixNormals !== false) ops.recalcNormals(m);
      const o = ed.add({ type: 'mesh', name: opts.name || 'Malla', mesh: m, position: arr3(opts.position), shading: opts.shading || 'auto' }, { select: false });
      return applyCommon(o, opts);
    },
    // extruir un contorno 2D [[x,z],...] a lo alto (Y)
    extrudeShape(points, depth = 0.5, opts = {}) { const m = extrudeOutline(points, depth, opts.hole || 0); const o = ed.add({ type: 'mesh', name: opts.name || 'Forma', mesh: m, position: arr3(opts.position), shading: 'flat' }, { select: false }); return applyCommon(o, opts); },
    tube(points, radius = 0.1, opts = {}) { return api.add('tube', { ...opts, points, radius }); },
    lathe(profile, opts = {}) { return api.add('lathe', { ...opts, profile }); },

    light(kind = 'point', opts = {}) {
      const o = ed.add({ type: 'light', name: opts.name || 'Luz', light: { kind, color: opts.color || '#ffffff', intensity: opts.intensity ?? (kind === 'sun' ? 3 : 5), distance: opts.distance || 0, angle: opts.angle || 35, castShadow: opts.castShadow !== false }, position: arr3(opts.position ?? [3, 5, 3]) }, { select: false });
      if (opts.rotation) new Obj(o).rot(...opts.rotation);
      if (opts.target) o.node.lookAt(...opts.target), o.node.rotateX(-Math.PI / 2);
      return new Obj(o);
    },
    delete(name) { ed.remove(ed.get(name)); return true; },
    boolean(base, cutter, operation = 'difference', { keep = false } = {}) {
      const a = ed.get(base.name || base), b = ed.get(cutter.name || cutter);
      a.node.updateMatrixWorld(true); b.node.updateMatrixWorld(true);
      a.mesh = ops.booleanOp({ mesh: evaluateModifiers(a, a.mesh), matrix: a.node.matrixWorld.clone() }, { mesh: b.evaluated, matrix: b.node.matrixWorld.clone() }, operation);
      a.modifiers = []; upd(a); if (!keep) ed.remove(b); return new Obj(a);
    },
    join(names, into) {
      const list = names.map(n => ed.get(n.name || n)); const t = into ? ed.get(into.name || into) : list[0];
      t.node.updateMatrixWorld(true); const inv = t.node.matrixWorld.clone().invert();
      for (const o of list) { if (o === t) continue; o.node.updateMatrixWorld(true); ops.joinMeshes(t.mesh, evaluateModifiers(o, o.mesh), inv.clone().multiply(o.node.matrixWorld)); ed.remove(o); }
      upd(t); return new Obj(t);
    },
    group(names, name = 'Grupo') { const e = ed.add({ type: 'empty', name }, { select: false }); for (const n of names) ed.setParent(ed.get(n.name || n), e); return new Obj(e); },
    world(opts = {}) { Object.assign(ed.world, opts); ed.applyWorld(); ed.changed('world'); return ed.world; },
    camera(view = 'persp', target = null) { if (view === 'ortho') ed.setCamera(true); else if (view === 'persp') { ed.setCamera(false); ed.frameObjects(ed.objects.filter(o => o.visible), V(1, 0.7, 1.2)); } else { ed.frameObjects(ed.objects.filter(o => o.visible)); ed.viewAxis(view); } return true; },
    frame(names) { ed.frameObjects(names ? names.map(n => ed.get(n)) : ed.objects.filter(o => o.visible)); return true; },
    cursor(x, y, z) { ed.cursor.set(...(Array.isArray(x) ? x : [x, y, z])); ed.requestRender(); return true; },
    screenshot(opts = {}) { return ed.screenshot(opts); },
    mode(m) { if (m && m !== ed.mode) { if (m !== 'object' && !ed.activeObj) throw new Error('Selecciona un objeto'); ed.setMode(m); } return ed.mode; },
    select(names) { ed.setMode('object'); ed.selected = new Set((Array.isArray(names) ? names : [names]).map(n => ed.get(n))); ed.activeObj = Array.from(ed.selected).pop() || null; ed.updateGizmo(); ed.changed('selection'); return true; },
    op(name, params = {}) { return runOperator(ed, name, params, { undo: false }); },
    undo() { return ed.undo(); }, redo() { return ed.redo(); },
    noise: ops.noise3, fbm: ops.fbm,
    referenceImage(src, opts = {}) { return new Obj(addReferenceImage(ed, src, opts.name || 'Referencia', opts)); },
    async export(format = 'glb', opts = {}) { return exportModel(ed, format, opts); },
    lerp: (a, b, t) => a + (b - a) * t, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), smoothstep: (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); },
  };
  function applyCommonLite(o, opts) { const w = new Obj(o); if (opts.rotation) w.rot(...opts.rotation); if (opts.scale) w.scale(...(typeof opts.scale === 'number' ? [opts.scale] : opts.scale)); if (opts.parent) ed.setParent(o, ed.get(opts.parent)); return w; }
  return api;
}

// ---------------------------------------------------------------- escultura sin interfaz
function headlessBrush(m, brush, C, R, S, delta) {
  const v = m.v, vn = m.vertexNormals(), R2 = R * R, aff = [];
  for (let i = 0; i < m.nv; i++) { const dx = v[i * 3] - C.x, dy = v[i * 3 + 1] - C.y, dz = v[i * 3 + 2] - C.z; const d2 = dx * dx + dy * dy + dz * dz; if (d2 < R2) aff.push(i, Math.sqrt(d2) / R); }
  if (!aff.length) return;
  const fall = t => { const x = 1 - t; return x * x * (3 - 2 * x); };
  const an = V(), ac = V(); for (let k = 0; k < aff.length; k += 2) { const i = aff[k]; an.x += vn[i * 3]; an.y += vn[i * 3 + 1]; an.z += vn[i * 3 + 2]; ac.x += v[i * 3]; ac.y += v[i * 3 + 1]; ac.z += v[i * 3 + 2]; }
  an.normalize(); ac.multiplyScalar(2 / aff.length);
  const nb = brush === 'smooth' ? m.vertNeighbors() : null;
  const amt = R * 0.25;
  const out = [];
  for (let k = 0; k < aff.length; k += 2) {
    const i = aff[k], f = fall(aff[k + 1]); const px = v[i * 3], py = v[i * 3 + 1], pz = v[i * 3 + 2];
    let d = [0, 0, 0];
    if (brush === 'draw' || brush === 'clay') d = [an.x * S * amt * f, an.y * S * amt * f, an.z * S * amt * f];
    else if (brush === 'inflate') d = [vn[i * 3] * S * amt * f, vn[i * 3 + 1] * S * amt * f, vn[i * 3 + 2] * S * amt * f];
    else if (brush === 'smooth') { const n = nb[i]; let x = 0, y = 0, z = 0; for (const j of n) { x += v[j * 3]; y += v[j * 3 + 1]; z += v[j * 3 + 2]; } const s = Math.abs(S) * f; d = [(x / n.length - px) * s, (y / n.length - py) * s, (z / n.length - pz) * s]; }
    else if (brush === 'flatten') { const dd = (ac.x - px) * an.x + (ac.y - py) * an.y + (ac.z - pz) * an.z; d = [an.x * dd * f * Math.abs(S), an.y * dd * f * Math.abs(S), an.z * dd * f * Math.abs(S)]; }
    else if (brush === 'pinch' || brush === 'crease') { const qx = C.x - px, qy = C.y - py, qz = C.z - pz; const dn = qx * an.x + qy * an.y + qz * an.z; const s = Math.abs(S) * f * 0.3; d = [(qx - an.x * dn) * s, (qy - an.y * dn) * s, (qz - an.z * dn) * s]; if (brush === 'crease') { d[0] += an.x * S * amt * f * 0.6; d[1] += an.y * S * amt * f * 0.6; d[2] += an.z * S * amt * f * 0.6; } }
    else if (brush === 'grab' && delta) d = [delta.x * f, delta.y * f, delta.z * f];
    out.push(i, d);
  }
  for (let k = 0; k < out.length; k += 2) { const i = out[k], d = out[k + 1]; v[i * 3] += d[0]; v[i * 3 + 1] += d[1]; v[i * 3 + 2] += d[2]; }
}

// Documentación que se envía al modelo (MCP)
export const API_DOCS = `
FORJA3D — API de scripting (JavaScript, se ejecuta en el navegador). Variable global: api (también THREE, V).
Convenciones: Y hacia ARRIBA, unidades = metros, rotaciones en GRADOS, el suelo es y=0. Caras con orden antihorario visto desde fuera.
El script puede usar 'return' para devolver un valor. Usa 'await' para api.export. Un script = un paso de deshacer.

ESCENA
  api.clear()                                  borra todo
  api.info()                                   resumen (objetos, bbox, materiales, stats)
  api.get(nombre) -> Obj    api.exists(n)    api.objects()   api.delete(n)
  api.add(tipo, opciones) -> Obj
     tipos: ${Object.keys(PRIMITIVES).join(', ')}, light, empty, mesh
     opciones comunes: name, position:[x,y,z], rotation:[rx,ry,rz](grados), scale:n|[x,y,z], color:'#hex',
        material: 'oro'|{preset:'metal', color, metalness, roughness, emissive, emissiveIntensity, opacity, transmission, ior, clearcoat, sheen},
        shading:'flat'|'smooth'|'auto', modifiers:[{type:'subdivision', levels:2}, ...], parent:'Nombre'
     parámetros por primitiva: ${Object.entries(PRIMITIVES).map(([k, v]) => `${k}{${Object.keys(v.params).join(',')}}`).join('  ')}
     tube: points:[[x,y,z]...], radius (número o array de radios a lo largo), radiusEnd, segments, steps
     lathe: profile:[[radio,y],...] de abajo a arriba (radio 0 = cierra el polo)
  api.mesh(vertices[[x,y,z]], faces[[i,j,k,...]], opciones)   malla libre (normales se corrigen solas)
  api.extrudeShape([[x,z],...], profundidad, opciones)        contorno 2D extruido en Y
  api.light('sun'|'point'|'spot'|'hemi', {position, color, intensity, rotation, target:[x,y,z]})
  api.boolean(base, cortador, 'difference'|'union'|'intersect', {keep:false}) -> Obj
  api.join([nombres], destino) -> Obj        api.group([nombres], 'Grupo') -> Obj (vacío padre)
  api.world({background:'#hex', envIntensity, studio:true, studioIntensity, groundShadow, fog})
  api.camera('front'|'back'|'left'|'right'|'top'|'persp'|'ortho')   api.frame([nombres])
  api.select(nombres)   api.mode('object'|'edit'|'sculpt'|'paint')   api.op(operador, params)  (ver api.operators())
  api.noise(x,y,z)  api.fbm(x,y,z,octavas)  api.lerp  api.clamp  api.smoothstep  api.presets (materiales)
  api.referenceImage(dataURL, {view:'front'|'right'|'top', width, opacity})

OBJ (encadenable: devuelve this)
  Transformación: .at(x,y,z) .move(dx,dy,dz) .rot(rx,ry,rz) .rotate(drx,dry,drz) .scale(s | x,y,z) .lookAt(x,y,z)
                  .applyTransform() .originToGeometry('center'|'bottom') .parent(otro|null) .show() .hide() .rename(n)
  Material:       .material(preset|{...}) .color('#hex') .shade('smooth'|'flat'|'auto', angulo)
  Modificadores (no destructivos): .modifier(tipo, params) .removeModifier(i) .applyModifiers()
     tipos: ${Object.entries(MODIFIERS).map(([k, v]) => `${k}{${Object.keys(v.params).join(',')}}`).join('  ')}
  Modelado (malla base, coords locales). SELECTOR de caras: 'all'|'top'|'bottom'|'left'|'right'|'front'|'back'
     | {normal:[x,y,z], threshold:0.7, extreme:false, box:{min,max}, sphere:{center,radius}} | (centro,normal,i)=>bool | [índices]
     .extrude(sel, distancia, {individual})          .extrudeSteps(sel, [{distance, scale, rotate:[x,y,z], move:[x,y,z]}, ...])
     .inset(sel, grosor, {depth, individual})        .bevelFaces(sel, ancho, alto)    .bevel(ancho, anguloMin)  (aristas vivas)
     .subdivide(niveles) (Catmull-Clark)             .subdivideFaces(sel, it)        .loopCut(cara, arista, cortes)
     .deleteFaces(sel) .flip() .recalcNormals() .triangulate() .mergeByDistance(d) .smooth(f, it, sel)
     .displace(fuerza, escala, octavas, semilla) .twist(grados,'y') .taper(f,'y') .bend(grados,'x') .mirror('x') .solidify(g) .toSphere(f) .randomize(a)
     .deform((x,y,z,i,nx,ny,nz)=>[x,y,z])            deformación libre por vértice
     .colorize((x,y,z,i,nx,ny,nz)=>'#hex'|[r,g,b])  colores de vértice   .paint(sel,'#hex')
     .sculpt(pincel, [[x,y,z],...](mundo), {radius, strength, invert, delta:[dx,dy,dz], symmetry:['x']})
           pinceles: draw, clay, inflate, smooth, flatten, pinch, crease, grab(con delta)
     .faces(sel) -> índices   .duplicate(nombre) -> Obj   .delete()   .info()   .mesh (PolyMesh: v plano, f caras) + .update()

CONSEJOS PARA MODELOS DE CALIDAD
  - Modelado orgánico: parte de 'quadsphere' o 'cube' con modifiers:[{type:'mirror',x:true},{type:'subdivision',levels:2}] y extruye/deforma.
  - Hard-surface: cubos + .bevel(0.02) o modificador bevel, booleanas para huecos, shading 'auto'.
  - Usa .extrudeSteps para extremidades/cuernos/ramas; tube para cables, cuerdas, tallos; lathe para jarrones, botellas, copas.
  - Agrupa piezas con parent o api.group; nombra todo de forma descriptiva.
  - Revisa el resultado con la herramienta de captura (varias vistas) y corrige proporciones.
`;
