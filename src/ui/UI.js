// Interfaz de usuario (DOM) estilo Blender
import * as THREE from 'three';
import { OPERATORS, runOperator, redoLast } from '../editor/operators.js';
import { PRIMITIVES } from '../core/primitives.js';
import { MODIFIERS } from '../core/modifiers.js';
import { BRUSHES, PAINT_BRUSHES } from '../editor/SculptMode.js';
import { exportModel, download, importFile } from '../editor/io.js';
import { MATERIAL_PRESETS, API_DOCS } from '../api/api.js';
import { runScript } from '../api/bridge.js';
import { EXAMPLES } from './examples.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const R2D = 180 / Math.PI;
const fmt = x => (Math.round(x * 1000) / 1000).toString();

const PRIM_ICONS = { cube: '■', plane: '▱', grid: '▦', circle: '○', uvsphere: '◍', icosphere: '⬡', quadsphere: '◉', cylinder: '⌭', cone: '▲', torus: '◎', capsule: '⬭', pyramid: '△', tube: '〰', lathe: '⚱', torusknot: '∞', gear: '⚙', stairs: '⌸', rock: '◆' };

export class UI {
  constructor(editor, api) {
    this.ed = editor; this.api = api;
    this.propTab = 'object';
    this.build();
    const ed = editor;
    ed.on('change', w => this.onChange(w));
    ed.on('mode', () => { ed.lastOp = null; this.renderLastOp(); this.buildToolbar(); this.updateHeader(); this.renderProps(); });
    ed.on('message', m => this.message(m));
    ed.on('modal', s => { this.modalBar.textContent = s || ''; this.modalBar.style.display = s ? 'block' : 'none'; });
    ed.on('lastop', () => this.renderLastOp());
    ed.on('edit-selection', () => { this.updateStatus(); this.updateHeader(); });
    ed.on('select-mode', () => this.updateHeader());
    ed.on('sculpt-settings', () => { this.buildToolbar(); this.renderProps(); });
    ed.on('transform', () => this.throttle('xf', () => this.renderProps(), 80));
    ed.on('bridge', s => this.setBridge(s));
    ed.on('bridge-activity', cmd => { this.bridgeDot.classList.add('busy'); clearTimeout(this._bt); this._bt = setTimeout(() => this.bridgeDot.classList.remove('busy'), 600); this.message('🤖 Claude: ' + cmd); });
    setInterval(() => this.updateStatus(), 1000);
  }

  throttle(key, fn, ms) { this._th = this._th || {}; if (this._th[key]) return; this._th[key] = setTimeout(() => { this._th[key] = null; fn(); }, ms); }

  onChange(what) {
    if (what === 'view' || what === 'camera') { this.updateHeader(); return; }
    this.throttle('outliner', () => this.renderOutliner(), 30);
    if (what !== 'transform' || !this._editingField) this.throttle('props', () => this.renderProps(), 50);
    this.updateStatus();
  }

