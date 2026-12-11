import { createPrimitive, PRIMITIVES } from '../src/core/primitives.js';
import * as ops from '../src/core/ops.js';
for (const k of Object.keys(PRIMITIVES)) { const m = createPrimitive(k); const g = m.toGeometry('auto'); console.log(k, m.nv, m.f.length, g.attributes.position.count); }
const c = createPrimitive('cube');
ops.extrudeFacesBy(c, [0], 1); console.log('extrude', c.nv, c.f.length);
ops.insetFaces(c, [0], 0.2); console.log('inset', c.nv, c.f.length);
ops.subdivideFaces(c, [1,2]); console.log('subdiv', c.nv, c.f.length);
ops.catmullClark(c, 1); console.log('cc', c.nv, c.f.length);
const d = createPrimitive('cube'); const e=d.f[0]; ops.loopCut(d, e[0], e[1], 2); console.log('loopcut', d.nv, d.f.length);
const b = createPrimitive('cube'); console.log('bevel', ops.bevelEdges(b, null, 0.2), b.nv, b.f.length);
const s = createPrimitive('uvsphere'); ops.mirror(s, 0); ops.solidify(s, 0.1); console.log('mirror/solid', s.nv, s.f.length);
import * as THREE from "three";
const r = ops.booleanOp({mesh:createPrimitive('cube'), matrix:new THREE.Matrix4()}, {mesh:createPrimitive('uvsphere',{radius:1.3}), matrix:new THREE.Matrix4()}, 'difference'); console.log('bool', r.nv, r.f.length);
const t = createPrimitive('plane',{subdivisions:3}); const fe=t.f[4]; console.log('ring', ops.edgeRing(t, fe[0], fe[1]).edges.length, 'loop', ops.edgeLoop(t, fe[0], fe[1]).length);
ops.dissolveFaces(t,[0,1]); console.log('dissolve', t.f.length);
