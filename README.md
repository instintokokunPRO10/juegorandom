# ◆ Forja3D — Modelador 3D web estilo Blender + MCP para Claude

Modelador 3D completo que corre en el navegador (Three.js) con modos **Objeto / Edición / Escultura / Pintura de vértices**, modificadores no destructivos, booleanas, import/export… y un **servidor MCP** para que Claude construya modelos a partir de un prompt o una imagen y los veas aparecer en directo.

## Instalación

Requiere Node.js 18+.

```bash
git clone <este repo> forja3d && cd forja3d
npm install
npm run build
```

## Conectarlo con Claude (MCP)

**Claude Code** — dentro de la carpeta del proyecto ya hay un `.mcp.json`, así que basta con abrir `claude` aquí y aprobar el servidor `forja3d`. Desde cualquier otra carpeta:

```bash
claude mcp add forja3d -- node /RUTA/ABSOLUTA/forja3d/server/mcp.js
```

**Claude Desktop** — en `claude_desktop_config.json`:

```json
{ "mcpServers": { "forja3d": { "command": "node", "args": ["/RUTA/ABSOLUTA/forja3d/server/mcp.js"] } } }
```

El servidor MCP sirve el editor en **http://localhost:7777** (y abre el navegador solo la primera vez que Claude lo necesita). El indicador de arriba a la derecha se pone verde: *Claude conectado*.

Después, simplemente pide:

> «Crea un castillo medieval low-poly con torres, almenas y un puente levadizo»
> *(o adjunta una imagen)* «Modela este personaje en 3D»

Claude leerá la API, construirá el modelo por partes, hará capturas desde varias vistas para revisarlo y lo corregirá. Puedes seguir editándolo tú a mano en cualquier momento.

### Herramientas MCP

| Herramienta | Qué hace |
|---|---|
| `get_api_docs` | Referencia completa de la API de scripting |
| `run_script` | Ejecuta JavaScript con la API (construye modelos completos en una llamada) |
| `screenshot` | Renderiza la escena (una o varias vistas en cuadrícula) y se la devuelve a Claude como imagen |
| `get_scene` | Objetos, transformaciones, cajas, materiales, modificadores |
| `add_object`, `create_mesh`, `edit_object`, `duplicate_object`, `delete_objects` | Objetos |
| `mesh_operation` | extruir, insertar, biselar, subdividir, deformar, torcer, doblar, espejo, solidificar, pintar… |
| `add_modifier`, `boolean`, `sculpt` | Modificadores, booleanas, escultura por pinceladas |
| `add_light`, `set_world` | Iluminación y entorno |
| `export_model`, `import_model`, `save_project`, `load_project` | Archivos (GLB, GLTF, OBJ, STL, PLY, FBX de entrada) en `exports/` |
| `add_reference_image` | Pone una imagen como plano de referencia (como en Blender) |
| `undo`, `clear_scene` | Deshacer / limpiar |

Si ya tienes el editor abierto con `npm start`, el servidor MCP se conecta a ese proceso automáticamente.

## Usarlo sin Claude

```bash
npm start          # http://localhost:7777
npm run dev        # modo desarrollo con recarga (http://localhost:5173)
```

## Funciones

**Modo Objeto** — primitivas (cubo, plano, rejilla, círculo, esfera UV, icoesfera, esfera cuadrada, cilindro, cono, toroide, cápsula, pirámide, tubo por curva, torno, nudo, engranaje, escaleras, roca), luces (sol, puntual, foco, hemisférica), vacíos, imágenes de referencia · G/R/S modales con ejes, entrada numérica y ajuste · gizmo de transformación · duplicar, unir, emparentar, ocultar · aplicar transformación, origen · booleanas (diferencia/unión/intersección) · selección por clic y caja · cursor 3D y pivotes.

**Modo Edición** — vértice/arista/cara · bucles y anillos (Alt / Ctrl+Alt + clic) · selección enlazada, crecer/reducir, invertir, por normal · extruir (región/individual, también aristas) · insertar caras · biselar aristas y caras · corte en bucle · subdividir · fusionar, por distancia · rellenar · puentear bucles · disolver · separar · duplicar · invertir/recalcular normales · triangular / tris→cuads · suavizar, aleatorizar, a esfera · edición proporcional · rayos X.

**Modificadores** (pila no destructiva, reordenable) — espejo, subdivisión Catmull-Clark, matriz, matriz radial, solidificar, biselar, suavizar, desplazar (ruido), torcer, afinar, doblar, booleana, triangular, diezmar.

**Escultura** — dibujar, arcilla, tiras de arcilla, capa, inflar, gota, pliegue, suavizar, aplanar, rellenar, raspar, pellizcar, agarrar, gancho serpiente, empujar, rotar, máscara · simetría X/Y/Z · radio, fuerza, caídas, auto-suavizado, sólo caras frontales · subdividir para más detalle.

**Pintura de vértices** — pintar, difuminar, cuentagotas, rellenar, simetría.

**Materiales PBR** — color, metálico, rugosidad, emisión, opacidad, transmisión (vidrio), IOR, barniz, brillo de tela, iridiscencia, colores de vértice, texturas · 20+ presets (oro, cromo, vidrio, piel, madera, neón…).

**Vista** — sólido (matcap), material (PBR con entorno y sombras), alambre · perspectiva/ortográfica · vistas numpad · contorno de selección · panel «Ajustar última operación» · búsqueda de operadores (F3) · consola de scripts con ejemplos · deshacer/rehacer ilimitado (60 pasos).

**Archivos** — importar GLB/GLTF/OBJ/FBX/STL/PLY/imágenes (también arrastrando), exportar GLB/GLTF/OBJ/STL/PLY, proyecto `.forja.json`, render PNG (F12).

## Atajos principales

| | |
|---|---|
| Tab | Objeto ↔ Edición |
| Botón central / Alt+izq. | Orbitar · Clic derecho / Mayús+central: desplazar · Rueda: zoom |
| Mayús+A | Añadir |
| G / R / S (+X/Y/Z, números, Ctrl) | Mover / rotar / escalar |
| 1 / 2 / 3 (edición) | Vértice / arista / cara |
| E · I · Ctrl+B · Ctrl+R | Extruir · Insertar · Biselar · Corte en bucle |
| Num1/3/7 · Num5 · Num. | Vistas · Orto · Encuadrar |
| Ctrl+Z / Ctrl+Mayús+Z | Deshacer / Rehacer |
| F3 | Buscar operador |
| Ayuda → Atajos de teclado | Lista completa |

## Estructura

```
src/core/      PolyMesh (malla n-gon), operaciones de modelado, primitivas, modificadores
src/editor/    Editor, modo edición, escultura/pintura, transformaciones modales, operadores, E/S
src/api/       API de scripting (la que usa Claude) y puente WebSocket
src/ui/        Interfaz estilo Blender
server/        hub.js (HTTP + WebSocket), mcp.js (servidor MCP stdio), start.js
test/          pruebas (npm test = núcleo; test/mcp-e2e.mjs = MCP + navegador)
```
