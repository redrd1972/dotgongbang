// 문서 상태. 한 번 만든 상태는 고치지 않고 새로 만든다(바뀌지 않은 부분은 공유).
// 덕분에 실행 취소는 이전 상태로 되돌리는 것만으로 끝난다.
//
// state = { w, h, fps, frames:[{id, ms}], layers:[...], tags:[...], sel }
// layers 는 아래 → 위 순서. 폴더는 children 을 가진다.
// 래스터 레이어의 cels[f] 는 f번째 프레임에 보이는 셀이며, 같은 객체가
// 여러 프레임에 들어 있으면 "연결된 셀"이다. fixed 레이어는 셀이 하나뿐이고
// 모든 프레임에 똑같이 보인다.

import { uid, rect, rectEmpty } from './util.js';

let celVersion = 1;

export function makeCel(x, y, w, h, px) {
  return { uid: celVersion++, x, y, w, h, px };
}

export const blankCel = () => makeCel(0, 0, 0, 0, new Uint32Array(0));

/** 내용은 같지만 연결되지 않은 새 셀. 픽셀 버퍼는 고치지 않으므로 공유해도 된다. */
export const cloneCel = (cel) => (cel ? makeCel(cel.x, cel.y, cel.w, cel.h, cel.px) : null);

export function createLayer(props = {}) {
  return {
    id: uid('L'),
    type: 'raster',
    name: '레이어 1',
    visible: true,
    locked: false,
    lockAlpha: false,
    clip: false,
    reference: false,
    draft: false,
    opacity: 100,
    blend: 'normal',
    label: 0,
    fixed: false,
    outline: null,
    tint: null,
    cels: [null],
    ...props,
  };
}

export function createFolder(props = {}) {
  return {
    id: uid('L'),
    type: 'folder',
    name: '폴더 1',
    visible: true,
    locked: false,
    clip: false,
    reference: false,
    draft: false,
    opacity: 100,
    blend: 'pass',
    label: 0,
    outline: null,
    tint: null,
    open: true,
    children: [],
    ...props,
  };
}

export function createPaper(color = 0xffffffff) {
  return {
    id: uid('L'),
    type: 'paper',
    name: '용지',
    visible: true,
    locked: false,
    clip: false,
    opacity: 100,
    blend: 'normal',
    label: 0,
    color,
  };
}

export const createFrame = (ms) => ({ id: uid('F'), ms });

export function createState({ w, h, frames = 1, fps = 12, paper = 0xffffffff }) {
  const ms = Math.round(1000 / fps);
  const layers = [];
  if (paper !== null) layers.push(createPaper(paper));
  layers.push(createLayer({ name: '레이어 1', cels: new Array(frames).fill(null) }));
  return {
    w,
    h,
    fps,
    frames: Array.from({ length: frames }, () => createFrame(ms)),
    layers,
    tags: [],
    sel: null,
  };
}

// ── 레이어 트리 탐색·수정 ────────────────────────────────────────

/** 아래 → 위 순서로 모든 레이어를 돈다(폴더는 안쪽을 먼저). */
export function* iterLayers(layers, parent = null, depth = 0) {
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    if (layer.children) yield* iterLayers(layer.children, layer, depth + 1);
    yield { layer, parent, index: i, depth, siblings: layers };
  }
}

export function findLayer(state, id) {
  for (const entry of iterLayers(state.layers)) if (entry.layer.id === id) return entry;
  return null;
}

/** 화면에 보이는 순서(위 → 아래)로 편다. openOnly면 닫힌 폴더 속은 뺀다. */
export function flattenLayers(layers, openOnly = false, depth = 0, parent = null, out = []) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    out.push({ layer, depth, parent, index: i });
    if (layer.children && (!openOnly || layer.open)) flattenLayers(layer.children, openOnly, depth + 1, layer, out);
  }
  return out;
}

