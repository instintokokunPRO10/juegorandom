// Hub: sirve el editor (dist/) por HTTP y hace de puente WebSocket entre el navegador y los agentes MCP.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DIST = path.join(ROOT, 'dist');
export const DEFAULT_PORT = +(process.env.FORJA_PORT || 7777);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon' };
const log = (...a) => console.error('[forja3d]', ...a);

let seq = 1;

export class Hub {
  constructor(port = DEFAULT_PORT) { this.port = port; this.editors = []; this.pending = new Map(); this.listeners = new Set(); }

  start() {
    return new Promise((resolve, reject) => {
      const server = this.server = http.createServer((req, res) => this.http(req, res));
      const wss = this.wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 * 1024 });
      server.on('upgrade', (req, sock, head) => {
        if (!req.url.startsWith('/bridge')) return sock.destroy();
        const origin = req.headers.origin || '';
        // sólo orígenes locales (evita que webs externas controlen el editor)
        if (origin && !/^(https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?|null|file:\/\/)/.test(origin)) { log('origen rechazado', origin); return sock.destroy(); }
        wss.handleUpgrade(req, sock, head, ws => this.onConn(ws));
      });
      server.once('error', reject);
      server.listen(this.port, '127.0.0.1', () => { log(`editor en http://localhost:${this.port}`); resolve(this); });
    });
  }

  http(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/status') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ editors: this.editors.length })); }
    let p = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
    if (!p.startsWith(DIST)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(DIST)) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<h2>Forja3D</h2><p>Falta compilar el editor: ejecuta <code>npm run build</code> en la carpeta del proyecto y recarga.</p>'); }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) p = path.join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(p).pipe(res);
  }

  onConn(ws) {
    ws.role = null;
    ws.on('message', data => {
      let msg; try { msg = JSON.parse(data); } catch { return; }
      if (msg.type === 'hello') {
        ws.role = msg.role;
        if (msg.role === 'editor') { this.editors.push(ws); log('editor conectado (' + this.editors.length + ')'); this.listeners.forEach(f => f()); }
        return;
      }
      if (ws.role === 'editor' && msg.id) {
        const p = this.pending.get(msg.id); if (!p) return;
        this.pending.delete(msg.id); clearTimeout(p.timer);
        msg.ok ? p.resolve(msg.result) : p.reject(Object.assign(new Error(msg.error || 'error'), { logs: msg.logs }));
        return;
      }
      if (ws.role === 'agent' && msg.id && msg.cmd) {
        // un proceso MCP remoto pide ejecutar un comando
        this.send(msg.cmd, msg.args, msg.timeout).then(result => ws.send(JSON.stringify({ id: msg.id, ok: true, result })), e => ws.send(JSON.stringify({ id: msg.id, ok: false, error: e.message, logs: e.logs })));
        return;
      }
      if (ws.role === 'agent' && msg.type === 'status') ws.send(JSON.stringify({ type: 'status', editors: this.editors.length }));
    });
    ws.on('close', () => { this.editors = this.editors.filter(e => e !== ws); if (ws.role === 'editor') log('editor desconectado'); });
  }

  get connected() { return this.editors.some(e => e.readyState === WebSocket.OPEN); }

  send(cmd, args = {}, timeout = 120000) {
    const ed = [...this.editors].reverse().find(e => e.readyState === WebSocket.OPEN);
    if (!ed) return Promise.reject(new Error('NO_EDITOR'));
    const id = 's' + (seq++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Tiempo agotado esperando al editor (${cmd})`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      ed.send(JSON.stringify({ id, cmd, args }));
    });
  }

  waitForEditor(ms) {
    if (this.connected) return Promise.resolve(true);
    return new Promise(res => { const f = () => { this.listeners.delete(f); clearTimeout(t); res(true); }; const t = setTimeout(() => { this.listeners.delete(f); res(false); }, ms); this.listeners.add(f); });
  }
}

// Cliente para cuando otro proceso ya tiene el puerto (p.ej. `npm start` o un segundo cliente MCP)
export class RemoteHub {
  constructor(port = DEFAULT_PORT) { this.port = port; this.pending = new Map(); this.editors = 0; }
  connect() {
    return new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/bridge`);
      ws.on('open', () => { ws.send(JSON.stringify({ type: 'hello', role: 'agent' })); log('conectado al hub existente en el puerto ' + this.port); resolve(this); });
      ws.on('error', reject);
      ws.on('close', () => { for (const p of this.pending.values()) p.reject(new Error('Conexión con el hub cerrada')); this.pending.clear(); this.ws = null; });
      ws.on('message', d => {
        const m = JSON.parse(d);
        if (m.type === 'status') { this.editors = m.editors; this.onStatus?.(m); return; }
        const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); clearTimeout(p.timer);
        m.ok ? p.resolve(m.result) : p.reject(Object.assign(new Error(m.error), { logs: m.logs }));
      });
    });
  }
  async ensure() { if (!this.ws || this.ws.readyState !== WebSocket.OPEN) await this.connect(); }
  async send(cmd, args = {}, timeout = 120000) {
    await this.ensure();
    const id = 'r' + (seq++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Tiempo agotado (' + cmd + ')')); }, timeout + 2000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, cmd, args, timeout }));
    });
  }
  async status() { await this.ensure(); return new Promise(res => { this.onStatus = m => { this.onStatus = null; res(m.editors); }; this.ws.send(JSON.stringify({ type: 'status' })); setTimeout(() => res(0), 1500); }); }
  get connected() { return true; }
  async waitForEditor(ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await this.status() > 0) return true; await new Promise(r => setTimeout(r, 700)); }
    return false;
  }
}

export async function getHub(port = DEFAULT_PORT) {
  try { return await new Hub(port).start(); }
  catch (e) {
    if (e.code !== 'EADDRINUSE') throw e;
    return await new RemoteHub(port).connect();
  }
}