  // ------------------------------------------------------------------ layout
  build() {
    const ed = this.ed;
    this.top = $('#topbar'); this.toolbar = $('#toolbar'); this.side = $('#sidebar'); this.status = $('#statusbar'); this.vp = $('#viewport');
    // barra superior
    this.top.append(
      h('div', { class: 'logo' }, h('span', { class: 'logo-mark' }, '◆'), 'Forja3D'),
      this.menu('Archivo', () => [
        ['Nuevo', 'Ctrl+N', () => { if (confirm('¿Borrar la escena actual?')) { ed.pushUndo('Nuevo'); ed.clear(); } }],
        ['Abrir proyecto…', 'Ctrl+O', () => this.openProject()],
        ['Guardar proyecto', 'Ctrl+S', () => this.saveProject()],
        '-',
        ['Importar (glb, gltf, obj, fbx, stl, ply, imagen)…', '', () => this.importDialog()],
        ['Exportar GLB', '', () => this.exportAs('glb')], ['Exportar GLTF', '', () => this.exportAs('gltf')], ['Exportar OBJ', '', () => this.exportAs('obj')], ['Exportar STL (impresión 3D)', '', () => this.exportAs('stl')], ['Exportar PLY', '', () => this.exportAs('ply')],
        ['Exportar sólo selección (GLB)', '', () => this.exportAs('glb', true)],
        '-', ['Renderizar imagen (PNG)', 'F12', () => this.renderImage()],
      ]),
      this.menu('Editar', () => [
        ['Deshacer', 'Ctrl+Z', () => ed.undo()], ['Rehacer', 'Ctrl+Mayús+Z', () => ed.redo()],
        ['Repetir última con ajustes', '', () => this.renderLastOp(true)], '-',
        ['Buscar operador…', 'F3', () => this.openSearch()], ['Consola de scripts', 'Ctrl+`', () => this.toggleConsole()],
      ]),
      this.menu('Añadir', () => this.addMenuItems()),
      this.menu('Objeto', () => [
        ['Duplicar', 'Mayús+D', () => this.run('duplicate_objects')], ['Eliminar', 'X', () => this.run('delete_objects')],
        ['Unir', 'Ctrl+J', () => this.run('join')], ['Booleana: diferencia', '', () => this.run('boolean', { operation: 'difference' })], ['Booleana: unión', '', () => this.run('boolean', { operation: 'union' })], ['Booleana: intersección', '', () => this.run('boolean', { operation: 'intersect' })],
        '-', ['Aplicar rotación y escala', 'Ctrl+A', () => this.run('apply_transform')], ['Aplicar todos los modificadores', '', () => this.run('convert_to_mesh')],
        ['Origen a geometría', '', () => this.run('origin_to_geometry')], ['Origen a la base', '', () => this.run('origin_to_geometry', { where: 'bottom' })], ['Origen al cursor 3D', '', () => this.run('origin_to_cursor')],
        '-', ['Sombreado suave', '', () => this.run('shade', { shading: 'smooth' })], ['Sombreado plano', '', () => this.run('shade', { shading: 'flat' })], ['Suavizado automático', '', () => this.run('shade', { shading: 'auto' })],
        '-', ['Emparentar', 'Ctrl+P', () => this.run('set_parent')], ['Quitar parentesco', 'Alt+P', () => this.run('clear_parent')],
        ['Reflejar X', '', () => this.run('mirror_object', { axis: 'x' })], ['Ocultar', 'H', () => this.run('hide')], ['Mostrar todo', 'Alt+H', () => this.run('unhide')],
      ]),
      this.menu('Malla', () => [
        ['Extruir', 'E', () => this.run('extrude_by')], ['Insertar caras', 'I', () => this.run('inset')], ['Biselar aristas', 'Ctrl+B', () => this.run('bevel_edges')], ['Biselar caras', '', () => this.run('bevel_faces')],
        ['Corte en bucle', 'Ctrl+R', () => this.run('loopcut')], ['Subdividir', 'W', () => this.run('subdivide')], ['Subdividir suave (todo)', '', () => this.run('subdivide_smooth')],
        '-', ['Fusionar', 'M', () => this.run('merge')], ['Fusionar por distancia', '', () => this.run('merge_by_distance')], ['Rellenar', 'F', () => this.run('fill')], ['Puentear bucles', '', () => this.run('bridge')],
        ['Disolver', 'J', () => this.run('dissolve')], ['Duplicar', 'Mayús+D', () => this.run('duplicate_elements')], ['Separar', 'P', () => this.run('separate')],
        '-', ['Invertir normales', '', () => this.run('flip_normals')], ['Recalcular normales', 'Mayús+N', () => this.run('recalc_normals')], ['Triangular', '', () => this.run('triangulate')], ['Triángulos a cuads', '', () => this.run('tris_to_quads')],
        '-', ['Suavizar vértices', '', () => this.run('smooth_verts')], ['Aleatorizar', '', () => this.run('randomize')], ['A esfera', '', () => this.run('to_sphere')], ['Simetrizar X', '', () => this.run('mirror_mesh', { axis: 'x' })],
        '-', ['Seleccionar todo', 'A', () => ed.edit.selectAll(true)], ['Invertir selección', 'Ctrl+I', () => ed.edit.invert()], ['Seleccionar enlazado', 'Ctrl+L', () => ed.edit.selectLinked()], ['Ampliar selección', 'Ctrl++', () => ed.edit.growShrink(true)], ['Reducir selección', 'Ctrl+-', () => ed.edit.growShrink(false)],
        ['Seleccionar caras superiores', '', () => this.run('select_by_normal', { x: 0, y: 1, z: 0 })],
      ]),
      this.menu('Vista', () => [
        ['Frontal', 'Num1', () => ed.viewAxis('front')], ['Derecha', 'Num3', () => ed.viewAxis('right')], ['Superior', 'Num7', () => ed.viewAxis('top')], ['Trasera', 'Ctrl+Num1', () => ed.viewAxis('back')],
        ['Perspectiva/Ortográfica', 'Num5', () => ed.setCamera(!ed.camera.isOrthographicCamera)], ['Encuadrar selección', 'Num.', () => ed.frameObjects()], ['Encuadrar todo', 'Inicio', () => ed.frameObjects(ed.objects.filter(o => o.visible))],
        '-', ['Rejilla', '', () => { ed.showGrid = !ed.showGrid; ed.applyWorld(); }], ['Rayos X', 'Alt+Z', () => ed.setXray(!ed.xray)],
        ['Panel lateral', 'N', () => this.togglePanel('right')], ['Barra de herramientas', 'T', () => this.togglePanel('left')], ['Consola', '', () => this.toggleConsole()],
      ]),
      this.menu('Ayuda', () => [['Atajos de teclado', '', () => this.showHelp()], ['Conectar con Claude (MCP)', '', () => this.showMCPHelp()], ['Documentación de la API', '', () => this.showAPIDocs()]]),
      h('div', { class: 'spacer' }),
      this.modeSel = h('select', { class: 'mode-select', title: 'Modo (Tab)', onchange: e => ed.setMode(e.target.value) },
        h('option', { value: 'object' }, '◻ Modo Objeto'), h('option', { value: 'edit' }, '◈ Modo Edición'), h('option', { value: 'sculpt' }, '◕ Esculpir'), h('option', { value: 'paint' }, '🖌 Pintura de vértices')),
      h('div', { class: 'spacer' }),
      this.shadeBtns = h('div', { class: 'btn-group' },
        ...[['wireframe', '◇', 'Alambre'], ['solid', '●', 'Sólido'], ['material', '◕', 'Material (PBR)']].map(([m, i, t]) => h('button', { 'data-shade': m, title: t, onclick: () => ed.setViewShading(m) }, i)),
        h('button', { 'data-x': 1, title: 'Rayos X (Alt+Z)', onclick: () => { ed.setXray(!ed.xray); if (ed.mode === 'edit') ed.edit.buildOverlays(); } }, '⧉')),
      h('button', { class: 'btn', title: 'Consola de scripts', onclick: () => this.toggleConsole() }, '{ } Script'),
      this.bridgeEl = h('div', { class: 'bridge', title: 'Conexión MCP con Claude', onclick: () => this.showMCPHelp() }, this.bridgeDot = h('span', { class: 'dot' }), this.bridgeTxt = h('span', {}, 'MCP')),
    );
    // cabecera del viewport
    this.vpHeader = h('div', { class: 'vp-header' }); this.vp.append(this.vpHeader);
    this.navGizmo = h('div', { class: 'nav-gizmo' },
      ...[['Y', 'top', 'ax-y'], ['-Z', 'back', 'ax-z'], ['X', 'right', 'ax-x'], ['Z', 'front', 'ax-z'], ['-X', 'left', 'ax-x'], ['-Y', 'bottom', 'ax-y']].map(([t, v, c]) => h('button', { class: 'ax ' + c, title: v, onclick: () => ed.viewAxis(v) }, t)),
      h('button', { class: 'ax ax-p', title: 'Persp/Orto (Num5)', onclick: () => ed.setCamera(!ed.camera.isOrthographicCamera) }, '⊡'),
      h('button', { class: 'ax ax-p', title: 'Encuadrar todo', onclick: () => ed.frameObjects(ed.objects.filter(o => o.visible)) }, '⤢'));
    this.vp.append(this.navGizmo);
    this.modalBar = h('div', { class: 'modal-bar' }); this.vp.append(this.modalBar);
    this.lastOpEl = h('div', { class: 'lastop' }); this.vp.append(this.lastOpEl);
    this.toast = h('div', { class: 'toast' }); this.vp.append(this.toast);
    // panel lateral
    this.outliner = h('div', { class: 'outliner' });
    this.propTabs = h('div', { class: 'prop-tabs' });
    this.props = h('div', { class: 'props' });
    this.side.append(h('div', { class: 'panel-title' }, 'Escena'), this.outliner, h('div', { class: 'resizer' }), this.propTabs, this.props);
    // consola
    this.buildConsole();
    this.buildToolbar(); this.updateHeader(); this.renderOutliner(); this.renderProps(); this.updateStatus();
    // arrastrar y soltar archivos
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', async e => { e.preventDefault(); for (const f of e.dataTransfer.files) { try { await importFile(ed, f); this.message('Importado: ' + f.name); } catch (err) { this.message('⚠ ' + err.message); } } });
    document.addEventListener('click', () => this.closeMenus());
    window.addEventListener('keydown', e => { if (e.key === 'F12') { e.preventDefault(); this.renderImage(); } if ((e.ctrlKey && e.key === '`') || (e.ctrlKey && e.key === 'º')) { e.preventDefault(); this.toggleConsole(); } }, true);
  }

  run(name, params) { try { return runOperator(this.ed, name, params); } catch (e) { this.message('⚠ ' + e.message); } }

