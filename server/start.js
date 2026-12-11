// `npm start`: sirve el editor en http://localhost:7777 y deja el puente listo para el MCP.
import { Hub, DEFAULT_PORT } from './hub.js';

const hub = await new Hub(DEFAULT_PORT).start().catch(e => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${DEFAULT_PORT} ya está en uso (¿ya hay un Forja3D/MCP en marcha?).` : e.message);
  process.exit(1);
});
console.error(`\n  Forja3D listo →  http://localhost:${hub.port}\n  (el servidor MCP se conectará a este proceso automáticamente)\n`);
