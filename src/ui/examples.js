// Scripts de ejemplo para la consola (y referencia de estilo para Claude)
export const EXAMPLES = [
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