  // ------------------------------------------------------------------ menús
  menu(label, items) {
    const el = h('div', { class: 'menu' }, h('span', { class: 'menu-label' }, label));
    el.addEventListener('click', e => { e.stopPropagation(); const open = el.classList.contains('open'); this.closeMenus(); if (!open) { el.classList.add('open'); el.append(this.menuList(items())); } });
    el.addEventListener('mouseenter', () => { if (this.top.querySelector('.menu.open') && !el.classList.contains('open')) { this.closeMenus(); el.classList.add('open'); el.append(this.menuList(items())); } });
    return el;
  }
  menuList(items) {
    const list = h('div', { class: 'menu-list' });
    for (const it of items) {
      if (it === '-') { list.append(h('div', { class: 'sep' })); continue; }
      if (it.header) { list.append(h('div', { class: 'menu-header' }, it.header)); continue; }
      const [label, sc, fn, sub] = it;
      const row = h('div', { class: 'menu-item' + (sub ? ' has-sub' : '') }, h('span', {}, label), h('span', { class: 'sc' }, sc || (sub ? '▸' : '')));
      if (sub) { row.addEventListener('mouseenter', () => { row.querySelectorAll('.menu-list').forEach(x => x.remove()); const s = this.menuList(sub); s.classList.add('submenu'); row.append(s); }); }
      else row.addEventListener('click', e => { e.stopPropagation(); this.closeMenus(); fn(); });
      list.append(row);
    }
    return list;
  }
  closeMenus() { document.querySelectorAll('.menu.open').forEach(m => { m.classList.remove('open'); m.querySelectorAll('.menu-list').forEach(x => x.remove()); }); document.querySelectorAll('.popup').forEach(p => p.remove()); }
  popup(items, mouse, title) {
    this.closeMenus();
    const r = this.vp.getBoundingClientRect();
    const p = h('div', { class: 'popup', style: { left: (r.left + (mouse?.x ?? r.width / 2)) + 'px', top: (r.top + (mouse?.y ?? r.height / 2)) + 'px' } }, title ? h('div', { class: 'menu-header' }, title) : null, this.menuList(items));
    p.addEventListener('click', e => e.stopPropagation()); document.body.append(p);
    const b = p.getBoundingClientRect(); if (b.bottom > innerHeight) p.style.top = Math.max(0, innerHeight - b.height - 8) + 'px'; if (b.right > innerWidth) p.style.left = (innerWidth - b.width - 8) + 'px';
  }

  addMenuItems() {
    const ed = this.ed;
    return [
      { header: 'Malla' },
      ...Object.entries(PRIMITIVES).map(([k, v]) => [`${PRIM_ICONS[k] || '·'}  ${v.label}`, '', () => this.run('add_primitive', { type: k })]),
      '-', { header: 'Luz' },
      ['☀  Sol', '', () => this.run('add_light', { kind: 'sun' })], ['💡  Puntual', '', () => this.run('add_light', { kind: 'point' })], ['🔦  Foco', '', () => this.run('add_light', { kind: 'spot' })], ['◐  Hemisférica', '', () => this.run('add_light', { kind: 'hemi', intensity: 1 })],
      '-', ['✛  Vacío', '', () => this.run('add_empty')], ['🖼  Imagen de referencia…', '', () => this.importDialog('image/*')],
    ];
  }
  openAddMenu(mouse) { if (this.ed.mode !== 'object') this.ed.setMode('object'); this.popup(this.addMenuItems(), mouse, 'Añadir'); }
  openDeleteMenu(mouse) {
    this.popup([['Vértices', '', () => this.run('delete_elements', { what: 'verts' })], ['Aristas', '', () => this.run('delete_elements', { what: 'edges' })], ['Caras', '', () => this.run('delete_elements', { what: 'faces' })], '-', ['Disolver aristas', '', () => this.run('dissolve', { what: 'edges' })], ['Disolver caras', '', () => this.run('dissolve', { what: 'faces' })]], mouse, 'Eliminar');
  }
  openSnapMenu(mouse) { this.popup([['Cursor a selección', '', () => this.run('cursor_to_selected')], ['Cursor al origen', '', () => this.run('cursor_to_origin')], ['Selección al cursor', '', () => this.run('selection_to_cursor')]], mouse, 'Ajustar'); }
  openPivotMenu(mouse) { const ed = this.ed; this.popup([['Punto medio', '', () => { ed.pivotMode = 'median'; }], ['Cursor 3D', '', () => { ed.pivotMode = 'cursor'; }], ['Orígenes individuales', '', () => { ed.pivotMode = 'individual'; }]], mouse, 'Punto de pivote'); }

