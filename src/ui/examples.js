// Scripts de ejemplo para la consola (y referencia de estilo para Claude)
export const EXAMPLES = [
  { name: 'Doge con zapatillas', code: "api.clear();\napi.world({ background: '#ececec', envIntensity: 0.8, studioIntensity: 1.1 });\nconst sm = api.smoothstep;\n// ---------- perfil del cuerpo (pera alargada) ----------\nconst Y0 = 0.4, Y1 = 2.68;\nconst R = y => { const t = (y - Y0) / (Y1 - Y0); if (t <= 0 || t >= 1) return 0;\n  const base = 0.64 - 0.1 * sm(0.2, 0.85, t);              // más ancho abajo\n  const bot = Math.sqrt(1 - Math.pow(1 - Math.min(1, t / 0.14), 2));\n  const top = Math.sqrt(1 - Math.pow(Math.max(0, (t - 0.8) / 0.2), 2));\n  return base * bot * top; };\nconst prof = []; for (let i = 0; i <= 60; i++) { const y = Y0 + (Y1 - Y0) * i / 60; prof.push([R(y), y]); }\nconst ZS = 0.88;\n// hocico: bulto gaussiano en el frente\nconst MY = 2.08;\nconst bump = (x, y) => 0.13 * Math.exp(-((x * x) / 0.05 + ((y - MY) ** 2) / 0.022));\nconst cuerpo = api.lathe(prof, { name: 'Doge', segments: 64 });\ncuerpo.deform((x, y, z) => { z *= ZS; if (z > 0) z += bump(x, y) * sm(0, 0.3, z); return [x, y, z]; });\nconst surfZ = (x, y) => Math.sqrt(Math.max(0, R(y) ** 2 - x * x)) * ZS + bump(x, y);\n// ---------- pelaje: naranja arriba/lados, crema delante y en mejillas ----------\nconst orange = new THREE.Color('#cf7d2e'), dark = new THREE.Color('#b8692a'), cream = new THREE.Color('#f6ead8'), c = new THREE.Color();\ncuerpo.colorize((x, y, z, i, nx, ny, nz) => {\n  const n = api.fbm(x * 6, y * 6, z * 6, 3);\n  c.copy(orange).lerp(dark, sm(0.1, -0.6, nz) * 0.25 + n * 0.3);\n  let w = sm(0.3, 0.75, nz) * sm(0.42, 0.08, Math.abs(x)) * (1 - sm(1.96, 2.05, y));   // pecho\n  w = Math.max(w, sm(0.2, 0.7, nz) * sm(0.42, 0.15, Math.hypot(x * 0.85, y - 2.03)));      // hocico y mejillas\n  for (const s of [-1, 1]) w = Math.max(w, sm(0.07, 0.03, Math.hypot(x - s * 0.17, y - 2.42)) * sm(0.2, 0.6, nz)); // cejas\n  w = Math.max(w, sm(0.85, 0.5, y) * sm(-0.3, 0.4, nz) * 0.7);                                                 // barriga baja\n  c.lerp(cream, Math.min(1, w + n * 0.08));\n  return [c.r, c.g, c.b];\n});\ncuerpo.material({ roughness: 0.85, sheen: 0.25, sheenColor: '#fff1dc' }).modifier('subdivision', { levels: 1 }).shade('smooth');\n// ---------- cara ----------\nconst negro = { color: '#141010', roughness: 0.15, clearcoat: 1 };\nconst noseZ = surfZ(0, 2.13);\napi.add('uvsphere', { name: 'Nariz', radius: 0.075, position: [0, 2.13, noseZ - 0.01], scale: [1.25, 0.85, 0.9], material: negro, parent: 'Doge' });\napi.tube([[-0.09, 1.99, surfZ(-0.09, 1.99) - 0.005], [-0.04, 1.96, surfZ(-0.04, 1.96)], [0, 1.98, surfZ(0, 1.98)], [0.04, 1.96, surfZ(0.04, 1.96)], [0.09, 1.99, surfZ(0.09, 1.99) - 0.005]], 0.008, { name: 'Boca', segments: 6, steps: 24, color: '#3a2418', parent: 'Doge' });\napi.tube([[0, 2.06, surfZ(0, 2.06)], [0, 1.98, surfZ(0, 1.98) + 0.003]], 0.009, { name: 'Filtrum', segments: 6, steps: 6, color: '#2a1a14', parent: 'Doge' });\nfor (const s of [-1, 1]) {\n  const ex = s * 0.17, ey = 2.31, ez = surfZ(ex, ey) - 0.025;\n  api.add('uvsphere', { name: 'Ojo' + s, radius: 0.064, position: [ex, ey, ez], scale: [1.15, 0.9, 0.7], material: negro, parent: 'Doge' });\n  api.add('uvsphere', { name: 'Brillo' + s, radius: 0.013, position: [ex + 0.02, ey + 0.02, ez + 0.04], material: { color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.6 }, parent: 'Doge' });\n  // párpado/contorno oscuro\n  api.add('torus', { name: 'Parpado' + s, major: 0.06, minor: 0.012, position: [ex, ey, ez + 0.012], rotation: [90, 0, 0], scale: [1.15, 1, 0.9], color: '#3a2214', parent: 'Doge' });\n}\n// ---------- zapatillas ----------\nconst tela = { color: '#6f727a', roughness: 1, sheen: 0.1, sheenColor: '#ffffff' };\nfor (const s of [-1, 1]) {\n  const sx = s * 0.27, n = s > 0 ? 'D' : 'I';\n  const suela = api.add('cube', { name: 'Suela' + n, width: 0.46, height: 0.12, depth: 0.95, subdivisions: 2, position: [sx, 0.08, 0.16], color: '#f5f5f5', material: { roughness: 0.6 } });\n  suela.deform((x, y, z) => [x * (1 - 0.25 * sm(0.1, 0.4, z) - 0.1 * sm(-0.1, -0.4, z)), y, z]).modifier('subdivision', { levels: 2 }).shade('smooth');\n  api.add('cube', { name: 'Taco' + n, width: 0.43, height: 0.04, depth: 0.92, subdivisions: 2, position: [sx, 0.02, 0.16], color: '#1e1e22', material: { roughness: 0.8 }, modifiers: [{ type: 'subdivision', levels: 2 }], shading: 'smooth' })\n    .deform((x, y, z) => [x * (1 - 0.25 * sm(0.1, 0.38, z)), y, z]);\n  const up = api.add('cube', { name: 'Zapatilla' + n, width: 0.43, height: 0.32, depth: 0.85, subdivisions: 3, position: [sx, 0.28, 0.12], material: tela });\n  up.deform((x, y, z) => { const toe = sm(0.0, 0.35, z); const y2 = y < 0 ? y : y * (1 - 0.6 * toe); return [x * (1 - 0.22 * sm(0.1, 0.35, z)), y2 - 0.02 * toe, z]; })\n    .modifier('subdivision', { levels: 2 }).shade('smooth');\n  // puntera y talón más oscuros\n  api.add('cube', { name: 'Talon' + n, width: 0.38, height: 0.2, depth: 0.12, subdivisions: 2, position: [sx, 0.24, -0.3], color: '#4a4c52', material: { roughness: 0.7 }, modifiers: [{ type: 'subdivision', levels: 2 }], shading: 'smooth' });\n  // cordones\n  for (let k = 0; k < 4; k++) {\n    const z = 0.0 + k * 0.08, y = 0.43 - k * 0.03;\n    api.add('cylinder', { name: 'Cordon' + n + k, radius: 0.014, depth: 0.2, vertices: 8, position: [sx, y, z], rotation: [0, 0, 90], color: '#e8e8e8', shading: 'smooth' });\n  }\n}\napi.camera('front');\nreturn api.info().stats;\n" },
  {
    name: 'Taza de café', code: `api.clear();
// cuerpo por torno (perfil radio,y de abajo a arriba)
const taza = api.lathe([[0,0],[0.42,0],[0.46,0.04],[0.5,0.5],[0.52,0.95],[0.47,0.95],[0.45,0.12],[0,0.12]], {name:'Taza', segments:48, material:'ceramica', color:'#f2efe8', shading:'auto'});
taza.modifier('subdivision',{levels:1});
// asa: tubo curvo
api.tube([[0.48,0.75,0],[0.75,0.72,0],[0.8,0.45,0],[0.62,0.25,0],[0.47,0.25,0]], 0.05, {name:'Asa', segments:12, steps:40, material:'ceramica', color:'#f2efe8', parent:'Taza'});
// café
api.add('cylinder',{name:'Café', radius:0.455, depth:0.02, position:[0,0.82,0], color:'#3b2314', material:{roughness:0.15, clearcoat:1}, parent:'Taza'});
// plato
api.lathe([[0,0],[0.8,0],[0.85,0.05],[0.78,0.07],[0.4,0.03],[0,0.03]], {name:'Plato', segments:48, material:'ceramica', color:'#e8e2d6'});
api.camera('persp');
return api.info().stats;` },
  {
    name: 'Árbol low-poly', code: `api.clear();
const tronco = api.add('cylinder',{name:'Tronco', radius:0.18, depth:1.6, vertices:8, position:[0,0.8,0], color:'#6b4226', material:{roughness:0.9}});
tronco.taper(0.6,'y').randomize(0.02);
const hojas = [[0,2,0,0.9],[0.5,1.7,0.2,0.6],[-0.45,1.75,-0.2,0.6],[0.1,2.5,0.1,0.6]];
hojas.forEach(([x,y,z,r],i)=> api.add('icosphere',{name:'Copa'+i, radius:r, subdivisions:1, position:[x,y,z], color:['#4c8c3a','#5fa040','#3f7a32','#6db34a'][i], material:{roughness:0.8}, shading:'flat'}).randomize(0.08, i+1));
api.add('rock',{name:'Roca', radius:0.35, detail:2, position:[0.9,0.15,0.4], color:'#8a8a8a', shading:'flat'});
api.add('cylinder',{name:'Suelo', radius:2, depth:0.1, vertices:12, position:[0,-0.05,0], color:'#7cb342', shading:'flat'});
api.camera('persp');` },
  {
    name: 'Robot hard-surface', code: `api.clear();
const metal = {preset:'metal', color:'#c9ced6', roughness:0.35};
const cuerpo = api.add('cube',{name:'Cuerpo', width:1.2, height:1.4, depth:0.8, position:[0,1.5,0], material:metal});
cuerpo.inset('front',0.12,{depth:-0.05}).bevel(0.04);
const cabeza = api.add('cube',{name:'Cabeza', width:0.8, height:0.6, depth:0.7, position:[0,2.6,0], material:metal}).bevel(0.06);
api.add('cube',{name:'Visor', width:0.62, height:0.18, depth:0.05, position:[0,2.65,0.36], material:'neon', color:'#00e5ff'}).bevel(0.02);
api.add('torus',{name:'Antena', major:0.08, minor:0.02, position:[0,3.05,0], rotation:[90,0,0], material:'cobre'});
for (const s of [-1,1]) {
  api.add('capsule',{name:'Brazo'+(s>0?'D':'I'), radius:0.15, length:0.9, position:[s*0.82,1.55,0], rotation:[0,0,s*8], material:metal, shading:'smooth'});
  api.add('uvsphere',{name:'Hombro'+(s>0?'D':'I'), radius:0.2, position:[s*0.72,2.05,0], material:'acero'});
  api.add('cylinder',{name:'Pierna'+(s>0?'D':'I'), radius:0.17, depth:0.9, vertices:16, position:[s*0.3,0.55,0], material:'acero'}).bevel(0.03);
  api.add('cube',{name:'Pie'+(s>0?'D':'I'), width:0.4, height:0.15, depth:0.55, position:[s*0.3,0.075,0.08], material:{color:'#333', roughness:0.8}}).bevel(0.03);
}
api.camera('persp');` },
  {
    name: 'Criatura orgánica (espejo + subdivisión)', code: `api.clear();
// cuerpo base con modificador espejo + subdivisión: se modela sólo media criatura
const b = api.add('cube',{name:'Criatura', width:1, height:0.8, depth:1.6, subdivisions:2, position:[0,1,0], color:'#5aa36b', material:{roughness:0.6, sheen:0.4}});
b.deform((x,y,z)=>[x*(1-0.25*Math.abs(z)), y + 0.15*Math.cos(z*2), z]);
b.extrudeSteps({normal:[0,0,1], extreme:true}, [{distance:0.35, scale:0.8, move:[0,0.25,0]},{distance:0.3, scale:0.85, move:[0,0.15,0]},{distance:0.35, scale:0.7}]); // cuello y cabeza
b.extrudeSteps({normal:[0,0,-1], extreme:true}, [{distance:0.5, scale:0.6, move:[0,0.1,0]},{distance:0.5, scale:0.5, move:[0,0.15,0]},{distance:0.5, scale:0.3, move:[0,0.3,0]}]); // cola
b.modifier('subdivision',{levels:2}).shade('smooth');
for (const s of [-1,1]) for (const zz of [-0.45,0.45]) api.add('capsule',{name:'Pata', radius:0.14, length:0.6, position:[s*0.42,0.45,zz], rotation:[0,0,s*10], color:'#4a8a59', shading:'smooth', parent:'Criatura'});
for (const s of [-1,1]) api.add('uvsphere',{name:'Ojo', radius:0.08, position:[s*0.17,1.5,1.62], material:{color:'#111', roughness:0.05, clearcoat:1}});
api.camera('persp');` },
  {
    name: 'Espada', code: `api.clear();
const hoja = api.extrudeShape([[-0.08,0],[0.08,0],[0.06,1.6],[0,1.85],[-0.06,1.6]], 0.03, {name:'Hoja', material:'cromo', rotation:[-90,0,0], position:[0,0.3,0]});
const guarda = api.add('cube',{name:'Guarda', width:0.55, height:0.06, depth:0.1, position:[0,0.3,0], material:'oro'}).bevel(0.02);
api.add('cylinder',{name:'Empuñadura', radius:0.045, depth:0.4, vertices:12, position:[0,0.08,0], color:'#3a2416', material:{roughness:0.9}}).twist(180,'y');
api.add('uvsphere',{name:'Pomo', radius:0.07, position:[0,-0.15,0], material:'oro'});
api.camera('front');` },
];
