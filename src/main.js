import './style.css';
import { Editor } from './editor/Editor.js';
import { EditMode } from './editor/EditMode.js';
import { SculptMode } from './editor/SculptMode.js';
import { Input } from './editor/Input.js';
import { UI } from './ui/UI.js';
import { createAPI } from './api/api.js';
import { Bridge } from './api/bridge.js';
import { createPrimitive } from './core/primitives.js';

const editor = new Editor(document.getElementById('viewport'));
editor.edit = new EditMode(editor);
editor.sculpt = new SculptMode(editor);
const api = createAPI(editor);
const ui = new UI(editor, api);
const input = new Input(editor, ui);
const bridge = new Bridge(editor, api);

// escena inicial: cubo + luz
editor.add({ type: 'mesh', name: 'Cubo', mesh: createPrimitive('cube'), position: [0, 1, 0], shading: 'flat' });
editor.add({ type: 'light', name: 'Sol', light: { kind: 'sun', intensity: 2 }, position: [4, 7, 3], rotation: [-0.6, 0, 0.4] }, { select: false });
editor.selectOnly(editor.byName('Cubo'));
editor.undoStack.length = 0;

// acceso desde la consola del navegador
Object.assign(window, { editor, api, ui, input, bridge });
