// 편집 메뉴: 되돌리기, 클립보드, 지우기, 채우기, 변형, 캔버스 크기

import { celAt, celPixels, findLayer, makeCel, nextName, trimCel, updateLayer, withCel } from '../core/state.js';
import {
  addRasterLayer, blankCel, clearCels, cutCel, drawnBounds, flipCanvas, resizeCanvas, rotateCanvas, stackCels,
} from '../core/ops.js';
import { composite } from '../core/blend.js';
import { renderFrame } from '../core/compositor.js';
import { rect } from '../core/util.js';
import { invertColors, filterCels } from '../core/filters.js';
import { flipImage } from '../core/transform.js';
import { Stroke } from '../tools/brush.js';
import { editableTargets, nudge } from '../tools/move.js';
import { TransformSession } from '../tools/sessions.js';
import { encodePng } from '../io/png.js';

/** 고른 레이어의 그림(선택 범위가 있으면 그 안쪽만)을 모은다. */
function collect(app) {
  const { doc } = app;
  const { state, frame } = doc;
  const targets = editableTargets(app);
  if (!targets) return null;
  const layers = [];
  for (const layer of targets) {
    const cel = celAt(layer, frame);
    if (!cel?.w) continue;
    const piece = state.sel ? cutCel(cel, state.sel).float : trimCel(cel);
    if (piece?.w) layers.push({ name: layer.name, cel: piece });
  }
  if (!layers.length) {
    app.toast(state.sel ? '선택 범위 안에 그림이 없습니다.' : '이 프레임에는 그림이 없습니다.');
    return null;
  }
  return layers;
}

/** 여러 조각을 한 장으로 합친다. */
function flatten(layers) {
  const x0 = Math.min(...layers.map((l) => l.cel.x));
  const y0 = Math.min(...layers.map((l) => l.cel.y));
  const x1 = Math.max(...layers.map((l) => l.cel.x + l.cel.w));
  const y1 = Math.max(...layers.map((l) => l.cel.y + l.cel.h));
  const w = x1 - x0;
  const h = y1 - y0;
  const px = new Uint32Array(w * h);
  for (const { cel } of layers) composite(px, w, rect(0, 0, w, h), { px: cel.px, x: cel.x - x0, y: cel.y - y0, w: cel.w, h: cel.h });
  return makeCel(x0, y0, w, h, px);
}

