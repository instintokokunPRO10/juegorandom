// Núcleo del editor: escena, objetos, selección, modos, deshacer, render.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { PolyMesh } from '../core/PolyMesh.js';
import { evaluateModifiers } from '../core/modifiers.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export function ensureBVH(geom) { if (!geom.boundsTree) geom.computeBoundsTree(); return geom.boundsTree; }

let _id = 1;

export const DEFAULT_MAT = { color: '#b8b8b8', metalness: 0, roughness: 0.5, emissive: '#000000', emissiveIntensity: 1, opacity: 1, transmission: 0, ior: 1.45, thickness: 0.5, clearcoat: 0, clearcoatRoughness: 0.1, sheen: 0, sheenColor: '#ffffff', iridescence: 0, wireframe: false, doubleSided: false, vertexColors: true, map: null };

// ---------- matcap para el modo sólido ----------
function makeMatcap() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const grd = g.createRadialGradient(100, 80, 10, 128, 128, 140);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.35, '#d0d0d0'); grd.addColorStop(0.8, '#707070'); grd.addColorStop(1, '#383838');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class EObject {
  constructor(editor, o = {}) {
    this.editor = editor;
    this.id = o.id || _id++; if (this.id >= _id) _id = this.id + 1;
    this.type = o.type || 'mesh';
    this.name = editor.uniqueName(o.name || (this.type === 'mesh' ? 'Malla' : this.type));
    this.rev = 0;
    this.visible = o.visible !== false;
    this.parentId = o.parentId || null;
    if (this.type === 'mesh') {
      this.mesh = o.mesh || new PolyMesh();
      this.modifiers = o.modifiers || [];
      this.mat = { ...DEFAULT_MAT, ...(o.mat || {}) };
      this.shading = o.shading || 'auto';
      this.autoAngle = o.autoAngle ?? 35;
      this.castShadow = o.castShadow !== false;
      this.node = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial());
      this.node.castShadow = this.castShadow; this.node.receiveShadow = true;
    } else if (this.type === 'light') {
      this.light = { kind: 'sun', color: '#ffffff', intensity: 3, distance: 0, angle: 35, penumbra: 0.3, castShadow: true, ...(o.light || {}) };
      this.node = new THREE.Group();
    } else if (this.type === 'empty') {
      this.node = new THREE.Group();
      const ax = new THREE.AxesHelper(0.6); ax.userData.helper = true; this.node.add(ax);
    } else if (this.type === 'image') {
      this.image = o.image; // {src, opacity, width}
      this.node = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    }
    this.node.userData.eobj = this;
    this.node.name = this.name;
    if (o.position) this.node.position.fromArray(o.position);
    if (o.rotation) this.node.rotation.set(...o.rotation);
    if (o.scale) this.node.scale.fromArray(typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale);
    this.node.visible = this.visible;
    this.rebuild();
  }

  touch() { this.rev++; }

  get evaluated() { return this._evaluated || this.mesh; }

  rebuild({ positionsOnly = false } = {}) {
    if (this.type === 'mesh') {
      let m = this.mesh;
      const mods = this.modifiers.filter(md => md.enabled !== false && (this.editor.mode !== 'sculpt' || md.type === 'mirror' && false));
      const showMods = !(this.editor.mode === 'sculpt' && this.editor.activeObj === this) && !(this.editor.mode === 'edit' && this.editor.activeObj === this && this.editor.edit && !this.editor.edit.showModifiers);
      if (mods.length && showMods) { try { m = evaluateModifiers(this, m); } catch (e) { console.warn('Modificador falló', e); } }
      this._evaluated = m;
      const sculpting = this.editor.mode === 'sculpt' && this.editor.activeObj === this;
      const g = m.toGeometry(sculpting ? 'smooth' : this.shading, this.autoAngle);
      if (this.node.geometry) { this.node.geometry.disposeBoundsTree?.(); this.node.geometry.dispose(); }
      this.node.geometry = g;
      this.updateMaterial();
    } else if (this.type === 'light') this.buildLight();
    else if (this.type === 'image') this.buildImage();
  }

  updateMaterial() {
    if (this.type !== 'mesh') return;
    const ed = this.editor, M = this.mat;
    const hasColors = !!this.evaluated.colors && M.vertexColors;
    const shading = ed.viewShading;
    let mat = this.node.material;
    const want = shading === 'solid' ? 'MeshMatcapMaterial' : 'MeshPhysicalMaterial';
    if (mat.type !== want) { mat.dispose(); mat = this.node.material = shading === 'solid' ? new THREE.MeshMatcapMaterial({ matcap: ed.matcap }) : new THREE.MeshPhysicalMaterial(); }
    mat.color.set(M.color);
    mat.vertexColors = hasColors;
    mat.side = M.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
    mat.wireframe = M.wireframe || shading === 'wireframe';
    const xray = ed.xray && (ed.mode !== 'object' || true);
    mat.transparent = M.opacity < 1 || xray || M.transmission > 0;
    mat.opacity = xray ? Math.min(M.opacity, 0.45) : M.opacity;
    mat.depthWrite = !(xray);
    if (mat.isMeshPhysicalMaterial) {
      mat.metalness = M.metalness; mat.roughness = M.roughness;
      mat.emissive.set(M.emissive); mat.emissiveIntensity = M.emissiveIntensity;
      mat.transmission = M.transmission; mat.ior = M.ior; mat.thickness = M.thickness;
      mat.clearcoat = M.clearcoat; mat.clearcoatRoughness = M.clearcoatRoughness;
      mat.sheen = M.sheen; mat.sheenColor.set(M.sheenColor); mat.iridescence = M.iridescence;
      if (M.map && (!mat.map || mat.map.userData.src !== M.map)) {
        const t = new THREE.TextureLoader().load(M.map); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.src = M.map; mat.map = t;
      } else if (!M.map && mat.map) mat.map = null;
    }
    const inEdit = (ed.mode === 'edit') && ed.activeObj === this;
    mat.polygonOffset = inEdit; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
    mat.needsUpdate = true;
  }

  buildLight() {
    const L = this.light; const n = this.node;
    if (this._light) { n.remove(this._light); this._light.dispose?.(); }
    if (this._icon) n.remove(this._icon);
    let light;
    const col = new THREE.Color(L.color);
    if (L.kind === 'point') { light = new THREE.PointLight(col, L.intensity * 10, L.distance, 2); }
    else if (L.kind === 'spot') { light = new THREE.SpotLight(col, L.intensity * 10, L.distance, L.angle * Math.PI / 180, L.penumbra, 2); }
    else if (L.kind === 'hemi') { light = new THREE.HemisphereLight(col, 0x444444, L.intensity); }
    else { light = new THREE.DirectionalLight(col, L.intensity); }
    if (light.target) { light.target.position.set(0, -1, 0); n.add(light.target); }
    if (light.shadow && L.castShadow) {
      light.castShadow = true; light.shadow.mapSize.set(2048, 2048); light.shadow.bias = -0.0005; light.shadow.normalBias = 0.02;
      if (light.isDirectionalLight) { const c = light.shadow.camera; c.left = c.bottom = -15; c.right = c.top = 15; c.near = 0.1; c.far = 100; light.position.set(0, 0, 0); }
    }
    n.add(light); this._light = light;
    // icono seleccionable
    const icon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), new THREE.MeshBasicMaterial({ color: col, wireframe: true }));
    if (light.target) { const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1.2, 0)]), new THREE.LineBasicMaterial({ color: col })); icon.add(ln); }
    icon.userData.eobj = this; icon.userData.helper = true; n.add(icon); this._icon = icon;
    icon.visible = this.editor.showHelpers !== false;
  }

  buildImage() {
    const I = this.image; if (!I) return;
    const mat = this.node.material;
    new THREE.TextureLoader().load(I.src, t => {
      t.colorSpace = THREE.SRGBColorSpace; mat.map = t; mat.needsUpdate = true;
      const w = I.width || 4, h = w * t.image.height / t.image.width;
      this.node.geometry.dispose(); this.node.geometry = new THREE.PlaneGeometry(w, h);
      this.editor.requestRender();
    });
    mat.opacity = I.opacity ?? 0.6;
  }

  serialize(full = false) {
    const o = { id: this.id, type: this.type, name: this.name, visible: this.visible, parentId: this.parentId };
    if (this.type === 'mesh') {
      o.mesh = full ? this.mesh.toJSON() : this.mesh.serialize();
      o.modifiers = JSON.parse(JSON.stringify(this.modifiers)); o.mat = { ...this.mat }; o.shading = this.shading; o.autoAngle = this.autoAngle; o.castShadow = this.castShadow;
    }
    if (this.type === 'light') o.light = { ...this.light };
    if (this.type === 'image') o.image = { ...this.image };
    return o;
  }

  transformData() { return { p: this.node.position.toArray(), r: [this.node.rotation.x, this.node.rotation.y, this.node.rotation.z], s: this.node.scale.toArray(), v: this.visible, parentId: this.parentId, name: this.name }; }

  info() {
    const o = { name: this.name, type: this.type, position: this.node.position.toArray().map(r3), rotationDeg: [this.node.rotation.x, this.node.rotation.y, this.node.rotation.z].map(x => r3(x * 180 / Math.PI)), scale: this.node.scale.toArray().map(r3), visible: this.visible };
    if (this.parentId) o.parent = this.editor.byId(this.parentId)?.name;
    if (this.type === 'mesh') {
      const b = new THREE.Box3().setFromObject(this.node);
      o.vertices = this.mesh.nv; o.faces = this.mesh.f.length; o.evaluatedFaces = this.evaluated.f.length;
      o.bboxWorld = { min: b.min.toArray().map(r3), max: b.max.toArray().map(r3) };
      o.modifiers = this.modifiers.map(m => ({ ...m }));
      o.material = { color: this.mat.color, metalness: this.mat.metalness, roughness: this.mat.roughness, emissive: this.mat.emissive, opacity: this.mat.opacity, transmission: this.mat.transmission };
      o.shading = this.shading;
      o.vertexColors = !!this.mesh.colors;
    }
    if (this.type === 'light') o.light = { ...this.light };
    return o;
  }
}
const r3 = x => Math.round(x * 1000) / 1000;

