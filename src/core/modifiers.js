// Pila de modificadores no destructivos
import * as THREE from 'three';
import * as ops from './ops.js';

export const MODIFIERS = {
  mirror: { label: 'Espejo', params: { x: true, y: false, z: false, merge: 0.001, bisect: true } },
  subdivision: { label: 'Subdivisión (Catmull-Clark)', params: { levels: 2 } },
  array: { label: 'Matriz', params: { count: 3, offsetX: 2.2, offsetY: 0, offsetZ: 0, merge: false } },
  radial: { label: 'Matriz radial', params: { count: 8, axis: 'y', merge: false } },
  solidify: { label: 'Solidificar', params: { thickness: 0.1, offset: -1 } },
  bevel: { label: 'Biselar', params: { width: 0.05, angle: 30 } },
  smooth: { label: 'Suavizar', params: { factor: 0.5, iterations: 5 } },
  displace: { label: 'Desplazar (ruido)', params: { strength: 0.2, scale: 2, octaves: 4, seed: 0 } },
  twist: { label: 'Torcer', params: { angle: 90, axis: 'y' } },
  taper: { label: 'Afinar', params: { factor: 0.4, axis: 'y' } },
  bend: { label: 'Doblar', params: { angle: 90, axis: 'x' } },
  boolean: { label: 'Booleana', params: { target: '', operation: 'difference', hideTarget: true } },
  triangulate: { label: 'Triangular', params: {} },
  decimate: { label: 'Diezmar (fusionar)', params: { distance: 0.05 } },
};

const AX = { x: 0, y: 1, z: 2 };

export function makeModifier(type, params = {}) {
  const def = MODIFIERS[type];
  if (!def) throw new Error('Modificador desconocido: ' + type + '. Disponibles: ' + Object.keys(MODIFIERS).join(', '));
  return { type, enabled: true, ...JSON.parse(JSON.stringify(def.params)), ...params };
}

export function applyModifier(obj, m, md) {
  switch (md.type) {
    case 'mirror':
      if (md.x) ops.mirror(m, 0, md.merge, md.bisect);
      if (md.y) ops.mirror(m, 1, md.merge, md.bisect);
      if (md.z) ops.mirror(m, 2, md.merge, md.bisect);
      return m;
    case 'subdivision': return ops.catmullClark(m, Math.min(5, Math.max(0, md.levels | 0)));
    case 'array': return ops.arrayMod(m, Math.max(1, md.count | 0), [md.offsetX, md.offsetY, md.offsetZ], md.merge);
    case 'radial': return ops.radialArray(m, Math.max(1, md.count | 0), AX[md.axis] ?? 1, md.merge);
    case 'solidify': return ops.solidify(m, md.thickness, md.offset);
    case 'bevel': ops.bevelEdges(m, null, md.width, md.angle); return m;
    case 'smooth': return ops.smoothVerts(m, null, md.factor, md.iterations | 0, true);
    case 'displace': return ops.displace(m, md.strength, md.scale, md.octaves | 0, md.seed);
    case 'twist': return ops.twist(m, md.angle, AX[md.axis] ?? 1);
    case 'taper': return ops.taper(m, md.factor, AX[md.axis] ?? 1);
    case 'bend': return ops.bend(m, md.angle, AX[md.axis] ?? 0);
    case 'triangulate': ops.triangulate(m); return m;
    case 'decimate': m.mergeByDistance(md.distance); return m;
    case 'boolean': {
      const t = obj.editor.byName(md.target);
      if (!t || t === obj || t.type !== 'mesh') return m;
      obj.node.updateMatrixWorld(true); t.node.updateMatrixWorld(true);
      const res = ops.booleanOp({ mesh: m, matrix: obj.node.matrixWorld.clone() }, { mesh: t.evaluated, matrix: t.node.matrixWorld.clone() }, md.operation);
      return res;
    }
  }
  return m;
}

export function evaluateModifiers(obj, base, upTo = Infinity) {
  let m = base.clone();
  obj.modifiers.forEach((md, i) => { if (i < upTo && md.enabled !== false) m = applyModifier(obj, m, md) || m; });
  return m;
}
