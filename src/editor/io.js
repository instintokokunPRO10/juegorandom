// Importar / exportar
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PolyMesh } from '../core/PolyMesh.js';

function exportMaterial(o) {
  const M = o.mat;
  const m = new THREE.MeshPhysicalMaterial({
    color: M.color, metalness: M.metalness, roughness: M.roughness, emissive: M.emissive, emissiveIntensity: M.emissiveIntensity,
    transparent: M.opacity < 1, opacity: M.opacity, transmission: M.transmission, ior: M.ior, thickness: M.thickness,
    clearcoat: M.clearcoat, clearcoatRoughness: M.clearcoatRoughness, sheen: M.sheen, sheenColor: M.sheenColor,
    vertexColors: !!o.evaluated.colors && M.vertexColors, side: M.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  if (o.node.material.map) m.map = o.node.material.map;
  m.name = o.name + '_mat';
  return m;
}

// escena limpia con las mallas evaluadas
export function buildExportScene(editor, { selectedOnly = false, includeLights = true } = {}) {
  const scene = new THREE.Scene();
  const map = new Map();
  const list = editor.objects.filter(o => o.visible && (!selectedOnly || editor.selected.has(o)));
  for (const o of list) {
    let n;
    if (o.type === 'mesh') {
      const g = o.evaluated.toGeometry(o.shading === 'smooth' ? 'smooth' : o.shading, o.autoAngle);
      if (!(o.evaluated.colors && o.mat.vertexColors)) g.deleteAttribute('color');
      n = new THREE.Mesh(g, exportMaterial(o));
      n.castShadow = true; n.receiveShadow = true;
    } else if (o.type === 'light' && includeLights) { n = o._light.clone(); }
    else if (o.type === 'empty') n = new THREE.Group();
    else continue;
    n.name = o.name;
    n.position.copy(o.node.position); n.quaternion.copy(o.node.quaternion); n.scale.copy(o.node.scale);
    map.set(o.id, n);
  }
  for (const o of list) { const n = map.get(o.id); if (!n) continue; const p = o.parentId && map.get(o.parentId); (p || scene).add(n); }
  return scene;
}

export async function exportModel(editor, format = 'glb', opts = {}) {
  const scene = buildExportScene(editor, opts);
  scene.updateMatrixWorld(true);
  if (format === 'glb' || format === 'gltf') {
    const ex = new GLTFExporter();
    const res = await ex.parseAsync(scene, { binary: format === 'glb', onlyVisible: true });
    return format === 'glb' ? new Blob([res], { type: 'model/gltf-binary' }) : new Blob([JSON.stringify(res, null, 1)], { type: 'model/gltf+json' });
  }
  if (format === 'obj') return new Blob([new OBJExporter().parse(scene)], { type: 'text/plain' });
  if (format === 'stl') return new Blob([new STLExporter().parse(scene, { binary: true })], { type: 'model/stl' });
  if (format === 'ply') return new Blob([await plyExportAsync(scene)], { type: 'text/plain' });
  if (format === 'json') return new Blob([JSON.stringify(editor.toProject())], { type: 'application/json' });
  throw new Error('Formato no soportado: ' + format);
}

export function plyExportAsync(scene) { return new Promise(res => new PLYExporter().parse(scene, r => res(r), { binary: false })); }

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; const CH = 0x8000;
  for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
  return btoa(s);
}

// ---------------------------------------------------------------- importar
export async function importFile(editor, file) {
  const name = file.name, ext = name.split('.').pop().toLowerCase();
  if (ext === 'json') { const p = JSON.parse(await file.text()); editor.pushUndo('Abrir'); editor.loadProject(p, { merge: false }); return; }
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) { const url = await fileToDataURL(file); return addReferenceImage(editor, url, name); }
  const buf = await file.arrayBuffer();
  return importBuffer(editor, buf, ext, name);
}

export async function importBuffer(editor, buf, ext, name = 'importado') {
  let root;
  if (ext === 'glb' || ext === 'gltf') { const g = await new GLTFLoader().parseAsync(ext === 'gltf' ? new TextDecoder().decode(buf) : buf, ''); root = g.scene; }
  else if (ext === 'obj') root = new OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'fbx') root = new FBXLoader().parse(buf, '');
  else if (ext === 'stl') root = new THREE.Mesh(new STLLoader().parse(buf));
  else if (ext === 'ply') root = new THREE.Mesh(new PLYLoader().parse(buf));
  else throw new Error('Formato no soportado: ' + ext);
  editor.pushUndo('Importar');
  root.updateMatrixWorld(true);
  const added = [];
  root.traverse(n => {
    if (!n.isMesh || !n.geometry?.attributes?.position) return;
    const mesh = PolyMesh.fromGeometry(n.geometry, 1e-5);
    const mat = Array.isArray(n.material) ? n.material[0] : n.material;
    const m = {};
    if (mat) {
      if (mat.color) m.color = '#' + mat.color.getHexString();
      if (mat.metalness !== undefined) m.metalness = mat.metalness; if (mat.roughness !== undefined) m.roughness = mat.roughness;
      if (mat.emissive) m.emissive = '#' + mat.emissive.getHexString();
      if (mat.opacity !== undefined) m.opacity = mat.opacity;
    }
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); n.matrixWorld.decompose(pos, q, s);
    const e = new THREE.Euler().setFromQuaternion(q);
    const o = editor.add({ type: 'mesh', name: n.name || name.replace(/\.[^.]+$/, ''), mesh, mat: m, shading: 'auto', position: pos.toArray(), rotation: [e.x, e.y, e.z], scale: s.toArray() }, { select: false });
    if (mat && mat.map && mat.map.image) { try { const c = document.createElement('canvas'); c.width = mat.map.image.width; c.height = mat.map.image.height; c.getContext('2d').drawImage(mat.map.image, 0, 0); o.mat.map = c.toDataURL(); o.updateMaterial(); } catch (e) { } }
    added.push(o);
  });
  editor.selected = new Set(added); editor.activeObj = added[0] || null; editor.updateGizmo(); editor.changed('objects');
  return added;
}

export function fileToDataURL(file) { return new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); }); }

export function addReferenceImage(editor, src, name = 'Referencia', opts = {}) {
  editor.pushUndo('Imagen de referencia');
  const view = opts.view || 'front';
  const rot = { front: [0, 0, 0], back: [0, Math.PI, 0], right: [0, Math.PI / 2, 0], left: [0, -Math.PI / 2, 0], top: [-Math.PI / 2, 0, 0] }[view] || [0, 0, 0];
  const width = opts.width || 4;
  const pos = opts.position || ({ front: [0, width / 2, -2], back: [0, width / 2, 2], right: [-2, width / 2, 0], left: [2, width / 2, 0], top: [0, -0.01, 0] }[view]);
  return editor.add({ type: 'image', name: name.replace(/\.[^.]+$/, ''), image: { src, opacity: opts.opacity ?? 0.6, width }, position: pos, rotation: rot });
}