/** fn이 같은 레이어를 돌려주면 그대로 두고, null이면 지우고, 배열이면 여러 개로 바꾼다. */
export function mapTree(layers, fn) {
  let changed = false;
  const out = [];
  for (const layer of layers) {
    let next = fn(layer);
    if (next === null) {
      changed = true;
      continue;
    }
    if (Array.isArray(next)) {
      changed = true;
      out.push(...next);
      continue;
    }
    if (next.children) {
      const kids = mapTree(next.children, fn);
      if (kids !== next.children) next = { ...next, children: kids };
    }
    if (next !== layer) changed = true;
    out.push(next);
  }
  return changed ? out : layers;
}

export const mapLayers = (state, fn) => {
  const layers = mapTree(state.layers, fn);
  return layers === state.layers ? state : { ...state, layers };
};

export function updateLayer(state, id, patch) {
  return mapLayers(state, (layer) => {
    if (layer.id !== id) return layer;
    const next = typeof patch === 'function' ? patch(layer) : { ...layer, ...patch };
    return next;
  });
}

export function insertLayers(state, parentId, index, layers) {
  const put = (list) => {
    const out = list.slice();
    out.splice(Math.max(0, Math.min(index, out.length)), 0, ...layers);
    return out;
  };
  if (!parentId) return { ...state, layers: put(state.layers) };
  return updateLayer(state, parentId, (folder) => ({ ...folder, children: put(folder.children) }));
}

export function removeLayers(state, ids) {
  return mapLayers(state, (layer) => (ids.has(layer.id) ? null : layer));
}

export function isInside(state, id, ancestorId) {
  const found = findLayer(state, ancestorId);
  if (!found?.layer.children) return false;
  for (const { layer } of iterLayers(found.layer.children)) if (layer.id === id) return true;
  return false;
}

/** 부모 폴더까지 모두 켜져 있어야 보이는 레이어다. */
export function isShown(state, id) {
  const visit = (layers) => {
    for (const layer of layers) {
      if (layer.id === id) return layer.visible;
      if (layer.children) {
        const found = visit(layer.children);
        if (found !== null) return found && layer.visible;
      }
    }
    return null;
  };
  return visit(state.layers) === true;
}

export function isLocked(state, id) {
  const visit = (layers) => {
    for (const layer of layers) {
      if (layer.id === id) return layer.locked;
      if (layer.children) {
        const found = visit(layer.children);
        if (found !== null) return found || layer.locked;
      }
    }
    return null;
  };
  return visit(state.layers) === true;
}