/** 다른 프로그램에서도 붙여 넣을 수 있게 시스템 클립보드에 PNG로 올린다. */
async function toSystemClipboard(cel) {
  try {
    const png = encodePng(cel.px, cel.w, cel.h).then((bytes) => new Blob([bytes], { type: 'image/png' }));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch {
    // 권한이 없으면 프로그램 안에서만 붙여 넣을 수 있다.
  }
}

function store(app, layers) {
  const merged = flatten(layers);
  app.clipboard = { layers, merged };
  toSystemClipboard(merged);
}

/** 고른 레이어에서 선택 범위 안쪽을 지운 상태 */
function erased(app, invert = false) {
  const { state, frame } = app.doc;
  const targets = editableTargets(app);
  if (!targets) return null;
  let next = state;
  for (const layer of targets) {
    const cel = celAt(layer, frame);
    if (!cel?.w) continue;
    if (!state.sel) {
      next = clearCels(next, layer.id, frame, frame);
      continue;
    }
    const cut = cutCel(cel, state.sel);
    const left = invert ? (cut.float ?? blankCel()) : trimCel(cut.rest);
    next = updateLayer(next, layer.id, (l) => withCel(l, frame, left));
  }
  return next;
}

/** 시스템 클립보드를 거치면 반투명한 색이 조금 달라지므로 그 정도 차이는 같은 색으로 본다. */
function almostSame(a, b) {
  if (a === b) return true;
  const aa = a >>> 24;
  const ab = b >>> 24;
  return Math.abs(aa - ab) <= 1 && [0, 8, 16].every((s) => Math.abs(((a >>> s) & 255) * aa - ((b >>> s) & 255) * ab) <= 3 * 255);
}

const sameImage = (a, b) => a.w === b.w && a.h === b.h && a.px.every((c, i) => almostSame(c, b.px[i]));

/** 붙여 넣을 조각. 밖에서 온 그림(image)이 방금 복사한 것과 같으면 원래 자리와 레이어를 되살린다. */
function pasteSource(app, image) {
  const own = app.clipboard;
  if (!image) return own?.layers ?? null;
  if (own && sameImage(own.merged, image)) return own.layers;
  const { w, h } = app.doc;
  const cel = makeCel(Math.round((w - image.w) / 2), Math.round((h - image.h) / 2), image.w, image.h, image.px);
  return [{ name: null, cel: trimCel(cel) }];
}

/** 새 레이어로 붙여 넣는다. */
export function pasteLayers(app, image = null, label = '붙여넣기') {
  const { doc } = app;
  const list = pasteSource(app, image);
  if (!list) {
    app.toast('붙여 넣을 그림이 없습니다. 먼저 복사해 주세요.');
    return;
  }
  let { state } = doc;
  let id = doc.layerId;
  const added = [];
  for (const { name, cel } of list) {
    const cels = new Array(state.frames.length).fill(null);
    cels[doc.frame] = cel;
    const out = addRasterLayer(state, id, { cels, name: name && list.length > 1 ? `${name} 복사` : nextName(state, '레이어') });
    ({ state, id } = out);
    added.push(id);
  }
  doc.commit(label, { ...state, sel: null }, { layerId: id, picked: added });
}

/** 편집 중인 레이어 위에 얹고, 확정하기 전까지 자유롭게 옮길 수 있게 한다. */
function pasteInto(app) {
  const { doc } = app;
  const list = app.clipboard?.layers;
  if (!list) {
    app.toast('붙여 넣을 그림이 없습니다. 먼저 복사해 주세요.');
    return;
  }
  if (!app.canPaint()) return;
  const float = flatten(list);
  const box = rect(float.x, float.y, float.x + float.w, float.y + float.h);
  const part = { id: doc.layerId, rest: doc.cel, float };
  app.startSession(new TransformSession(app, [part], box, { title: '붙여넣기', state: { ...doc.state, sel: null }, force: true }));
}

function fillAll(app) {
  const { doc } = app;
  if (!app.canPaint()) return;
  if (!app.paintColor) {
    app.run('clear');
    return;
  }
  const stroke = new Stroke(doc, { color: app.paintColor });
  for (let y = 0; y < doc.h; y++) for (let x = 0; x < doc.w; x++) stroke.mark(x, y);
  if (stroke.finish('채우기')) app.rememberColor();
}

/** 레이어(또는 선택 범위 안쪽)를 제자리에서 뒤집는다. */
function flipLayer(app, horizontal) {
  const { doc } = app;
  const { state, frame } = doc;
  const targets = editableTargets(app);
  if (!targets) return;
  const box = state.sel?.bounds ?? rect(0, 0, state.w, state.h);
  const turn = (cel) => {
    const f = flipImage(cel, horizontal);
    const x = horizontal ? box.x0 + box.x1 - cel.x - cel.w : cel.x;
    const y = horizontal ? cel.y : box.y0 + box.y1 - cel.y - cel.h;
    return makeCel(x, y, f.w, f.h, f.px);
  };
  let next = state;
  for (const layer of targets) {
    const cel = celAt(layer, frame);
    if (!cel?.w) continue;
    const cut = state.sel ? cutCel(cel, state.sel) : { rest: null, float: cel };
    if (!cut.float?.w) continue;
    const out = stackCels(cut.rest, turn(cut.float));
    next = updateLayer(next, layer.id, (l) => withCel(l, frame, out));
  }
  doc.commit(horizontal ? '좌우 반전' : '상하 반전', next, { picked: doc.picked });
}

function cropTo(app, box, label) {
  const { doc } = app;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w === doc.w && h === doc.h && !box.x0 && !box.y0) return;
  doc.commit(label, { ...resizeCanvas(doc.state, w, h, -box.x0, -box.y0), sel: null });
  doc.symmetry = { x: w / 2, y: h / 2 };
  app.view.fit();
}