export class Editor extends EventTarget {
  constructor(container) {
    super();
    this.container = container;
    this.objects = [];
    this.selected = new Set();
    this.activeObj = null;
    this.mode = 'object';
    this.viewShading = 'material';
    this.xray = false;
    this.showGrid = true;
    this.showWire = false;
    this.showHelpers = true;
    this.undoStack = []; this.redoStack = [];
    this.serialCache = new Map();
    this.cursor = new THREE.Vector3();
    this.pivotMode = 'median';
    this.tool = 'select';
    this.world = { background: '#474747', envIntensity: 0.6, studio: true, studioIntensity: 1, fog: false, groundShadow: true };
    this._needsRender = true;
    this.initRenderer();
    this.initScene();
  }

  // ------------------------------------------------ eventos
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  on(type, fn) { this.addEventListener(type, e => fn(e.detail)); }
  changed(what = 'scene') { this.emit('change', what); this.requestRender(); }

  // ------------------------------------------------ render
  initRenderer() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.container.appendChild(r.domElement);
    r.domElement.tabIndex = 0;
    this.matcap = makeMatcap();
  }

  initScene() {
    const s = this.scene = new THREE.Scene();
    this.root = new THREE.Group(); s.add(this.root);
    this.overlay = new THREE.Group(); s.add(this.overlay);
    const w = this.container.clientWidth || 800, h = this.container.clientHeight || 600;
    this.perspCam = new THREE.PerspectiveCamera(45, w / h, 0.01, 2000);
    this.perspCam.position.set(7, 5, 9);
    this.orthoCam = new THREE.OrthographicCamera(-5, 5, 5, -5, -1000, 1000);
    this.camera = this.perspCam;
    const c = this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    c.enableDamping = false; c.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    c.zoomSpeed = 1.2; c.screenSpacePanning = true;
    c.addEventListener('change', () => this.requestRender());

    // entorno / luces de estudio
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environment = this.envTex;
    this.studio = new THREE.Group();
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444455, 0.35);
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(5, 10, 6); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 60 });
    this.studio.add(hemi, key); this.studioKey = key; s.add(this.studio);
    // sombra en el suelo
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.25, depthWrite: false }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true; this.ground.renderOrder = -1; this.ground.position.y = -0.0005; s.add(this.ground);
    // rejilla + ejes
    this.grid = new THREE.Group();
    const g1 = new THREE.GridHelper(100, 100, 0x6a6a6a, 0x5c5c5c); g1.material.transparent = true; g1.material.opacity = 0.7;
    const g2 = new THREE.GridHelper(100, 10, 0x7a7a7a, 0x7a7a7a); g2.material.transparent = true; g2.material.opacity = 0.9;
    const ax = (a, b, col) => new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: col }));
    this.grid.add(g1, g2, ax(new THREE.Vector3(-50, 0.001, 0), new THREE.Vector3(50, 0.001, 0), 0xc33f4f), ax(new THREE.Vector3(0, 0.001, -50), new THREE.Vector3(0, 0.001, 50), 0x3f7fc3));
    s.add(this.grid);
    // cursor 3D
    const cg = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.12, 24), new THREE.MeshBasicMaterial({ color: 0xff3333, depthTest: false, side: THREE.DoubleSide }));
    cg.add(ring); cg.renderOrder = 999; this.cursorObj = cg; ring.renderOrder = 999; this.overlay.add(cg);

    // gizmo de transformación
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmoHelper = this.gizmo.getHelper ? this.gizmo.getHelper() : this.gizmo;
    this.overlay.add(this.gizmoHelper);
    this.gizmo.addEventListener('dragging-changed', e => { this.controls.enabled = !e.value; this.emit('gizmo-drag', e.value); });
    this.gizmo.addEventListener('change', () => this.requestRender());
    this.gizmoTarget = new THREE.Object3D(); this.scene.add(this.gizmoTarget);
    this.gizmo.setSize(0.9);

    // post: contorno de selección
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(s, this.camera); this.composer.addPass(this.renderPass);
    this.outline = new OutlinePass(new THREE.Vector2(w, h), s, this.camera);
    Object.assign(this.outline, { edgeStrength: 4, edgeThickness: 1, edgeGlow: 0, pulsePeriod: 0 });
    this.outline.visibleEdgeColor.set(0xff9a1f); this.outline.hiddenEdgeColor.set(0x7a4a10);
    this.composer.addPass(this.outline);
    this.composer.addPass(new OutputPass());

    this.applyWorld();
    new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
    const loop = () => { requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  requestRender() { this._needsRender = true; }

  frame() {
    this.emit('frame');
    if (!this._needsRender) return;
    this._needsRender = false;
    const d = this.camera.position.distanceTo(this.controls.target);
    this.cursorObj.position.copy(this.cursor); this.cursorObj.quaternion.copy(this.camera.quaternion);
    this.cursorObj.scale.setScalar(this.camera.isOrthographicCamera ? (this.orthoCam.top - this.orthoCam.bottom) / this.orthoCam.zoom * 0.04 : d * 0.04);
    this.outline.selectedObjects = this.mode === 'object' ? Array.from(this.selected).filter(o => o.visible).map(o => o.type === 'light' ? o._icon : o.node).filter(Boolean) : [];
    this.outline.visibleEdgeColor.set(0xff9a1f);
    this.composer.render();
    this.emit('rendered');
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h); this.composer.setSize(w, h);
    this.perspCam.aspect = w / h; this.perspCam.updateProjectionMatrix();
    const o = this.orthoCam, hh = (o.top - o.bottom) / 2; o.left = -hh * w / h; o.right = hh * w / h; o.updateProjectionMatrix();
    this.requestRender();
  }

  applyWorld() {
    const W = this.world;
    this.scene.background = new THREE.Color(W.background);
    this.scene.environment = W.envIntensity > 0 ? this.envTex : null;
    this.scene.environmentIntensity = W.envIntensity;
    this.studio.visible = W.studio; this.studio.children.forEach(l => l.intensity = (l.isHemisphereLight ? 0.35 : 1.2) * W.studioIntensity);
    this.ground.visible = W.groundShadow;
    this.grid.visible = this.showGrid;
    this.scene.fog = W.fog ? new THREE.Fog(W.background, 10, 60) : null;
    this.requestRender();
  }

  setViewShading(s) { this.viewShading = s; this.objects.forEach(o => o.updateMaterial()); this.studio.visible = this.world.studio; this.changed('view'); }
  setXray(v) { this.xray = v; this.objects.forEach(o => o.updateMaterial()); this.changed('view'); }

  // ------------------------------------------------ cámara
  setCamera(ortho) {
    const from = this.camera, to = ortho ? this.orthoCam : this.perspCam;
    if (from === to) return;
    if (ortho) {
      const d = this.perspCam.position.distanceTo(this.controls.target);
      const hh = d * Math.tan(THREE.MathUtils.degToRad(this.perspCam.fov / 2));
      const asp = this.container.clientWidth / this.container.clientHeight;
      Object.assign(this.orthoCam, { top: hh, bottom: -hh, left: -hh * asp, right: hh * asp, zoom: 1 }); this.orthoCam.updateProjectionMatrix();
    }
    to.position.copy(from.position); to.quaternion.copy(from.quaternion); to.up.copy(from.up);
    this.camera = to; this.controls.object = to; this.gizmo.camera = to; this.renderPass.camera = to; this.outline.renderCamera = to;
    this.controls.update(); this.changed('camera');
  }

  viewAxis(name) {
    const t = this.controls.target, d = Math.max(2, this.camera.position.distanceTo(t));
    const dirs = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001] };
    const v = dirs[name]; if (!v) return;
    this.camera.position.copy(t).add(new THREE.Vector3(...v).normalize().multiplyScalar(d));
    this.camera.lookAt(t); this.controls.update(); this.requestRender();
  }

  frameObjects(list = null, dir = null) {
    const objs = list || (this.selected.size ? Array.from(this.selected) : this.objects.filter(o => o.visible));
    const box = new THREE.Box3();
    if (this.mode === 'edit' && this.edit && !list) box.copy(this.edit.selectionBox());
    else objs.forEach(o => { if (o.type === 'mesh') box.expandByObject(o.node); else box.expandByPoint(o.node.getWorldPosition(new THREE.Vector3())); });
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.3, box.getBoundingSphere(new THREE.Sphere()).radius);
    const d = dir ? dir.clone().normalize() : this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.perspCam.fov / 2)) * 1.05;
    this.controls.target.copy(c); this.camera.position.copy(c).addScaledVector(d, dist);
    if (this.camera.isOrthographicCamera) { const asp = this.container.clientWidth / this.container.clientHeight; Object.assign(this.orthoCam, { top: r * 1.15, bottom: -r * 1.15, left: -r * 1.15 * asp, right: r * 1.15 * asp, zoom: 1 }); this.orthoCam.updateProjectionMatrix(); }
    this.camera.lookAt(c); this.controls.update(); this.requestRender();
  }

  // ------------------------------------------------ objetos
  uniqueName(base) {
    const names = new Set(this.objects.map(o => o.name));
    if (!names.has(base)) return base;
    const m = base.match(/^(.*)\.(\d{3})$/); const root = m ? m[1] : base;
    for (let i = 1; ; i++) { const n = root + '.' + String(i).padStart(3, '0'); if (!names.has(n)) return n; }
  }
  byId(id) { return this.objects.find(o => o.id === id); }
  byName(name) {
    if (name && typeof name === 'object' && name.node) return name;
    return this.objects.find(o => o.name === name) || this.objects.find(o => o.name.toLowerCase() === String(name).toLowerCase());
  }
  get(name) { const o = this.byName(name); if (!o) throw new Error(`Objeto no encontrado: "${name}". Objetos: ${this.objects.map(o => o.name).join(', ')}`); return o; }

  add(o, { select = true } = {}) {
    const obj = o instanceof EObject ? o : new EObject(this, o);
    this.objects.push(obj);
    this.root.add(obj.node);
    if (obj.parentId) this.setParent(obj, this.byId(obj.parentId), true);
    if (select && this.mode === 'object') { this.selectOnly(obj); }
    this.changed('objects');
    return obj;
  }

  remove(obj) {
    if (this.mode !== 'object' && obj === this.activeObj) this.setMode('object');
    // desvincular hijos
    this.objects.filter(o => o.parentId === obj.id).forEach(ch => this.setParent(ch, null));
    obj.node.parent?.remove(obj.node);
    obj.node.geometry?.dispose?.();
    this.objects = this.objects.filter(o => o !== obj);
    this.selected.delete(obj); if (this.activeObj === obj) this.activeObj = Array.from(this.selected)[0] || null;
    this.updateGizmo();
    this.changed('objects');
  }

  // reconstruye objetos cuyos modificadores booleanos dependen de los dados
  rebuildDependents(objs) {
    const names = new Set(Array.from(objs).map(o => o.name));
    for (const o of this.objects) if (o.type === 'mesh' && o.modifiers.some(m => m.type === 'boolean' && names.has(m.target))) o.rebuild();
  }

  setParent(child, parent, keepLocal = false) {
    if (parent === child) return;
    // evitar ciclos
    for (let p = parent; p; p = p.parentId ? this.byId(p.parentId) : null) if (p === child) return;
    const newParent = parent ? parent.node : this.root;
    if (keepLocal) newParent.add(child.node); else newParent.attach(child.node);
    child.parentId = parent ? parent.id : null;
    this.changed('objects');
  }

  clear() {
    if (this.mode !== 'object') this.setMode('object');
    for (const o of this.objects.slice()) { o.node.parent?.remove(o.node); }
    this.objects = []; this.selected.clear(); this.activeObj = null; this.updateGizmo();
    this.changed('objects');
  }

  // ------------------------------------------------ selección
  selectOnly(obj) { this.selected.clear(); if (obj) { this.selected.add(obj); } this.activeObj = obj; this.updateGizmo(); this.changed('selection'); }
  toggleSelect(obj) {
    if (this.selected.has(obj) && this.activeObj === obj) { this.selected.delete(obj); this.activeObj = Array.from(this.selected).pop() || null; }
    else { this.selected.add(obj); this.activeObj = obj; }
    this.updateGizmo(); this.changed('selection');
  }
  selectAll(v = true) { this.selected.clear(); if (v) this.objects.filter(o => o.visible).forEach(o => this.selected.add(o)); if (!v) this.activeObj = null; else if (!this.activeObj) this.activeObj = this.objects[0] || null; this.updateGizmo(); this.changed('selection'); }

  pickObject(ndc) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.camera);
    rc.params.Line.threshold = 0.05;
    const targets = [];
    this.objects.forEach(o => { if (!o.visible) return; if (o.type === 'mesh' || o.type === 'image') { ensureBVH(o.node.geometry); targets.push(o.node); } else if (o.type === 'light' && o._icon) targets.push(o._icon); else if (o.type === 'empty') targets.push(...o.node.children.filter(c => c.userData.helper)); });
    const hits = rc.intersectObjects(targets, false);
    for (const h of hits) { let n = h.object; while (n && !n.userData.eobj) n = n.parent; if (n) { return { obj: n.userData.eobj, point: h.point, face: h.face, hit: h }; } }
    return null;
  }

  raycastScene(ndc) {
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.camera);
    const targets = this.objects.filter(o => o.visible && o.type === 'mesh').map(o => { ensureBVH(o.node.geometry); return o.node; });
    const h = rc.intersectObjects(targets, false)[0];
    if (h) return h.point;
    const p = new THREE.Vector3(); return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }

  // ------------------------------------------------ gizmo
  setTool(tool) { this.tool = tool; this.updateGizmo(); this.emit('tool', tool); }
  updateGizmo() {
    const g = this.gizmo; const t = this.tool;
    const mode = t === 'move' ? 'translate' : t === 'rotate' ? 'rotate' : t === 'scale' ? 'scale' : null;
    if (!mode || this.mode === 'sculpt' || this.mode === 'paint') { g.detach(); this.requestRender(); return; }
    g.setMode(mode);
    if (this.mode === 'object') {
      if (this.activeObj && this.selected.has(this.activeObj)) g.attach(this.activeObj.node); else g.detach();
    } else if (this.mode === 'edit' && this.edit) {
      const c = this.edit.selectionCenterWorld();
      if (c) { this.gizmoTarget.position.copy(c); this.gizmoTarget.quaternion.identity(); this.gizmoTarget.scale.set(1, 1, 1); this.gizmoTarget.updateMatrixWorld(); g.attach(this.gizmoTarget); } else g.detach();
    }
    this.requestRender();
  }

  // ------------------------------------------------ modos
  setMode(mode) {
    if (mode === this.mode) return;
    if (mode !== 'object' && (!this.activeObj || this.activeObj.type !== 'mesh')) { this.emit('message', 'Selecciona una malla primero'); return; }
    const prev = this.mode;
    if (prev === 'edit') this.edit.exit();
    if (prev === 'sculpt' || prev === 'paint') this.sculpt.exit();
    this.mode = mode;
    if (mode === 'edit') this.edit.enter(this.activeObj);
    if (mode === 'sculpt' || mode === 'paint') this.sculpt.enter(this.activeObj, mode);
    this.objects.forEach(o => { if (o.type === 'mesh') { if (o === this.activeObj) o.rebuild(); else o.updateMaterial(); } });
    this.updateGizmo();
    this.emit('mode', mode); this.changed('mode');
  }

  // ------------------------------------------------ deshacer
  serializeObj(o) {
    const key = o.id + ':' + o.rev;
    let d = this.serialCache.get(key);
    if (!d) { d = o.serialize(); this.serialCache.set(key, d); }
    return d;
  }
  snapshot() {
    return {
      objects: this.objects.map(o => ({ id: o.id, rev: o.rev, data: this.serializeObj(o), t: o.transformData() })),
      selected: Array.from(this.selected).map(o => o.id), active: this.activeObj?.id ?? null,
      edit: this.mode === 'edit' && this.edit ? this.edit.saveSelection() : null,
      world: { ...this.world },
    };
  }
  pushUndo(label = '') {
    this.undoStack.push({ label, state: this.snapshot() });
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack.length = 0;
    // limpiar caché que no se use
    if (this.serialCache.size > 400) {
      const used = new Set(); [...this.undoStack, ...this.redoStack].forEach(e => e.state.objects.forEach(o => used.add(o.id + ':' + o.rev)));
      for (const k of this.serialCache.keys()) if (!used.has(k)) this.serialCache.delete(k);
    }
  }
  undo() {
    const e = this.undoStack.pop(); if (!e) return false;
    this.redoStack.push({ label: e.label, state: this.snapshot() });
    this.restore(e.state); this.emit('message', 'Deshacer: ' + e.label); return true;
  }
  redo() {
    const e = this.redoStack.pop(); if (!e) return false;
    this.undoStack.push({ label: e.label, state: this.snapshot() });
    this.restore(e.state); this.emit('message', 'Rehacer: ' + e.label); return true;
  }
  restore(state) {
    const mode = this.mode;
    if (mode === 'sculpt' || mode === 'paint') this.sculpt.exit();
    if (mode === 'edit') this.edit.exit(true);
    this.mode = 'object';
    const existing = new Map(this.objects.map(o => [o.id, o]));
    const next = [];
    for (const s of state.objects) {
      let o = existing.get(s.id);
      if (!o || o.rev !== s.rev) {
        if (o) { o.node.parent?.remove(o.node); }
        const d = s.data;
        const opts = { ...d };
        if (d.type === 'mesh') { opts.mesh = PolyMesh.deserialize(d.mesh); opts.modifiers = JSON.parse(JSON.stringify(d.modifiers)); }
        this.objects = this.objects.filter(x => x !== o);
        o = new EObject(this, { ...opts, name: '__tmp__' + s.id });
        o.rev = s.rev; o.name = s.t.name; o.node.name = o.name;
      }
      existing.delete(s.id);
      o.node.position.fromArray(s.t.p); o.node.rotation.set(...s.t.r); o.node.scale.fromArray(s.t.s);
      o.visible = s.t.v; o.node.visible = o.visible; o.name = s.t.name; o.parentId = s.t.parentId;
      next.push(o);
    }
    for (const o of existing.values()) o.node.parent?.remove(o.node);
    this.objects = next;
    for (const o of next) { const p = o.parentId ? this.byId(o.parentId) : null; (p ? p.node : this.root).add(o.node); }
    this.selected = new Set(state.selected.map(id => this.byId(id)).filter(Boolean));
    this.activeObj = this.byId(state.active) || null;
    if (state.world) { this.world = { ...state.world }; this.applyWorld(); }
    if ((mode === 'edit' || mode === 'sculpt' || mode === 'paint') && this.activeObj?.type === 'mesh') {
      this.setMode(mode);
      if (mode === 'edit' && state.edit) this.edit.loadSelection(state.edit);
    } else { this.objects.forEach(o => o.type === 'mesh' && o.updateMaterial()); this.emit('mode', this.mode); }
    this.updateGizmo();
    this.changed('objects');
  }

  // ------------------------------------------------ proyecto
  toProject() {
    return {
      format: 'forja3d', version: 1,
      world: this.world, cursor: this.cursor.toArray(),
      camera: { position: this.camera.position.toArray(), target: this.controls.target.toArray() },
      objects: this.objects.map(o => ({ ...o.serialize(true), t: o.transformData() })),
    };
  }
  loadProject(p, { merge = false } = {}) {
    if (!merge) this.clear();
    const idMap = new Map();
    for (const d of p.objects) {
      const opts = { ...d, id: merge ? undefined : d.id, position: d.t.p, rotation: d.t.r, scale: d.t.s, visible: d.t.v, parentId: null, name: d.name };
      if (d.type === 'mesh') opts.mesh = PolyMesh.fromJSON(d.mesh);
      const o = this.add(opts, { select: false }); idMap.set(d.id, o);
    }
    for (const d of p.objects) if (d.t.parentId && idMap.get(d.t.parentId)) this.setParent(idMap.get(d.id), idMap.get(d.t.parentId), true);
    if (p.world && !merge) { this.world = { ...this.world, ...p.world }; this.applyWorld(); }
    if (p.camera && !merge) { this.camera.position.fromArray(p.camera.position); this.controls.target.fromArray(p.camera.target); this.controls.update(); }
    this.undoStack.length = 0; this.redoStack.length = 0;
    this.changed('objects');
  }

  // ------------------------------------------------ captura
  screenshot({ width = 1024, height = 768, view = null, hideOverlays = true, transparent = false, frame = true, distance = 1 } = {}) {
    const cam = new THREE.PerspectiveCamera(this.perspCam.fov, width / height, 0.01, 2000);
    const objs = this.objects.filter(o => o.visible && o.type === 'mesh');
    if (view && view !== 'current') {
      const box = new THREE.Box3(); objs.forEach(o => box.expandByObject(o.node));
      if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
      const c = box.getCenter(new THREE.Vector3()), r = box.getBoundingSphere(new THREE.Sphere()).radius;
      const dirs = { front: [0, 0.15, 1], back: [0, 0.15, -1], right: [1, 0.15, 0], left: [-1, 0.15, 0], top: [0, 1, 0.01], bottom: [0, -1, 0.01], persp: [1, 0.75, 1.25], persp2: [-1.2, 0.6, -1], three_quarter: [1, 0.4, 1] };
      const dv = Array.isArray(view) ? view : (dirs[view] || dirs.persp);
      const fovR = THREE.MathUtils.degToRad(cam.fov / 2);
      const dist = r / Math.sin(Math.min(fovR, Math.atan(Math.tan(fovR) * cam.aspect))) * 1.05 * distance;
      cam.position.copy(c).add(new THREE.Vector3(...dv).normalize().multiplyScalar(dist)); cam.lookAt(c);
    } else { cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion); if (this.camera.isPerspectiveCamera) cam.fov = this.camera.fov; cam.updateProjectionMatrix(); }
    const vis = { overlay: this.overlay.visible, grid: this.grid.visible, bg: this.scene.background };
    if (hideOverlays) { this.overlay.visible = false; this.grid.visible = false; this.objects.forEach(o => { if (o._icon) o._icon.visible = false; if (o.type === 'empty' || o.type === 'image') o.node.visible = false; }); }
    if (transparent) this.scene.background = null;
    const size = this.renderer.getSize(new THREE.Vector2()); const pr = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1); this.renderer.setSize(width, height, false);
    this.renderer.render(this.scene, cam);
    const url = this.renderer.domElement.toDataURL(transparent ? 'image/png' : 'image/jpeg', 0.9);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(size.x, size.y, false);
    this.overlay.visible = vis.overlay; this.grid.visible = vis.grid; this.scene.background = vis.bg;
    this.objects.forEach(o => { if (o._icon) o._icon.visible = this.showHelpers; if (o.type === 'empty' || o.type === 'image') o.node.visible = o.visible; });
    this.resize(); this.requestRender();
    return url;
  }

  stats() {
    let v = 0, f = 0, t = 0;
    this.objects.forEach(o => { if (o.type === 'mesh' && o.visible) { const m = o.evaluated; v += m.nv; f += m.f.length; t += (o.node.geometry.index ? o.node.geometry.index.count : o.node.geometry.attributes.position.count) / 3; } });
    return { objects: this.objects.length, verts: v, faces: f, tris: t | 0 };
  }
}