/** '레이어 1', '레이어 2' … 가운데 아직 쓰지 않은 이름 */
export function nextName(state, base) {
  let max = 0;
  for (const { layer } of iterLayers(state.layers)) {
    const m = layer.name.match(new RegExp(`^${base} (\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${base} ${max + 1}`;
}

// ── 셀 ───────────────────────────────────────────────────────────

export function celAt(layer, frame) {
  if (!layer || layer.type !== 'raster') return null;
  return (layer.fixed ? layer.cels[0] : layer.cels[frame]) ?? null;
}

/** frame의 셀을 바꾼다. 연결된 셀이면 연결된 모든 프레임이 함께 바뀐다. */
export function withCel(layer, frame, cel) {
  const f = layer.fixed ? 0 : frame;
  const old = layer.cels[f] ?? null;
  const cels = layer.cels.map((c, i) => (i === f || (old && c === old) ? cel : c));
  return { ...layer, cels };
}

/** 모든 셀에 fn을 적용한다. 연결된 셀은 연결된 채로 남는다. */
export function mapCels(state, fn, filter = null) {
  const done = new Map();
  const conv = (cel, layer) => {
    if (!cel) return cel;
    if (!done.has(cel)) done.set(cel, fn(cel, layer));
    return done.get(cel);
  };
  return mapLayers(state, (layer) => {
    if (layer.type !== 'raster' || (filter && !filter(layer))) return layer;
    return { ...layer, cels: layer.cels.map((c) => conv(c, layer)) };
  });
}

export function contentBounds(px, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let left = -1;
    for (let x = 0; x < w; x++) {
      if (px[row + x] >>> 24) {
        left = x;
        break;
      }
    }
    if (left < 0) continue;
    let right = left;
    for (let x = w - 1; x > left; x--) {
      if (px[row + x] >>> 24) {
        right = x;
        break;
      }
    }
    if (left < x0) x0 = left;
    if (right + 1 > x1) x1 = right + 1;
    if (y < y0) y0 = y;
    y1 = y + 1;
  }
  return x1 > x0 ? rect(x0, y0, x1, y1) : null;
}

/** 캔버스 크기의 새 버퍼로 옮긴다(캔버스 밖은 잘린다). */
export function celPixels(cel, w, h) {
  const out = new Uint32Array(w * h);
  if (!cel || !cel.w) return out;
  const x0 = Math.max(0, cel.x);
  const x1 = Math.min(w, cel.x + cel.w);
  if (x1 <= x0) return out;
  for (let y = Math.max(0, cel.y); y < Math.min(h, cel.y + cel.h); y++) {
    const s = (y - cel.y) * cel.w + (x0 - cel.x);
    out.set(cel.px.subarray(s, s + (x1 - x0)), y * w + x0);
  }
  return out;
}

/** 캔버스 전체를 덮는, 그 자리에서 고쳐도 되는 복사본. 캔버스 밖 내용도 지킨다. */
export function expandCel(cel, w, h) {
  let x0 = 0;
  let y0 = 0;
  let x1 = w;
  let y1 = h;
  if (cel?.w) {
    x0 = Math.min(0, cel.x);
    y0 = Math.min(0, cel.y);
    x1 = Math.max(w, cel.x + cel.w);
    y1 = Math.max(h, cel.y + cel.h);
  }
  const cw = x1 - x0;
  const ch = y1 - y0;
  const px = new Uint32Array(cw * ch);
  if (cel?.w) {
    for (let y = 0; y < cel.h; y++) {
      px.set(cel.px.subarray(y * cel.w, (y + 1) * cel.w), (y + cel.y - y0) * cw + (cel.x - x0));
    }
  }
  return makeCel(x0, y0, cw, ch, px);
}

/** 빈 가장자리를 잘라 메모리와 파일 크기를 줄인다. */
export function trimCel(cel) {
  if (!cel || !cel.w) return cel ?? null;
  const b = contentBounds(cel.px, cel.w, cel.h);
  if (!b) return blankCel();
  if (b.x0 === 0 && b.y0 === 0 && b.x1 === cel.w && b.y1 === cel.h) {
    return makeCel(cel.x, cel.y, cel.w, cel.h, cel.px.slice());
  }
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const px = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const s = (y + b.y0) * cel.w + b.x0;
    px.set(cel.px.subarray(s, s + w), y * w);
  }
  return makeCel(cel.x + b.x0, cel.y + b.y0, w, h, px);
}

export const celFromCanvas = (px, w, h) => trimCel({ x: 0, y: 0, w, h, px });

export const celRect = (cel) => (cel?.w ? rect(cel.x, cel.y, cel.x + cel.w, cel.y + cel.h) : null);

export function celPixel(cel, x, y) {
  if (!cel || x < cel.x || y < cel.y || x >= cel.x + cel.w || y >= cel.y + cel.h) return 0;
  return cel.px[(y - cel.y) * cel.w + (x - cel.x)];
}

/** 이 상태가 참조하는 서로 다른 셀 전부 */
export function collectCels(state) {
  const set = new Set();
  for (const { layer } of iterLayers(state.layers)) if (layer.cels) for (const c of layer.cels) if (c) set.add(c);
  return set;
}

export const isCelEmpty = (cel) => !cel || rectEmpty(celRect(cel) ?? rect(0, 0, 0, 0));
