// Puente navegador <-> servidor MCP (WebSocket). El servidor envía {id, cmd, args}; respondemos {id, ok, result|error}.
import { exportModel, blobToBase64, addReferenceImage, importBuffer } from '../editor/io.js';
import { API_DOCS } from './api.js';

const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;

export function toJSONSafe(v, depth = 0) {
  if (v == null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (depth > 6) return '[…]';
  if (v && v.o && v.info) return v.info();               // Obj de la API
  if (v && v.isVector3) return v.toArray();
  if (Array.isArray(v)) return v.slice(0, 500).map(x => toJSONSafe(x, depth + 1));
  if (ArrayBuffer.isView(v)) return Array.from(v.slice(0, 500));
  if (typeof v === 'function') return '[función]';
  if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 200)) { if (k === 'editor' || k === 'node') continue; o[k] = toJSONSafe(v[k], depth + 1); } return o; }
  return String(v);
}

export async function runScript(editor, api, code, { undo = true } = {}) {
  const logs = [];
  const con = { log: (...a) => logs.push(a.map(x => typeof x === 'string' ? x : JSON.stringify(toJSONSafe(x))).join(' ')), warn: (...a) => logs.push('⚠ ' + a.join(' ')), error: (...a) => logs.push('✖ ' + a.join(' ')) };
  if (undo) editor.pushUndo('Script');
  if (editor.mode !== 'object' && /api\.(add|clear|mesh|boolean|join|light)/.test(code)) editor.setMode('object');
  const fn = new AsyncFunction('api', 'THREE', 'V', 'console', code);
  const t0 = performance.now();
  try {
    const result = await fn(api, api.THREE, api.V, con);
    editor.changed('script');
    return { result: toJSONSafe(result), logs, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    editor.changed('script');
    const err = new Error(e.message + (e.stack ? '\n' + e.stack.split('\n').slice(0, 4).join('\n') : ''));
    err.logs = logs; throw err;
  }
}

// compone varias capturas en una cuadrícula con etiquetas
async function composeGrid(urls, labels, w, h) {
  const n = urls.length, cols = n <= 1 ? 1 : 2, rows = Math.ceil(n / cols);
  const c = document.createElement('canvas'); c.width = w * cols; c.height = h * rows; const g = c.getContext('2d');
  for (let i = 0; i < n; i++) {
    const img = new Image(); img.src = urls[i]; await img.decode();
    const x = (i % cols) * w, y = Math.floor(i / cols) * h; g.drawImage(img, x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, y, 120, 24); g.fillStyle = '#fff'; g.font = '14px sans-serif'; g.fillText(labels[i], x + 8, y + 17);
    g.strokeStyle = '#000'; g.strokeRect(x, y, w, h);
  }
  return c.toDataURL('image/jpeg', 0.88);
}

export class Bridge {
  constructor(editor, api) {
    this.editor = editor; this.api = api; this.status = 'desconectado'; this.retry = 1000;
    const q = new URLSearchParams(location.search);
    this.port = q.get('bridge') || (location.port === '7777' ? location.port : '7777');
    this.host = location.hostname || 'localhost';
    this.connect();
  }

  setStatus(s) { this.status = s; this.editor.emit('bridge', s); }

  connect() {
    let ws;
    try { ws = new WebSocket(`ws://${this.host}:${this.port}/bridge`); } catch (e) { this.schedule(); return; }
    this.ws = ws; this.setStatus('conectando');
    ws.onopen = () => { this.retry = 1000; ws.send(JSON.stringify({ type: 'hello', role: 'editor', title: document.title })); this.setStatus('conectado'); };
    ws.onclose = () => { this.setStatus('desconectado'); this.schedule(); };
    ws.onerror = () => { };
    ws.onmessage = async (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg.id || !msg.cmd) return;
      this.editor.emit('bridge-activity', msg.cmd);
      try { const result = await this.handle(msg.cmd, msg.args || {}); ws.send(JSON.stringify({ id: msg.id, ok: true, result })); }
      catch (e) { ws.send(JSON.stringify({ id: msg.id, ok: false, error: e.message, logs: e.logs })); this.editor.emit('message', '⚠ MCP: ' + e.message.split('\n')[0]); }
    };
  }
  schedule() { clearTimeout(this.t); this.t = setTimeout(() => this.connect(), this.retry); this.retry = Math.min(8000, this.retry * 1.5); }

  async handle(cmd, a) {
    const ed = this.editor, api = this.api;
    switch (cmd) {
      case 'ping': return { pong: true, objects: ed.objects.length };
      case 'docs': return API_DOCS;
      case 'get_scene': return api.info();
      case 'run_script': return runScript(ed, api, a.code, { undo: a.undo !== false });
      case 'screenshot': {
        const views = a.views && a.views.length ? a.views : ['persp'];
        const w = a.width || 640, h = a.height || 480;
        const urls = views.map(v => ed.screenshot({ width: w, height: h, view: v, transparent: false, distance: a.distance || 1 }));
        if (urls.length === 1) return { image: urls[0] };
        return { image: await composeGrid(urls, views.map(String), w, h) };
      }
      case 'export': {
        const blob = await exportModel(ed, a.format || 'glb', { selectedOnly: !!a.selectedOnly });
        return { base64: await blobToBase64(blob), mime: blob.type, size: blob.size };
      }
      case 'reference_image': { const o = addReferenceImage(ed, a.dataURL, a.name || 'Referencia', a); return o.info(); }
      case 'import': { const buf = Uint8Array.from(atob(a.base64), c => c.charCodeAt(0)).buffer; const objs = await importBuffer(ed, buf, a.format, a.name); return objs.map(o => o.info()); }
      case 'save_project': return ed.toProject();
      case 'load_project': { ed.loadProject(a.project, { merge: !!a.merge }); return api.info(); }
      case 'undo': return { ok: ed.undo() };
      case 'redo': return { ok: ed.redo() };
      default: throw new Error('Comando desconocido: ' + cmd);
    }
  }
}
