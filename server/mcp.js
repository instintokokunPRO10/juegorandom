#!/usr/bin/env node
// Servidor MCP de Forja3D (stdio). Claude lo usa para crear modelos 3D en el editor abierto en el navegador.
//   claude mcp add forja3d -- node /ruta/forja3d/server/mcp.js
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getHub, DEFAULT_PORT, ROOT } from './hub.js';

const log = (...a) => console.error('[forja3d-mcp]', ...a);
const EXPORT_DIR = path.resolve(process.env.FORJA_EXPORT_DIR || path.join(ROOT, 'exports'));
const URL_EDITOR = `http://localhost:${DEFAULT_PORT}`;

let hub = null;
let opened = false;

async function ensureHub() { if (!hub) hub = await getHub(DEFAULT_PORT); return hub; }

function openBrowser(url) {
  if (opened || process.env.FORJA_NO_BROWSER) return; opened = true;
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { log('no se pudo abrir el navegador', e.message); }
}

async function call(cmd, args = {}, timeout = 120000) {
  const h = await ensureHub();
  const isRemote = !h.wss;
  if (!isRemote && !h.connected || isRemote && !(await h.status())) {
    openBrowser(URL_EDITOR);
    const ok = await h.waitForEditor(25000);
    if (!ok) throw new Error(`El editor Forja3D no está abierto. Abre ${URL_EDITOR} en el navegador (si ves "Falta compilar", ejecuta "npm run build" en ${ROOT}) y vuelve a intentarlo.`);
  }
  try { return await h.send(cmd, args, timeout); }
  catch (e) { if (e.message === 'NO_EDITOR') throw new Error(`El editor no está conectado. Abre ${URL_EDITOR}.`); throw e; }
}

const text = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: 'Error: ' + e.message + (e.logs && e.logs.length ? '\nLogs:\n' + e.logs.join('\n') : '') }] });
const J = (v) => JSON.stringify(v);

async function script(code, { shot = null } = {}) {
  const r = await call('run_script', { code });
  const out = [{ type: 'text', text: JSON.stringify({ result: r.result, logs: r.logs, ms: r.ms }, null, 1) }];
  if (shot) out.push(...(await shotContent(shot)));
  return { content: out };
}

