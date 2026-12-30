// 보조 도구마다 획을 하나씩 그어 한 화면에 늘어놓는다. 눈으로 살펴보는 용도다.
//   (await import('/tests/tool-gallery.js')).show()

import { Doc } from '../src/core/document.js';
import { createState } from '../src/core/state.js';
import { renderFrame } from '../src/core/compositor.js';
import { pixelsToCanvas } from '../src/ui/dom.js';
import { pack } from '../src/core/color.js';

const app = window.dotgongbang;
const W = 60;
const H = 44;

function base() {
  const state = createState({ w: W, h: H });
  const px = new Uint32Array(W * H);
  const set = (x, y, c) => (px[y * W + x] = c);
  // 채우기·자동 선택용 울타리와, 명암 도구용 색 띠
  for (let x = 8; x < 52; x++) [6, 37].forEach((y) => set(x, y, pack(40, 40, 60)));
  for (let y = 6; y < 38; y++) [8, 51].forEach((x) => set(x, y, pack(40, 40, 60)));
  for (let y = 24; y < 32; y++) for (let x = 14; x < 46; x++) set(x, y, app.setColors[8 + Math.floor((x - 14) / 4)]);
  return { ...state, layers: [state.layers[0], { ...state.layers[1], cels: [{ uid: -1, x: 0, y: 0, w: W, h: H, px }] }] };
}

export async function show({ scale = 2, close = false } = {}) {
  document.getElementById('gallery')?.remove();
  if (close) return;
  const box = document.createElement('div');
  box.id = 'gallery';
  box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#222;overflow:auto;display:flex;flex-wrap:wrap;gap:8px;padding:8px;align-content:flex-start;color:#ddd;font-size:11px';
  const canvas = app.view.el.querySelector('.over');
  const send = (type, [x, y], buttons) => {
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = app.view.toScreen(x, y);
    canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: buttons || type === 'pointerup' ? 0 : -1, buttons, clientX: r.left + sx, clientY: r.top + sy, pressure: 0.5 }));
  };
  const paths = {
    default: Array.from({ length: 25 }, (_, i) => [6 + i * 2, 17 + 9 * Math.sin(i / 3.2)]),
    point: [[20, 14]],
    box: [[13, 10], [46, 33]],
    loop: Array.from({ length: 30 }, (_, i) => [30 + 18 * Math.cos(i / 4.7), 21 + 11 * Math.sin(i / 4.7)]),
    around: [[3, 2], [57, 2], [57, 41], [3, 41], [3, 2]],
  };
  const kinds = { fill: 'point', wand: 'point', picker: 'point', text: 'point', figure: 'box', gradient: 'box', enclose: 'around' };
  const capture = canvas.setPointerCapture;
  canvas.setPointerCapture = () => {};
  const before = { docs: app.docs.slice(), doc: app.doc, group: app.groupId };
  app.setColor(pack(217, 87, 99), 'main');
  app.setColor(pack(95, 205, 228), 'sub');
  for (const group of app.groups) {
    if (['zoom', 'hand', 'text', 'picker'].includes(group.id)) continue;
    for (const sub of group.subs) {
      const doc = new Doc(base(), { name: 'g' });
      app.addDoc(doc);
      app.view.fit();
      app.selectTool(group.id, sub.id);
      const old = { ...sub.params };
      if (sub.params.size !== undefined && sub.params.size < 3 && group.id !== 'pen') sub.params = { ...sub.params, size: 5 };
      const path = paths[sub.form === 'lasso' ? 'loop' : kinds[sub.kind] ?? 'default'];
      if (sub.form === 'curve') {
        send('pointerdown', [10, 30], 1);
        send('pointerup', [48, 30], 0);
        send('pointermove', [30, 8], 0);
        send('pointerdown', [30, 8], 1);
        send('pointerup', [30, 8], 0);
      } else if (sub.form === 'poly') {
        for (const p of [[14, 10], [46, 12], [38, 34], [38, 34]]) {
          send('pointerdown', p, 1);
          send('pointerup', p, 0);
        }
      } else {
        send('pointerdown', path[0], 1);
        for (const p of path.slice(1)) send('pointermove', p, 1);
        send('pointerup', path.at(-1), 0);
      }
      if (app.tool.busy) app.tool.cancel?.();
      const px = renderFrame(doc.state, 0);
      if (doc.state.sel) for (let i = 0; i < px.length; i++) if (doc.state.sel.mask[i] && (i + Math.floor(i / W)) % 2) px[i] = pack(40, 120, 255);
      const c = pixelsToCanvas(px, W, H);
      c.style.cssText = `width:${W * scale}px;height:${H * scale}px;image-rendering:pixelated`;
      const cell = document.createElement('div');
      cell.append(c, `${group.name}: ${sub.name}`);
      box.append(cell);
      sub.params = old;
      app.removeDoc(doc);
    }
  }
  canvas.setPointerCapture = capture;
  app.docs = before.docs;
  app.doc = null;
  app.activate(before.doc);
  app.selectTool(before.group);
  document.body.append(box);
}