  openSearch() {
    this.closeMenus();
    const all = Object.entries(OPERATORS).map(([k, v]) => ({ k, label: v.label, mode: v.mode }));
    all.push(...Object.entries(PRIMITIVES).map(([k, v]) => ({ k: 'add_primitive', p: { type: k }, label: 'Añadir ' + v.label })));
    all.push(...Object.entries(MODIFIERS).map(([k, v]) => ({ k: 'add_modifier', p: { type: k }, label: 'Modificador: ' + v.label })));
    const box = h('div', { class: 'search popup', style: { left: '50%', top: '80px', transform: 'translateX(-50%)' } });
    const inp = h('input', { placeholder: 'Buscar operador…' }); const list = h('div', { class: 'menu-list' });
    let sel = 0, items = [];
    const render = () => {
      const q = inp.value.toLowerCase(); items = all.filter(a => a.label.toLowerCase().includes(q) || a.k.includes(q)).slice(0, 14);
      list.innerHTML = ''; items.forEach((a, i) => list.append(h('div', { class: 'menu-item' + (i === sel ? ' hot' : ''), onclick: () => go(a) }, h('span', {}, a.label), h('span', { class: 'sc' }, a.mode === 'edit' ? 'Edición' : ''))));
    };
    const go = a => { box.remove(); this.run(a.k, a.p); };
    inp.addEventListener('input', () => { sel = 0; render(); });
    inp.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); } if (e.key === 'Enter' && items[sel]) go(items[sel]); if (e.key === 'Escape') box.remove(); e.stopPropagation(); });
    box.append(inp, list); box.addEventListener('click', e => e.stopPropagation()); document.body.append(box); render(); inp.focus();
  }

  handleKey(e) { return false; }

  // ------------------------------------------------------------------ barra de herramientas
  buildToolbar() {
    const ed = this.ed, tb = this.toolbar; tb.innerHTML = '';
    const tool = (id, icon, title, fn, active) => h('button', { class: 'tool' + (active ? ' active' : ''), title, onclick: fn }, icon);
    if (ed.mode === 'object' || ed.mode === 'edit') {
      const t = ed.tool || 'select';
      tb.append(
        tool('select', '⬚', 'Seleccionar (caja)', () => { ed.setTool('select'); this.buildToolbar(); }, t === 'select'),
        tool('move', '✥', 'Mover (G)', () => { ed.setTool('move'); this.buildToolbar(); }, t === 'move'),
        tool('rotate', '⟳', 'Rotar (R)', () => { ed.setTool('rotate'); this.buildToolbar(); }, t === 'rotate'),
        tool('scale', '⤡', 'Escalar (S)', () => { ed.setTool('scale'); this.buildToolbar(); }, t === 'scale'),
        h('div', { class: 'tsep' }),
        tool('cursor', '⊕', 'Cursor 3D: Mayús + clic derecho', () => this.message('Mayús + clic derecho coloca el cursor 3D')),
      );
      if (ed.mode === 'object') tb.append(h('div', { class: 'tsep' }), tool('', '＋', 'Añadir (Mayús+A)', e => { e.stopPropagation(); this.openAddMenu(); }), tool('', '⧉', 'Duplicar (Mayús+D)', () => this.run('duplicate_objects')), tool('', '⊖', 'Booleana diferencia', () => this.run('boolean', { operation: 'difference' })), tool('', '⨁', 'Unir (Ctrl+J)', () => this.run('join')));
      if (ed.mode === 'edit') tb.append(h('div', { class: 'tsep' }),
        tool('', '⇪', 'Extruir (E)', () => this.run('extrude_by')), tool('', '⧈', 'Insertar (I)', () => this.run('inset')), tool('', '◪', 'Biselar (Ctrl+B)', () => this.run('bevel_edges')),
        tool('', '⫼', 'Corte en bucle (Ctrl+R)', () => this.run('loopcut')), tool('', '▦', 'Subdividir', () => this.run('subdivide')), tool('', '⨯', 'Fusionar (M)', () => this.run('merge')),
        tool('', '◼', 'Rellenar (F)', () => this.run('fill')), tool('', '⟗', 'Puentear', () => this.run('bridge')), tool('', '≈', 'Suavizar', () => this.run('smooth_verts')), tool('', '⇅', 'Recalcular normales', () => this.run('recalc_normals')));
    } else if (ed.mode === 'sculpt') {
      for (const [id, b] of Object.entries(BRUSHES)) tb.append(tool(id, b.icon, `${b.label}${b.key ? ' (' + b.key.toUpperCase() + ')' : ''}`, () => { ed.sculpt.brush = id; this.buildToolbar(); this.renderProps(); }, ed.sculpt.brush === id));
    } else if (ed.mode === 'paint') {
      for (const [id, b] of Object.entries(PAINT_BRUSHES)) tb.append(tool(id, b.icon, b.label, () => { ed.sculpt.paintBrush = id; this.buildToolbar(); }, ed.sculpt.paintBrush === id));
    }
  }

  updateHeader() {
    const ed = this.ed;
    this.modeSel.value = ed.mode;
    this.shadeBtns.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.shade ? b.dataset.shade === ed.viewShading : ed.xray));
    const H = this.vpHeader; H.innerHTML = '';
    if (ed.mode === 'edit') {
      const E = ed.edit;
      H.append(h('div', { class: 'btn-group' }, ...[['vert', '•', 'Vértice (1)'], ['edge', '╱', 'Arista (2)'], ['face', '▰', 'Cara (3)']].map(([m, i, t]) => h('button', { class: E.selectMode === m ? 'active' : '', title: t, onclick: () => E.setSelectMode(m) }, i + ' ' + t.split(' ')[0]))),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: E.proportional, onchange: e => { E.proportional = e.target.checked; } }), 'Proporcional (O)'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: E.showModifiers, onchange: e => { E.showModifiers = e.target.checked; E.obj.rebuild(); ed.requestRender(); } }), 'Mostrar modificadores'));
    }
    if (ed.mode === 'object' || ed.mode === 'edit') {
      H.append(h('select', { title: 'Pivote', onchange: e => { ed.pivotMode = e.target.value; } }, ...[['median', 'Pivote: punto medio'], ['cursor', 'Pivote: cursor 3D'], ['individual', 'Pivote: orígenes']].map(([v, t]) => h('option', { value: v, selected: ed.pivotMode === v }, t))));
    }
    if (ed.mode === 'sculpt' || ed.mode === 'paint') {
      const S = ed.sculpt.settings;
      H.append(...[
        ed.mode === 'paint' ? h('input', { type: 'color', value: S.color, oninput: e => { S.color = e.target.value; } }) : null,
        this.slider('Radio', S.radius, 5, 400, 1, v => { S.radius = v; }),
        this.slider('Fuerza', ed.mode === 'paint' ? S.paintStrength : S.strength, 0, 1, 0.01, v => { if (ed.mode === 'paint') S.paintStrength = v; else S.strength = v; }),
        h('span', { class: 'lbl' }, 'Simetría'), ...['x', 'y', 'z'].map(a => h('button', { class: 'tog' + (S.symmetry[a] ? ' active' : ''), onclick: e => { S.symmetry[a] = !S.symmetry[a]; e.target.classList.toggle('active'); } }, a.toUpperCase())),
        ed.mode === 'sculpt' ? h('button', { class: 'tog' + (S.invert ? ' active' : ''), title: 'Invertir (o mantén Ctrl)', onclick: e => { S.invert = !S.invert; e.target.classList.toggle('active'); } }, '− Invertir') : null,
      ].filter(Boolean));
    }
  }

  slider(label, val, min, max, step, fn) {
    const out = h('span', { class: 'val' }, fmt(val));
    return h('label', { class: 'slider' }, h('span', { class: 'lbl' }, label), h('input', { type: 'range', min, max, step, value: val, oninput: e => { const v = parseFloat(e.target.value); out.textContent = fmt(v); fn(v); } }), out);
  }

  // ------------------------------------------------------------------ outliner
  renderOutliner() {
    const ed = this.ed, O = this.outliner; O.innerHTML = '';
    const icon = o => o.type === 'mesh' ? '▽' : o.type === 'light' ? '☀' : o.type === 'image' ? '🖼' : '✛';
    const rows = (parentId, depth) => {
      for (const o of ed.objects.filter(x => (x.parentId || null) === parentId)) {
        const row = h('div', { class: 'ol-row' + (ed.selected.has(o) ? ' sel' : '') + (ed.activeObj === o ? ' act' : ''), draggable: true, style: { paddingLeft: (6 + depth * 14) + 'px' } },
          h('span', { class: 'ol-icon' }, icon(o)), h('span', { class: 'ol-name' }, o.name),
          o.type === 'mesh' && o.modifiers.length ? h('span', { class: 'ol-mod', title: 'Modificadores' }, '🔧') : null,
          h('span', { class: 'ol-eye' + (o.visible ? '' : ' off'), title: 'Visibilidad', onclick: e => { e.stopPropagation(); o.visible = !o.visible; o.node.visible = o.visible; ed.changed('objects'); } }, o.visible ? '👁' : '—'));
        row.addEventListener('click', e => { if (ed.mode !== 'object') ed.setMode('object'); if (e.shiftKey || e.ctrlKey) ed.toggleSelect(o); else ed.selectOnly(o); });
        row.addEventListener('dblclick', () => this.rename(o));
        row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/oid', o.id); });
        row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drop'); });
        row.addEventListener('dragleave', () => row.classList.remove('drop'));
        row.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); const id = +e.dataTransfer.getData('text/oid'); const c = ed.byId(id); if (c && c !== o) { ed.pushUndo('Emparentar'); ed.setParent(c, o); } });
        O.append(row); rows(o.id, depth + 1);
      }
    };
    rows(null, 0);
    O.ondragover = e => e.preventDefault();
    O.ondrop = e => { const id = +e.dataTransfer.getData('text/oid'); const c = ed.byId(id); if (c && c.parentId) { ed.pushUndo('Desemparentar'); ed.setParent(c, null); } };
    if (!ed.objects.length) O.append(h('div', { class: 'empty' }, 'Escena vacía — Mayús+A para añadir, o pide a Claude que cree algo.'));
  }

  rename(o = this.ed.activeObj) { if (!o) return; const n = prompt('Nuevo nombre:', o.name); if (n && n !== o.name) { this.ed.pushUndo('Renombrar'); const old = o.name; o.name = this.ed.uniqueName(n); o.node.name = o.name; this.ed.objects.forEach(x => x.modifiers?.forEach(m => { if (m.target === old) m.target = o.name; })); this.ed.changed('objects'); } }

  // ------------------------------------------------------------------ propiedades
  renderProps() {
    const ed = this.ed, o = ed.activeObj;
    const tabs = [['tool', '🛠', 'Herramienta'], ['object', '◻', 'Objeto'], ['modifiers', '🔧', 'Modificadores'], ['material', '◕', 'Material'], ['world', '🌐', 'Mundo']];
    if (o && o.type === 'light') tabs.splice(2, 2, ['light', '💡', 'Luz']);
    if (!tabs.find(t => t[0] === this.propTab)) this.propTab = 'object';
    this.propTabs.innerHTML = '';
    for (const [id, ic, t] of tabs) this.propTabs.append(h('button', { class: this.propTab === id ? 'active' : '', title: t, onclick: () => { this.propTab = id; this.renderProps(); } }, ic));
    const P = this.props; P.innerHTML = '';
    const sec = (title, ...kids) => h('div', { class: 'sec' }, h('div', { class: 'sec-title' }, title), ...kids);
    if (this.propTab === 'world') { P.append(this.worldPanel(sec)); return; }
    if (this.propTab === 'tool') { P.append(this.toolPanel(sec)); return; }
    if (!o) { P.append(h('div', { class: 'empty' }, 'Ningún objeto activo')); return; }
    if (this.propTab === 'object') {
      const n = o.node;
      P.append(sec('Objeto', this.field('Nombre', 'text', o.name, v => { this.ed.pushUndo('Renombrar'); const old = o.name; o.name = ed.uniqueName(v); n.name = o.name; ed.objects.forEach(x => x.modifiers?.forEach(m => { if (m.target === old) m.target = o.name; })); ed.changed('objects'); })),
        sec('Transformación',
          this.vec3('Posición', n.position.toArray(), v => { n.position.fromArray(v); ed.rebuildDependents([o]); }),
          this.vec3('Rotación °', [n.rotation.x * R2D, n.rotation.y * R2D, n.rotation.z * R2D], v => { n.rotation.set(v[0] / R2D, v[1] / R2D, v[2] / R2D); ed.rebuildDependents([o]); }),
          this.vec3('Escala', n.scale.toArray(), v => { n.scale.fromArray(v); ed.rebuildDependents([o]); }),
          o.type === 'mesh' ? h('div', { class: 'dims' }, 'Dimensiones: ' + (() => { const b = new THREE.Box3().setFromObject(n); const s = b.getSize(new THREE.Vector3()); return s.toArray().map(fmt).join(' × '); })()) : null),
      );
      if (o.type === 'mesh') P.append(sec('Sombreado',
        this.field('Modo', 'select', o.shading, v => { ed.pushUndo('Sombreado'); o.shading = v; o.touch(); o.rebuild(); ed.requestRender(); }, { options: [['flat', 'Plano'], ['smooth', 'Suave'], ['auto', 'Automático (ángulo)']] }),
        this.field('Ángulo auto', 'number', o.autoAngle, v => { o.autoAngle = v; o.touch(); o.rebuild(); ed.requestRender(); }, { step: 1 }),
        this.field('Proyecta sombra', 'bool', o.castShadow, v => { o.castShadow = v; o.node.castShadow = v; ed.requestRender(); }),
        h('div', { class: 'dims' }, `Base: ${o.mesh.nv} vért · ${o.mesh.f.length} caras — Evaluada: ${o.evaluated.nv} vért · ${o.evaluated.f.length} caras`)));
      if (o.type === 'image') P.append(sec('Imagen', this.field('Opacidad', 'range', o.image.opacity ?? 0.6, v => { o.image.opacity = v; o.node.material.opacity = v; ed.requestRender(); }, { min: 0, max: 1, step: 0.01 })));
    }
    if (this.propTab === 'modifiers' && o.type === 'mesh') P.append(this.modifierPanel(o, sec));
    if (this.propTab === 'material' && o.type === 'mesh') P.append(this.materialPanel(o, sec));
    if (this.propTab === 'light' && o.type === 'light') {
      const L = o.light; const upd = () => { o.touch(); o.buildLight(); ed.requestRender(); };
      P.append(sec('Luz', this.field('Tipo', 'select', L.kind, v => { L.kind = v; upd(); }, { options: [['sun', 'Sol'], ['point', 'Puntual'], ['spot', 'Foco'], ['hemi', 'Hemisférica']] }),
        this.field('Color', 'color', L.color, v => { L.color = v; upd(); }), this.field('Intensidad', 'number', L.intensity, v => { L.intensity = v; upd(); }, { step: 0.1 }),
        this.field('Distancia (0=∞)', 'number', L.distance, v => { L.distance = v; upd(); }), this.field('Ángulo foco', 'number', L.angle, v => { L.angle = v; upd(); }),
        this.field('Sombras', 'bool', L.castShadow, v => { L.castShadow = v; upd(); })));
    }
  }

  modifierPanel(o, sec) {
    const ed = this.ed; const wrap = h('div');
    const addSel = h('select', { onchange: e => { if (e.target.value) { this.run('add_modifier', { type: e.target.value }); } } }, h('option', { value: '' }, '＋ Añadir modificador…'), ...Object.entries(MODIFIERS).map(([k, v]) => h('option', { value: k }, v.label)));
    wrap.append(addSel);
    o.modifiers.forEach((md, i) => {
      const def = MODIFIERS[md.type];
      const upd = () => { o.touch(); o.rebuild(); ed.requestRender(); this.updateStatus(); };
      const card = h('div', { class: 'mod-card' + (md.enabled === false ? ' off' : '') },
        h('div', { class: 'mod-head' },
          h('input', { type: 'checkbox', checked: md.enabled !== false, title: 'Activar', onchange: e => { ed.pushUndo('Modificador'); md.enabled = e.target.checked; upd(); this.renderProps(); } }),
          h('b', {}, def.label), h('span', { class: 'spacer' }),
          h('button', { title: 'Subir', onclick: () => { if (i > 0) { ed.pushUndo('Mover modificador'); [o.modifiers[i - 1], o.modifiers[i]] = [o.modifiers[i], o.modifiers[i - 1]]; upd(); this.renderProps(); } } }, '▲'),
          h('button', { title: 'Bajar', onclick: () => { if (i < o.modifiers.length - 1) { ed.pushUndo('Mover modificador'); [o.modifiers[i + 1], o.modifiers[i]] = [o.modifiers[i], o.modifiers[i + 1]]; upd(); this.renderProps(); } } }, '▼'),
          h('button', { title: 'Aplicar', onclick: () => this.run('apply_modifier', { index: i }) }, '✓'),
          h('button', { title: 'Eliminar', onclick: () => this.run('remove_modifier', { index: i }) }, '✕')));
      for (const [k, dv] of Object.entries(def.params)) {
        let type = typeof dv === 'boolean' ? 'bool' : typeof dv === 'number' ? 'number' : 'text';
        let opts = {};
        if (k === 'axis') { type = 'select'; opts.options = [['x', 'X'], ['y', 'Y'], ['z', 'Z']]; }
        if (k === 'operation') { type = 'select'; opts.options = [['difference', 'Diferencia'], ['union', 'Unión'], ['intersect', 'Intersección']]; }
        if (k === 'target') { type = 'select'; opts.options = [['', '—'], ...ed.objects.filter(x => x !== o && x.type === 'mesh').map(x => [x.name, x.name])]; }
        if (k === 'levels') opts = { step: 1, min: 0, max: 5 };
        card.append(this.field(k, type, md[k], v => { ed.pushUndo('Modificador'); md[k] = v; if (k === 'target' && md.hideTarget) { const t = ed.byName(v); if (t) { t.visible = false; t.node.visible = false; ed.changed('objects'); } } upd(); }, { ...opts, step: opts.step ?? 0.01, live: type === 'number' }));
      }
      wrap.append(card);
    });
    if (!o.modifiers.length) wrap.append(h('div', { class: 'empty' }, 'Sin modificadores. Atajo: Ctrl+1…5 añade Subdivisión.'));
    return wrap;
  }

  materialPanel(o, sec) {
    const ed = this.ed, M = o.mat;
    const upd = () => { o.touch(); o.updateMaterial(); ed.requestRender(); };
    const set = k => v => { if (!this._matUndo) { ed.pushUndo('Material'); this._matUndo = true; setTimeout(() => this._matUndo = false, 800); } M[k] = v; upd(); };
    const presets = h('div', { class: 'presets' }, ...Object.entries(MATERIAL_PRESETS).filter(([k]) => !['plastic', 'gold', 'glass', 'skin', 'clay'].includes(k)).map(([k, p]) => h('button', { title: k, style: { background: p.color || M.color }, onclick: () => { ed.pushUndo('Material'); Object.assign(M, { metalness: 0, roughness: 0.5, transmission: 0, emissive: '#000000', clearcoat: 0, sheen: 0, ...p }); upd(); this.renderProps(); } }, k.replace('_', ' '))));
    return h('div', {},
      sec('Superficie (PBR)',
        this.field('Color base', 'color', M.color, set('color')), this.field('Metálico', 'range', M.metalness, set('metalness'), { min: 0, max: 1, step: 0.01 }), this.field('Rugosidad', 'range', M.roughness, set('roughness'), { min: 0, max: 1, step: 0.01 }),
        this.field('Emisión', 'color', M.emissive, set('emissive')), this.field('Intens. emisión', 'number', M.emissiveIntensity, set('emissiveIntensity'), { step: 0.1, live: true }),
        this.field('Opacidad', 'range', M.opacity, set('opacity'), { min: 0, max: 1, step: 0.01 }), this.field('Transmisión', 'range', M.transmission, set('transmission'), { min: 0, max: 1, step: 0.01 }),
        this.field('IOR', 'number', M.ior, set('ior'), { step: 0.01, live: true }), this.field('Barniz', 'range', M.clearcoat, set('clearcoat'), { min: 0, max: 1, step: 0.01 }),
        this.field('Brillo tela', 'range', M.sheen, set('sheen'), { min: 0, max: 1, step: 0.01 }), this.field('Iridiscencia', 'range', M.iridescence, set('iridescence'), { min: 0, max: 1, step: 0.01 }),
        this.field('Colores de vértice', 'bool', M.vertexColors, set('vertexColors')), this.field('Doble cara', 'bool', M.doubleSided, set('doubleSided')), this.field('Alambre', 'bool', M.wireframe, set('wireframe')),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => this.pickTexture(o) }, M.map ? 'Cambiar textura…' : 'Textura de color…'), M.map ? h('button', { class: 'btn', onclick: () => { M.map = null; upd(); this.renderProps(); } }, 'Quitar') : null)),
      sec('Presets', presets));
  }

  pickTexture(o) { const inp = h('input', { type: 'file', accept: 'image/*' }); inp.onchange = () => { const fr = new FileReader(); fr.onload = () => { this.ed.pushUndo('Textura'); o.mat.map = fr.result; o.touch(); o.updateMaterial(); this.renderProps(); }; fr.readAsDataURL(inp.files[0]); }; inp.click(); }

  worldPanel(sec) {
    const ed = this.ed, W = ed.world; const set = k => v => { W[k] = v; ed.applyWorld(); };
    return h('div', {}, sec('Mundo',
      this.field('Fondo', 'color', W.background, set('background')), this.field('Iluminación entorno', 'range', W.envIntensity, set('envIntensity'), { min: 0, max: 3, step: 0.05 }),
      this.field('Luces de estudio', 'bool', W.studio, set('studio')), this.field('Intensidad estudio', 'range', W.studioIntensity, set('studioIntensity'), { min: 0, max: 3, step: 0.05 }),
      this.field('Sombra en suelo', 'bool', W.groundShadow, set('groundShadow')), this.field('Niebla', 'bool', W.fog, set('fog')),
      this.field('Rejilla', 'bool', ed.showGrid, v => { ed.showGrid = v; ed.applyWorld(); }),
      this.field('Exposición', 'range', ed.renderer.toneMappingExposure, v => { ed.renderer.toneMappingExposure = v; ed.requestRender(); }, { min: 0.1, max: 3, step: 0.05 })));
  }

  toolPanel(sec) {
    const ed = this.ed;
    if (ed.mode === 'sculpt' || ed.mode === 'paint') {
      const S = ed.sculpt.settings, sc = ed.sculpt;
      const out = h('div', {});
      if (ed.mode === 'sculpt') out.append(sec('Pincel: ' + BRUSHES[sc.brush].label,
        this.field('Pincel', 'select', sc.brush, v => { sc.brush = v; this.buildToolbar(); }, { options: Object.entries(BRUSHES).map(([k, b]) => [k, b.label]) }),
        this.field('Radio (px)', 'range', S.radius, v => { S.radius = v; }, { min: 5, max: 400, step: 1 }), this.field('Fuerza', 'range', S.strength, v => { S.strength = v; }, { min: 0, max: 1, step: 0.01 }),
        this.field('Caída', 'select', S.falloff, v => { S.falloff = v; }, { options: [['smooth', 'Suave'], ['sphere', 'Esfera'], ['linear', 'Lineal'], ['sharp', 'Afilada'], ['constant', 'Constante']] }),
        this.field('Invertir', 'bool', S.invert, v => { S.invert = v; }), this.field('Sólo caras frontales', 'bool', S.frontFaces, v => { S.frontFaces = v; }),
        this.field('Auto-suavizado', 'range', S.autoSmooth, v => { S.autoSmooth = v; }, { min: 0, max: 1, step: 0.01 }), this.field('Espaciado', 'range', S.spacing, v => { S.spacing = v; }, { min: 0.02, max: 1, step: 0.01 }),
        h('div', { class: 'row' }, ...['x', 'y', 'z'].map(a => this.field('Simetría ' + a.toUpperCase(), 'bool', S.symmetry[a], v => { S.symmetry[a] = v; })))),
        sec('Malla', h('div', { class: 'dims' }, `${ed.activeObj.mesh.nv} vértices — para más detalle subdivide.`),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { ed.pushUndo('Subdividir'); sc.subdivide(1); this.renderProps(); } }, 'Subdividir ×1'), h('button', { class: 'btn', onclick: () => this.run('smooth_verts', { factor: 0.5, iterations: 3 }) }, 'Suavizar todo')),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => sc.clearMask() }, 'Borrar máscara (Alt+M)'), h('button', { class: 'btn', onclick: () => sc.invertMask() }, 'Invertir máscara (Ctrl+I)'))),
        sec('Atajos', h('div', { class: 'help-small' }, 'Ctrl = invertir · Mayús = suavizar · [ ] radio · Mayús+[ ] fuerza · Ctrl+rueda radio · F/Mayús+F tamaño')));
      else out.append(sec('Pintura de vértices', this.field('Color', 'color', S.color, v => { S.color = v; }), this.field('Radio (px)', 'range', S.radius, v => { S.radius = v; }, { min: 5, max: 400, step: 1 }), this.field('Fuerza', 'range', S.paintStrength, v => { S.paintStrength = v; }, { min: 0, max: 1, step: 0.01 }),
        this.field('Caída', 'select', S.falloff, v => { S.falloff = v; }, { options: [['smooth', 'Suave'], ['linear', 'Lineal'], ['constant', 'Constante']] }),
        h('div', { class: 'row' }, ...['x', 'y', 'z'].map(a => this.field('Sim ' + a.toUpperCase(), 'bool', S.symmetry[a], v => { S.symmetry[a] = v; }))),
        h('button', { class: 'btn', onclick: () => { ed.pushUndo('Rellenar color'); sc.fillColor(S.color); } }, 'Rellenar todo con el color'),
        h('div', { class: 'help-small' }, 'Ctrl = borrar a blanco · Cuentagotas para tomar color')));
      return out;
    }
    if (ed.mode === 'edit') {
      const E = ed.edit;
      return h('div', {}, sec('Edición', h('div', { class: 'dims' }, `Selección: ${E.selV.size} vért · ${E.edgeKeys().length} aristas · ${E.faces().length} caras`),
        this.field('Edición proporcional', 'bool', E.proportional, v => { E.proportional = v; }), this.field('Radio proporcional', 'number', E.propRadius, v => { E.propRadius = v; }, { step: 0.1, live: true })),
        sec('Atajos', h('div', { class: 'help-small' }, '1/2/3 vértice/arista/cara · Alt+clic bucle · Ctrl+Alt+clic anillo · L enlazado · E extruir · I insertar · Ctrl+B biselar · Ctrl+R corte · M fusionar · F rellenar · X eliminar · P separar · O proporcional')));
    }
    return h('div', {}, sec('Objeto', h('div', { class: 'help-small' }, 'Clic seleccionar · Mayús+clic añadir · arrastrar = caja · G/R/S transformar (X/Y/Z eje, Ctrl ajustar) · Mayús+A añadir · Mayús+D duplicar · Tab edición · Rueda zoom · Botón central/Alt+izq. orbitar · Clic derecho desplazar · Mayús+clic der. cursor 3D')));
  }

  field(label, type, value, onChange, opts = {}) {
    let input;
    if (type === 'bool') input = h('input', { type: 'checkbox', checked: !!value, onchange: e => onChange(e.target.checked) });
    else if (type === 'color') input = h('input', { type: 'color', value: value || '#ffffff', oninput: e => onChange(e.target.value) });
    else if (type === 'select') input = h('select', { onchange: e => onChange(e.target.value) }, ...opts.options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
    else if (type === 'range') { const out = h('span', { class: 'val' }, fmt(value)); const r = h('input', { type: 'range', min: opts.min, max: opts.max, step: opts.step, value, oninput: e => { out.textContent = fmt(+e.target.value); onChange(parseFloat(e.target.value)); } }); input = h('span', { class: 'range-wrap' }, r, out); }
    else if (type === 'number') input = this.numInput(value, onChange, opts);
    else input = h('input', { type: 'text', value: value ?? '', onchange: e => onChange(e.target.value) });
    return h('label', { class: 'field' + (type === 'bool' ? ' bool' : '') }, h('span', { class: 'flabel' }, label), input);
  }

  // número con arrastre horizontal (como Blender)
  numInput(value, onChange, opts = {}) {
    const inp = h('input', { type: 'number', value: fmt(value), step: opts.step ?? 0.1 });
    inp.addEventListener('focus', () => this._editingField = true); inp.addEventListener('blur', () => this._editingField = false);
    inp.addEventListener('change', () => onChange(parseFloat(inp.value) || 0));
    if (opts.live) inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (!isNaN(v)) onChange(v); });
    inp.addEventListener('keydown', e => e.stopPropagation());
    let drag = null;
    inp.addEventListener('pointerdown', e => { if (document.activeElement === inp) return; drag = { x: e.clientX, v: parseFloat(inp.value) || 0, moved: false }; inp.setPointerCapture(e.pointerId); e.preventDefault(); });
    inp.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 2) drag.moved = true; if (!drag.moved) return; const st = (opts.step ?? 0.1) * (e.shiftKey ? 0.1 : 1); const v = drag.v + Math.round(dx / 4) * st; inp.value = fmt(v); onChange(v); });
    inp.addEventListener('pointerup', () => { if (drag && !drag.moved) { inp.focus(); inp.select(); } drag = null; });
    return inp;
  }

  vec3(label, v, onChange) {
    const vals = v.slice();
    const ed = this.ed; let pushed = false;
    const mk = i => this.numInput(vals[i], x => { if (!pushed) { ed.pushUndo('Transformar'); pushed = true; setTimeout(() => pushed = false, 1000); } vals[i] = x; onChange(vals.slice()); ed.changed('transform'); }, { step: 0.1, live: true });
    return h('div', { class: 'field vec' }, h('span', { class: 'flabel' }, label), h('div', { class: 'vec3' }, h('span', { class: 'ax-x' }, 'X'), mk(0), h('span', { class: 'ax-y' }, 'Y'), mk(1), h('span', { class: 'ax-z' }, 'Z'), mk(2)));
  }

  // ------------------------------------------------------------------ panel de última operación
  renderLastOp(open = false) {
    const ed = this.ed, L = ed.lastOp, el = this.lastOpEl; el.innerHTML = '';
    if (!L) { el.style.display = 'none'; return; }
    const op = OPERATORS[L.name]; if (!op) return;
    el.style.display = 'block';
    const body = h('div', { class: 'lastop-body' });
    const title = h('div', { class: 'lastop-title', onclick: () => el.classList.toggle('collapsed') }, '▾ ' + op.label + (L.params.type && PRIMITIVES[L.params.type] ? ': ' + PRIMITIVES[L.params.type].label : ''));
    for (const [k, v] of Object.entries(L.params)) {
      if (k === 'type' || k === 'name' || typeof v === 'object') continue;
      const type = typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'number' : 'text';
      body.append(this.field(k, type, v, nv => { try { redoLast(ed, { [k]: nv }); } catch (e) { this.message('⚠ ' + e.message); } }, { step: Number.isInteger(v) ? 1 : 0.01 }));
    }
    el.append(title, body); if (open) el.classList.remove('collapsed');
  }

  // ------------------------------------------------------------------ consola
  buildConsole() {
    const c = this.console = $('#console');
    this.code = h('textarea', { spellcheck: false, placeholder: '// JavaScript con la API de Forja3D. Ctrl+Enter para ejecutar.\napi.clear();\nconst c = api.add("cube", {size: 1, position: [0, 0.5, 0], material: "oro"});\nc.bevel(0.05);' });
    this.code.value = localStorage.getItem('forja-console') || EXAMPLES[0].code;
    this.out = h('pre', { class: 'console-out' });
    const ex = h('select', { onchange: e => { const x = EXAMPLES[+e.target.value]; if (x) this.code.value = x.code; e.target.value = ''; } }, h('option', { value: '' }, 'Ejemplos…'), ...EXAMPLES.map((x, i) => h('option', { value: i }, x.name)));
    c.append(h('div', { class: 'console-bar' }, h('b', {}, '{ } Consola de scripts'), ex, h('button', { class: 'btn primary', onclick: () => this.runConsole() }, '▶ Ejecutar (Ctrl+Enter)'), h('button', { class: 'btn', onclick: () => this.showAPIDocs() }, 'API'), h('span', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => this.toggleConsole() }, '✕')),
      h('div', { class: 'console-body' }, this.code, this.out));
    this.code.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.runConsole(); } if (e.key === 'Tab') { e.preventDefault(); const s = this.code.selectionStart; this.code.setRangeText('  ', s, s, 'end'); } });
  }
  async runConsole() {
    localStorage.setItem('forja-console', this.code.value);
    this.out.textContent = '…';
    try { const r = await runScript(this.ed, this.api, this.code.value); this.out.textContent = (r.logs.join('\n') + (r.result !== undefined ? '\n→ ' + JSON.stringify(r.result, null, 1) : '') + `\n✓ ${r.ms} ms`).trim(); this.out.className = 'console-out ok'; }
    catch (e) { this.out.textContent = (e.logs ? e.logs.join('\n') + '\n' : '') + '✖ ' + e.message; this.out.className = 'console-out err'; }
  }
  toggleConsole() { document.body.classList.toggle('console-open'); setTimeout(() => this.ed.resize(), 0); if (document.body.classList.contains('console-open')) this.code.focus(); }
  togglePanel(which) { document.body.classList.toggle(which === 'right' ? 'hide-right' : 'hide-left'); setTimeout(() => this.ed.resize(), 0); }

  // ------------------------------------------------------------------ estado
  updateStatus() {
    const ed = this.ed, s = ed.stats();
    const modeName = { object: 'Objeto', edit: 'Edición', sculpt: 'Esculpir', paint: 'Pintura' }[ed.mode];
    let sel = '';
    if (ed.mode === 'edit' && ed.edit.obj) sel = ` | Sel: ${ed.edit.selV.size}v ${ed.edit.faces().length}c`;
    this.status.innerHTML = '';
    this.status.append(h('span', { class: 'hint' }, this.hint()), h('span', { class: 'spacer' }), h('span', { class: 'msg' }, this.lastMsg || ''),
      h('span', {}, `${modeName} | ${ed.activeObj ? ed.activeObj.name : '—'}${sel} | Objetos ${s.objects} · Vért ${s.verts.toLocaleString()} · Caras ${s.faces.toLocaleString()} · Tris ${s.tris.toLocaleString()}`));
  }
  hint() {
    const m = this.ed.mode;
    if (m === 'edit') return '🖱 Clic: seleccionar · Mayús: añadir · Alt+clic: bucle · Tab: salir';
    if (m === 'sculpt') return '🖱 Arrastrar: esculpir · Ctrl: invertir · Mayús: suavizar · Botón central: orbitar';
    if (m === 'paint') return '🖱 Arrastrar: pintar · Ctrl: borrar · Botón central: orbitar';
    return '🖱 Clic: seleccionar · Central/Alt+izq.: orbitar · Der.: desplazar · Rueda: zoom · F3: buscar';
  }
  message(m) {
    this.lastMsg = m; this.toast.textContent = m; this.toast.classList.add('show'); clearTimeout(this._tt); this._tt = setTimeout(() => this.toast.classList.remove('show'), 2600); this.updateStatus();
  }
  setBridge(s) {
    this.bridgeEl.className = 'bridge ' + (s === 'conectado' ? 'on' : s === 'conectando' ? 'wait' : 'off');
    this.bridgeTxt.textContent = s === 'conectado' ? 'Claude conectado' : 'MCP ' + s;
  }

  // ------------------------------------------------------------------ archivos
  saveProject() { download(new Blob([JSON.stringify(this.ed.toProject())], { type: 'application/json' }), 'escena.forja.json'); this.message('Proyecto guardado'); }
  openProject() { this.importDialog('.json'); }
  importDialog(accept = '.glb,.gltf,.obj,.fbx,.stl,.ply,.json,image/*') {
    const inp = h('input', { type: 'file', accept, multiple: true });
    inp.onchange = async () => { for (const f of inp.files) { try { await importFile(this.ed, f); this.message('Importado: ' + f.name); } catch (e) { this.message('⚠ ' + e.message); } } };
    inp.click();
  }
  async exportAs(fmt, selectedOnly = false) {
    try { const b = await exportModel(this.ed, fmt, { selectedOnly }); download(b, 'modelo.' + fmt); this.message('Exportado ' + fmt.toUpperCase()); } catch (e) { this.message('⚠ ' + e.message); }
  }
  renderImage() {
    const url = this.ed.screenshot({ width: 1920, height: 1080, view: 'current' });
    fetch(url).then(r => r.blob()).then(b => download(b, 'render.jpg'));
  }

  // ------------------------------------------------------------------ ayuda
  dialog(title, content) {
    const bg = h('div', { class: 'dialog-bg', onclick: e => { if (e.target === bg) bg.remove(); } }, h('div', { class: 'dialog' }, h('div', { class: 'dialog-title' }, title, h('button', { onclick: () => bg.remove() }, '✕')), h('div', { class: 'dialog-body' }, content)));
    document.body.append(bg);
  }
  showHelp() {
    const rows = [
      ['General', 'Tab: Objeto/Edición · Ctrl+Z / Ctrl+Mayús+Z · F3 buscar · N panel · T herramientas · Z sombreado · Alt+Z rayos X · F12 render · Ctrl+S guardar'],
      ['Vista', 'Central: orbitar · Mayús+central / clic derecho: desplazar · Rueda: zoom · Alt+izq.: orbitar (portátil) · Num1/3/7 vistas · Num5 orto · Num. encuadrar · Inicio todo'],
      ['Objeto', 'Mayús+A añadir · G/R/S + X/Y/Z (doble = local) + números · Ctrl ajuste · Mayús+D duplicar · X eliminar · Ctrl+J unir · Ctrl+A aplicar · Ctrl+P emparentar · H ocultar · Ctrl+1..5 subdivisión · Mayús+clic der. cursor 3D · Mayús+S ajustar · . pivote'],
      ['Edición', '1/2/3 modos · A/Alt+A · Ctrl+I invertir · arrastrar caja · Alt+clic bucle · Ctrl+Alt+clic anillo · L/Ctrl+L enlazado · Ctrl+/- crecer · E extruir (Alt individual) · I insertar · Ctrl+B biselar · Ctrl+R corte bucle · W subdividir · M fusionar · F rellenar · J disolver · X eliminar · P separar · Mayús+D duplicar · Mayús+N normales · O proporcional (rueda radio)'],
      ['Esculpir', 'X dibujar · C arcilla · L capa · I inflar · S suavizar · Mayús+T aplanar · P pellizcar · G agarrar · K serpiente · M máscara · Ctrl invertir · Mayús suavizar · [ ] radio · Mayús+[ ] fuerza · Alt+M borrar máscara'],
    ];
    this.dialog('Atajos de teclado', h('div', { class: 'help' }, ...rows.map(([t, d]) => h('div', {}, h('h4', {}, t), h('p', {}, d)))));
  }
  showMCPHelp() {
    const path = '/ruta/a/forja3d';
    this.dialog('Conectar con Claude (MCP)', h('div', { class: 'help' },
      h('p', {}, 'Estado: ', h('b', {}, this.bridgeTxt.textContent)),
      h('p', {}, '1. En la carpeta del proyecto: ', h('code', {}, 'npm install && npm run build')),
      h('p', {}, '2. Registra el servidor MCP en Claude Code:'), h('pre', {}, `claude mcp add forja3d -- node ${path}/server/mcp.js`),
      h('p', {}, '   o en Claude Desktop (claude_desktop_config.json):'), h('pre', {}, JSON.stringify({ mcpServers: { forja3d: { command: 'node', args: [`${path}/server/mcp.js`] } } }, null, 2)),
      h('p', {}, '3. Abre ', h('code', {}, 'http://localhost:7777'), ' (el servidor MCP lo sirve). El indicador se pondrá verde.'),
      h('p', {}, '4. Pide a Claude: "Crea un dragón low-poly", o adjunta una imagen y pídele que la modele. Claude usará las herramientas build_model, screenshot, etc. y verás el modelo aparecer aquí en directo.')));
  }
  showAPIDocs() { this.dialog('API de scripting', h('pre', { class: 'docs' }, API_DOCS)); }
}