async function shotContent(views, width = 640, height = 480) {
  const r = await call('screenshot', { views, width, height });
  return [{ type: 'image', data: r.image.split(',')[1], mimeType: r.image.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' }];
}

const vec3 = z.array(z.number()).length(3);
const viewEnum = z.enum(['persp', 'persp2', 'front', 'back', 'left', 'right', 'top', 'bottom', 'three_quarter', 'current']);
const captureParam = z.array(viewEnum).optional().describe('If set, returns a screenshot (one image, grid of these views) after the change so you can check the result.');
const materialParam = z.union([z.string(), z.record(z.string(), z.any())]).optional().describe("Material preset name (oro, plata, metal, cromo, cobre, acero, vidrio, agua, diamante, goma, piel, madera, piedra, ceramica, pintura_coche, tela, neon, lava, hielo, arcilla, plastico) or object {preset, color, metalness, roughness, emissive, emissiveIntensity, opacity, transmission, ior, clearcoat, sheen}");

const server = new McpServer({ name: 'forja3d', version: '1.0.0' }, {
  instructions: `Forja3D is a Blender-like web 3D modeler running in the user's browser (${URL_EDITOR}). Use these tools to build 3D models the user describes in text or shows in an image.
Recommended workflow:
1) Call get_api_docs once per session to learn the scripting API (Y up, meters, degrees, ground at y=0).
2) Plan the model: break it into named parts with real-world proportions. For an image, analyze silhouette, proportions, colors and materials first.
3) Build with run_script (one script can create the whole model: primitives, extrusions, modifiers, booleans, vertex colors, sculpting). Prefer mirror+subdivision modifiers for organic shapes, bevels and booleans for hard-surface, lathe for round objects, tube for curves.
4) ALWAYS verify with screenshot (e.g. views ["persp","front","right","top"]) and iterate: fix proportions, gaps, intersections, materials.
5) Give the scene nice materials and lighting. Optionally export_model when the user wants a file.
Each run_script is one undo step; use undo if a step went wrong. Names must be unique; api.get(name) retrieves objects.`,
});

server.registerTool('get_api_docs', { description: 'Get the full Forja3D scripting API reference (primitives, modifiers, modeling ops, materials, selectors). Read it before writing scripts.', inputSchema: {} },
  async () => { try { return text(await call('docs')); } catch (e) { return fail(e); } });

server.registerTool('get_scene', { description: 'Get the current scene: objects with type, transform, world bounding box, vertex/face counts, modifiers and materials.', inputSchema: {} },
  async () => { try { return text(await call('get_scene')); } catch (e) { return fail(e); } });

server.registerTool('run_script', {
  description: 'Run JavaScript in the editor with the Forja3D API (globals: api, THREE, V, console). This is the most powerful tool: build whole models in one call. Use `return` to send back a value; console.log output is returned too. Async/await allowed. Example: api.clear(); const b = api.add("cube",{name:"Base", width:2, height:0.2, depth:1, position:[0,0.1,0], material:"madera"}); b.bevel(0.02); return api.info().stats;',
  inputSchema: { code: z.string().describe('JavaScript body to execute'), capture: captureParam },
}, async ({ code, capture }) => { try { return await script(code, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('screenshot', {
  description: 'Render the scene and return an image so you can see the model. Several views are combined into one labelled grid image. Overlays (grid, gizmos, reference images) are hidden.',
  inputSchema: { views: z.array(viewEnum).optional().describe('Default ["persp"]. Use ["persp","front","right","top"] to inspect proportions.'), width: z.number().int().min(128).max(1600).optional(), height: z.number().int().min(128).max(1200).optional() },
}, async ({ views, width, height }) => { try { return { content: await shotContent(views || ['persp'], width || 640, height || 480) }; } catch (e) { return fail(e); } });

server.registerTool('add_object', {
  description: 'Add a primitive object. Types: cube, plane, grid, circle, uvsphere, icosphere, quadsphere (good for sculpting), cylinder, cone, torus, capsule, pyramid, tube (points), lathe (profile), torusknot, gear, stairs, rock, light, empty. Extra primitive params (size, radius, depth, vertices, segments, subdivisions, width, height, points, profile...) go in `params`.',
  inputSchema: {
    type: z.string(), name: z.string().optional(), position: vec3.optional(), rotation: vec3.optional().describe('degrees'), scale: z.union([z.number(), vec3]).optional(),
    color: z.string().optional(), material: materialParam, shading: z.enum(['flat', 'smooth', 'auto']).optional(), parent: z.string().optional(),
    modifiers: z.array(z.record(z.string(), z.any())).optional().describe('e.g. [{"type":"mirror","x":true},{"type":"subdivision","levels":2}]'),
    params: z.record(z.string(), z.any()).optional(), capture: captureParam,
  },
}, async ({ type, params, capture, ...opts }) => { try { const o = Object.fromEntries(Object.entries({ ...opts, ...(params || {}) }).filter(([, v]) => v !== undefined)); return await script(`return api.add(${J(type)}, ${J(o)}).info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('create_mesh', {
  description: 'Create a custom mesh from vertices and polygon faces (triangles, quads or n-gons; counter-clockwise seen from outside — normals are auto-fixed). Optionally per-vertex colors [[r,g,b] 0-1].',
  inputSchema: { name: z.string().optional(), vertices: z.array(vec3), faces: z.array(z.array(z.number().int()).min(3)), colors: z.array(vec3).optional(), position: vec3.optional(), rotation: vec3.optional(), color: z.string().optional(), material: materialParam, shading: z.enum(['flat', 'smooth', 'auto']).optional(), modifiers: z.array(z.record(z.string(), z.any())).optional(), capture: captureParam },
}, async ({ vertices, faces, capture, ...opts }) => { try { const o = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)); return await script(`return api.mesh(${J(vertices)}, ${J(faces)}, ${J(o)}).info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('edit_object', {
  description: 'Change an object: transform (absolute), material, shading, visibility, name, parent.',
  inputSchema: { name: z.string(), position: vec3.optional(), rotation: vec3.optional().describe('degrees, absolute'), scale: z.union([z.number(), vec3]).optional(), color: z.string().optional(), material: materialParam, shading: z.enum(['flat', 'smooth', 'auto']).optional(), visible: z.boolean().optional(), rename: z.string().optional(), parent: z.string().nullable().optional(), capture: captureParam },
}, async ({ name, position, rotation, scale, color, material, shading, visible, rename, parent, capture }) => {
  try {
    let c = `const o = api.get(${J(name)});`;
    if (position) c += `o.at(${J(position)});`; if (rotation) c += `o.rot(${J(rotation)});`;
    if (scale !== undefined) c += typeof scale === 'number' ? `o.scale(${scale});` : `o.scale(${J(scale)});`;
    if (material) c += `o.material(${J(material)});`; if (color) c += `o.color(${J(color)});`; if (shading) c += `o.shade(${J(shading)});`;
    if (visible !== undefined) c += `o.show(${visible});`; if (parent !== undefined) c += `o.parent(${J(parent)});`; if (rename) c += `o.rename(${J(rename)});`;
    return await script(c + 'return o.info();', { shot: capture });
  } catch (e) { return fail(e); }
});

const OPS = ['extrude', 'extrudeSteps', 'inset', 'bevelFaces', 'bevel', 'subdivide', 'subdivideFaces', 'deleteFaces', 'smooth', 'displace', 'twist', 'taper', 'bend', 'mirror', 'solidify', 'toSphere', 'randomize', 'flip', 'recalcNormals', 'triangulate', 'mergeByDistance', 'loopCut', 'applyTransform', 'originToGeometry', 'applyModifiers', 'paint'];
server.registerTool('mesh_operation', {
  description: `Apply a modeling operation to an object's mesh (local coords). op ∈ ${OPS.join(', ')}. args is the positional argument list of the API method, e.g. extrude: ["top", 0.5, {"individual":false}]; inset: [{"normal":[0,0,1]}, 0.1, {"depth":-0.05}]; extrudeSteps: ["front", [{"distance":0.3,"scale":0.8,"rotate":[10,0,0]}]]; bevel: [0.03, 30]; subdivide: [2]; displace: [0.1, 2]; paint: ["top", "#ff0000"]. Face selectors: "all"|"top"|"bottom"|"left"|"right"|"front"|"back"|{normal,threshold,extreme,box,sphere}|[indices].`,
  inputSchema: { name: z.string(), op: z.enum(OPS), args: z.array(z.any()).optional(), capture: captureParam },
}, async ({ name, op, args, capture }) => { try { return await script(`const o = api.get(${J(name)}); o.${op}(...${J(args || [])}); return o.info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('add_modifier', {
  description: 'Add a non-destructive modifier: mirror{x,y,z,merge,bisect}, subdivision{levels}, array{count,offsetX,offsetY,offsetZ,merge}, radial{count,axis}, solidify{thickness,offset}, bevel{width,angle}, smooth{factor,iterations}, displace{strength,scale,octaves,seed}, twist{angle,axis}, taper{factor,axis}, bend{angle,axis}, boolean{target,operation,hideTarget}, triangulate, decimate{distance}.',
  inputSchema: { name: z.string(), type: z.string(), params: z.record(z.string(), z.any()).optional(), capture: captureParam },
}, async ({ name, type, params, capture }) => { try { return await script(`const o = api.get(${J(name)}); o.modifier(${J(type)}, ${J(params || {})}); return o.info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('boolean', {
  description: 'Destructive boolean between two objects: difference (cut cutter out of base), union, intersect. The cutter is deleted unless keep=true.',
  inputSchema: { base: z.string(), cutter: z.string(), operation: z.enum(['difference', 'union', 'intersect']).default('difference'), keep: z.boolean().optional(), capture: captureParam },
}, async ({ base, cutter, operation, keep, capture }) => { try { return await script(`return api.boolean(${J(base)}, ${J(cutter)}, ${J(operation)}, {keep: ${!!keep}}).info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('sculpt', {
  description: 'Sculpt an object with brush dabs at WORLD-space points (like dragging a brush): draw, clay, inflate, smooth, flatten, pinch, crease, grab (needs delta). Make sure the mesh is dense enough (subdivide / quadsphere).',
  inputSchema: { name: z.string(), brush: z.enum(['draw', 'clay', 'inflate', 'smooth', 'flatten', 'pinch', 'crease', 'grab']), points: z.array(vec3).min(1), radius: z.number().positive().optional(), strength: z.number().optional(), invert: z.boolean().optional(), delta: vec3.optional(), symmetry: z.array(z.enum(['x', 'y', 'z'])).optional(), capture: captureParam },
}, async ({ name, brush, points, capture, ...o }) => { try { return await script(`return api.get(${J(name)}).sculpt(${J(brush)}, ${J(points)}, ${J(o)}).info();`, { shot: capture }); } catch (e) { return fail(e); } });

server.registerTool('delete_objects', { description: 'Delete objects by name.', inputSchema: { names: z.array(z.string()) } },
  async ({ names }) => { try { return await script(`for (const n of ${J(names)}) api.delete(n); return api.objects();`); } catch (e) { return fail(e); } });

server.registerTool('duplicate_object', { description: 'Duplicate an object, optionally moving it.', inputSchema: { name: z.string(), newName: z.string().optional(), position: vec3.optional(), rotation: vec3.optional(), scale: z.union([z.number(), vec3]).optional() } },
  async ({ name, newName, position, rotation, scale }) => { try { let c = `const d = api.get(${J(name)}).duplicate(${J(newName || null)});`; if (position) c += `d.at(${J(position)});`; if (rotation) c += `d.rot(${J(rotation)});`; if (scale !== undefined) c += `d.scale(${J(scale)});`; return await script(c + 'return d.info();'); } catch (e) { return fail(e); } });

server.registerTool('add_light', { description: 'Add a light: sun, point, spot or hemi.', inputSchema: { kind: z.enum(['sun', 'point', 'spot', 'hemi']), name: z.string().optional(), position: vec3.optional(), color: z.string().optional(), intensity: z.number().optional(), target: vec3.optional(), castShadow: z.boolean().optional() } },
  async ({ kind, ...o }) => { try { return await script(`return api.light(${J(kind)}, ${J(o)}).info();`); } catch (e) { return fail(e); } });

server.registerTool('set_world', { description: 'Environment settings: background color, environment light intensity, studio lights, ground shadow, fog.', inputSchema: { background: z.string().optional(), envIntensity: z.number().optional(), studio: z.boolean().optional(), studioIntensity: z.number().optional(), groundShadow: z.boolean().optional(), fog: z.boolean().optional() } },
  async (o) => { try { return await script(`return api.world(${J(o)});`); } catch (e) { return fail(e); } });

server.registerTool('clear_scene', { description: 'Delete every object in the scene (undoable).', inputSchema: {} },
  async () => { try { return await script('api.clear(); return "ok";'); } catch (e) { return fail(e); } });

server.registerTool('undo', { description: 'Undo the last step (each script/tool call is one step).', inputSchema: { steps: z.number().int().min(1).max(50).optional() } },
  async ({ steps }) => { try { for (let i = 0; i < (steps || 1); i++) await call('undo'); return text(await call('get_scene')); } catch (e) { return fail(e); } });

server.registerTool('export_model', {
  description: `Export the scene to a file on disk (default folder ${EXPORT_DIR}). Formats: glb, gltf, obj, stl, ply, json (Forja3D project).`,
  inputSchema: { format: z.enum(['glb', 'gltf', 'obj', 'stl', 'ply', 'json']).default('glb'), filename: z.string().optional(), selectedOnly: z.boolean().optional() },
}, async ({ format, filename, selectedOnly }) => {
  try {
    const r = await call('export', { format, selectedOnly });
    const name = (filename || `modelo_${new Date().toISOString().replace(/[:.]/g, '-')}`).replace(/\.[a-z0-9]+$/i, '') + '.' + format;
    const full = path.isAbsolute(name) ? name : path.join(EXPORT_DIR, name);
    fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, Buffer.from(r.base64, 'base64'));
    return text({ saved: full, bytes: r.size });
  } catch (e) { return fail(e); }
});

server.registerTool('import_model', { description: 'Import a 3D file from disk into the scene (glb, gltf, obj, fbx, stl, ply).', inputSchema: { path: z.string() } },
  async ({ path: p }) => { try { const buf = fs.readFileSync(p); return text(await call('import', { base64: buf.toString('base64'), format: path.extname(p).slice(1).toLowerCase(), name: path.basename(p) }, 180000)); } catch (e) { return fail(e); } });

server.registerTool('add_reference_image', {
  description: 'Place an image (local file path or http/data URL) as a semi-transparent reference plane in the viewport (front/right/top), like Blender reference images, to model on top of it.',
  inputSchema: { source: z.string(), view: z.enum(['front', 'back', 'right', 'left', 'top']).optional(), width: z.number().optional(), opacity: z.number().min(0).max(1).optional(), name: z.string().optional() },
}, async ({ source, ...o }) => {
  try {
    let dataURL = source;
    if (!/^(data:|https?:)/.test(source)) { const ext = path.extname(source).slice(1).toLowerCase(); dataURL = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,` + fs.readFileSync(source).toString('base64'); }
    return text(await call('reference_image', { dataURL, ...o }));
  } catch (e) { return fail(e); }
});

server.registerTool('save_project', { description: 'Save the whole scene as a Forja3D project JSON file.', inputSchema: { path: z.string().optional() } },
  async ({ path: p }) => { try { const proj = await call('save_project'); const full = p ? path.resolve(p) : path.join(EXPORT_DIR, 'escena.forja.json'); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, JSON.stringify(proj)); return text({ saved: full }); } catch (e) { return fail(e); } });

server.registerTool('load_project', { description: 'Load a Forja3D project JSON (replaces the scene unless merge=true).', inputSchema: { path: z.string(), merge: z.boolean().optional() } },
  async ({ path: p, merge }) => { try { return text(await call('load_project', { project: JSON.parse(fs.readFileSync(p, 'utf8')), merge: !!merge })); } catch (e) { return fail(e); } });

server.registerPrompt('modelar', { title: 'Modelar en Forja3D', description: 'Crea un modelo 3D a partir de una descripción', argsSchema: { descripcion: z.string() } },
  ({ descripcion }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Crea en Forja3D un modelo 3D detallado y bien proporcionado de: ${descripcion}. Lee get_api_docs, constrúyelo con run_script por partes con nombres claros, aplica materiales PBR, revísalo con screenshot desde varias vistas y corrige hasta que quede bien.` } }] }));

await ensureHub().catch(e => log('hub:', e.message));
await server.connect(new StdioServerTransport());
log('servidor MCP listo. Editor:', URL_EDITOR);