function turnCanvas(app, label, fn) {
  const { doc } = app;
  doc.commit(label, fn(doc.state));
  doc.symmetry = { x: doc.w / 2, y: doc.h / 2 };
  app.view.fit();
}

function step(app, dir) {
  const { doc } = app;
  // 그리는 중이거나 변형 중이면 그 작업만 물린다.
  if (app.session) {
    app.session.cancel();
    return;
  }
  const tool = app.tools[app.sub.kind];
  if (tool.busy) {
    tool.cancel();
    return;
  }
  app.stop();
  const label = dir < 0 ? doc.undo() : doc.redo();
  if (label) app.toast(`${dir < 0 ? '실행 취소' : '다시 실행'}: ${label}`);
  else app.toast(dir < 0 ? '더 되돌릴 작업이 없습니다.' : '다시 실행할 작업이 없습니다.');
}

export function editCommands(app) {
  const hasSel = () => app.doc.state.sel;
  return [
    { id: 'undo', label: '실행 취소', icon: 'undo', key: 'Ctrl+KeyZ', session: 'keep', repeat: true, enabled: () => app.doc.canUndo || app.session, run: () => step(app, -1) },
    { id: 'redo', label: '다시 실행', icon: 'redo', key: ['Ctrl+KeyY', 'Ctrl+Shift+KeyZ'], session: 'keep', repeat: true, enabled: () => app.doc.canRedo, run: () => step(app, 1) },
    {
      id: 'cut', label: '잘라내기', icon: 'cut', key: 'Ctrl+KeyX',
      run: () => {
        const layers = collect(app);
        if (!layers) return;
        store(app, layers);
        app.doc.commit('잘라내기', erased(app), { picked: app.doc.picked });
      },
    },
    {
      id: 'copy', label: '복사', icon: 'copy', key: 'Ctrl+KeyC',
      run: () => {
        const layers = collect(app);
        if (!layers) return;
        store(app, layers);
        app.toast('복사했습니다.');
      },
    },
    {
      id: 'copy-merged', label: '표시된 그림 모두 복사', key: 'Ctrl+Shift+KeyC',
      run: () => {
        const { state, frame } = app.doc;
        const px = renderFrame(state, frame, { skipPaper: true });
        const all = makeCel(0, 0, state.w, state.h, px);
        const cel = state.sel ? cutCel(all, state.sel).float : trimCel(all);
        if (!cel?.w) {
          app.toast('복사할 그림이 없습니다.');
          return;
        }
        store(app, [{ name: null, cel }]);
        app.toast('보이는 그림을 한 장으로 복사했습니다.');
      },
    },
    { id: 'paste', label: '붙여넣기', icon: 'paste', key: 'Ctrl+KeyV', native: 'Ctrl+KeyV', run: () => app.pasteFromMenu() },
    { id: 'paste-into', label: '편집 레이어에 붙여넣기', key: 'Ctrl+Shift+KeyV', run: () => pasteInto(app) },
    { id: 'clear', label: '지우기', icon: 'clear', key: ['Delete', 'Backspace'], run: () => app.doc.commit('지우기', erased(app), { picked: app.doc.picked }) },
    { id: 'clear-outside', label: '선택 범위 이외 지우기', icon: 'clear-outside', key: 'Shift+Delete', enabled: hasSel, run: () => app.doc.commit('선택 범위 이외 지우기', erased(app, true), { picked: app.doc.picked }) },
    {
      id: 'copy-paste', label: '복사 + 붙여넣기', icon: 'copy', run: () => {
        const layers = collect(app);
        if (!layers) return;
        store(app, layers);
        pasteLayers(app);
      },
    },
    {
      id: 'cut-paste', label: '잘라내기 + 붙여넣기', icon: 'cut-paste', run: () => {
        const layers = collect(app);
        if (!layers) return;
        store(app, layers);
        app.doc.commit('잘라내기', erased(app), { picked: app.doc.picked });
        pasteLayers(app);
      },
    },
    { id: 'fill', label: '채우기', icon: 'fill', key: 'Alt+Delete', run: () => fillAll(app) },
    { id: 'invert-colors', label: '색 반전', key: 'Ctrl+KeyI', run: () => {
      const { doc } = app;
      const targets = editableTargets(app);
      if (targets) doc.commit('색 반전', filterCels(doc.state, new Set(targets.map((l) => l.id)), doc.frame, invertColors), { picked: doc.picked });
    } },
    { id: 'transform', label: '확대/축소/회전', icon: 'transform', key: ['Ctrl+KeyT', 'Ctrl+Alt+KeyT'], run: () => app.startSession(TransformSession.open(app)) },
    { id: 'flip-layer-h', label: '좌우 반전', note: '레이어의 그림', icon: 'flip-h', key: 'Shift+KeyH', run: () => flipLayer(app, true) },
    { id: 'flip-layer-v', label: '상하 반전', note: '레이어의 그림', icon: 'flip-v', key: 'Shift+KeyV', run: () => flipLayer(app, false) },
    { id: 'crop-selection', label: '선택 범위에 맞춰 캔버스 자르기', icon: 'crop', enabled: hasSel, run: () => cropTo(app, app.doc.state.sel.bounds, '캔버스 자르기') },
    {
      id: 'crop-content', label: '그림이 있는 곳에 맞춰 자르기', run: () => {
        const box = drawnBounds(app.doc.state);
        if (box) cropTo(app, box, '그림에 맞춰 자르기');
        else app.toast('그림이 없어 자를 범위를 찾지 못했습니다.');
      },
    },
    { id: 'canvas-flip-h', label: '캔버스 좌우 반전', icon: 'flip-h', run: () => turnCanvas(app, '캔버스 좌우 반전', (s) => flipCanvas(s, true)) },
    { id: 'canvas-flip-v', label: '캔버스 상하 반전', icon: 'flip-v', run: () => turnCanvas(app, '캔버스 상하 반전', (s) => flipCanvas(s, false)) },
    { id: 'canvas-rotate-r', label: '캔버스 오른쪽으로 90° 회전', icon: 'redo', run: () => turnCanvas(app, '캔버스 회전', (s) => rotateCanvas(s, 1)) },
    { id: 'canvas-rotate-l', label: '캔버스 왼쪽으로 90° 회전', icon: 'undo', run: () => turnCanvas(app, '캔버스 회전', (s) => rotateCanvas(s, 3)) },
    { id: 'canvas-rotate-180', label: '캔버스 180° 회전', icon: 'rotate', run: () => turnCanvas(app, '캔버스 회전', (s) => rotateCanvas(s, 2)) },
  ];
}

/** 방향키: 이동·선택 도구에서는 그림을 옮기고, 나머지 도구에서는 프레임과 레이어를 옮겨 다닌다. */
export function arrowKey(app, dx, dy, far) {
  const { doc } = app;
  if (['move', 'select', 'wand'].includes(app.sub.kind)) {
    nudge(app, dx * (far ? 8 : 1), dy * (far ? 8 : 1));
    return;
  }
  if (dx) app.run(dx > 0 ? 'frame-next' : 'frame-prev');
  else app.run(dy > 0 ? 'layer-below' : 'layer-above');
}

export const currentPixels = (app) => celPixels(celAt(findLayer(app.doc.state, app.doc.layerId)?.layer, app.doc.frame), app.doc.w, app.doc.h);
