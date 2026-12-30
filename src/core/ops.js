// 레이어·프레임·셀·캔버스 조작. 모두 "상태를 받아 새 상태를 돌려주는" 함수다.

import { uid, rect } from './util.js';
import { composite } from './blend.js';
import { renderLayer, renderFrame, frameSignature } from './compositor.js';
import {
  blankCel, celAt, celFromCanvas, celPixels, cloneCel, createFolder, createFrame, createLayer, findLayer,
  flattenLayers, insertLayers, isInside, iterLayers, makeCel, mapCels, mapLayers, nextName, removeLayers, trimCel,
  updateLayer,
} from './state.js';
import { flipCelInCanvas, rotateCelInCanvas, scaleCelInCanvas } from './transform.js';
import { shiftSelection } from './selection.js';

// ── 레이어 ───────────────────────────────────────────────────────

/** 기준 레이어 바로 위(폴더가 열려 있으면 폴더 안 맨 위)에 넣는다. */
export function addAbove(state, targetId, layers) {
  const found = targetId ? findLayer(state, targetId) : null;
  if (!found) return insertLayers(state, null, state.layers.length, layers);
  if (found.layer.type === 'folder' && found.layer.open) {
    return insertLayers(state, found.layer.id, found.layer.children.length, layers);
  }
  return insertLayers(state, found.parent?.id ?? null, found.index + 1, layers);
}

export function addRasterLayer(state, targetId, props = {}) {
  const layer = createLayer({ name: nextName(state, '레이어'), cels: new Array(state.frames.length).fill(null), ...props });
  return { state: addAbove(state, targetId, [layer]), id: layer.id };
}

export function addFolder(state, targetId) {
  const folder = createFolder({ name: nextName(state, '폴더') });
  return { state: addAbove(state, targetId, [folder]), id: folder.id };
}

/** 폴더와 함께 골라진 자식은 빼고, 위에 있는 것만 남긴다. */
export function topmostIds(state, ids) {
  return [...ids].filter((id) => ![...ids].some((other) => other !== id && isInside(state, id, other)));
}

export function groupLayers(state, ids) {
  const picked = topmostIds(state, ids);
  const order = flattenLayers(state.layers).filter((e) => picked.includes(e.layer.id) && e.layer.type !== 'paper');
  if (!order.length) return null;
  const top = order[0];
  const folder = createFolder({ name: nextName(state, '폴더'), children: order.map((e) => e.layer).reverse() });
  const picks = new Set(order.map((e) => e.layer.id));
  const siblings = (top.parent ? top.parent.children : state.layers).filter((l) => !picks.has(l.id) || l === top.layer);
  const at = siblings.indexOf(top.layer);
  const next = insertLayers(removeLayers(state, picks), top.parent?.id ?? null, at, [folder]);
  return { state: next, id: folder.id };
}

export function ungroupFolder(state, id) {
  const found = findLayer(state, id);
  if (found?.layer.type !== 'folder') return null;
  const kids = found.layer.children;
  const next = mapLayers(state, (layer) => (layer.id === id ? kids : layer));
  return { state: next, id: kids[kids.length - 1]?.id ?? null };
}

function copyTree(layer, suffix) {
  const next = { ...layer, id: uid('L'), name: layer.name + suffix };
  if (layer.children) next.children = layer.children.map((c) => copyTree(c, ''));
  if (layer.cels) {
    const done = new Map();
    next.cels = layer.cels.map((c) => {
      if (!c) return null;
      if (!done.has(c)) done.set(c, cloneCel(c));
      return done.get(c);
    });
  }
  return next;
}

export function duplicateLayers(state, ids) {
  let next = state;
  let last = null;
  const picked = topmostIds(state, ids);
  for (const { layer } of flattenLayers(state.layers).reverse()) {
    if (!picked.includes(layer.id) || layer.type === 'paper') continue;
    const copy = copyTree(layer, ' 복사');
    const at = findLayer(next, layer.id);
    next = insertLayers(next, at.parent?.id ?? null, at.index + 1, [copy]);
    last = copy.id;
  }
  return last ? { state: next, id: last } : null;
}

/** 지운 뒤 새로 고를 레이어까지 정해 준다. 그릴 레이어가 하나도 안 남으면 null. */
export function deleteLayers(state, ids) {
  const flat = flattenLayers(state.layers);
  const gone = (e) => ids.has(e.layer.id) || [...ids].some((id) => isInside(state, e.layer.id, id));
  const left = flat.filter((e) => !gone(e));
  if (!left.some((e) => e.layer.type === 'raster')) return null;
  const firstGone = flat.findIndex(gone);
  const pick =
    flat.slice(firstGone).find((e) => !gone(e) && e.layer.type !== 'paper') ??
    flat.slice(0, firstGone).reverse().find((e) => !gone(e) && e.layer.type !== 'paper') ??
    left[0];
  return { state: removeLayers(state, ids), id: pick.layer.id };
}

/** ids를 (parentId 폴더의) index 자리로 옮긴다. 용지는 항상 맨 아래에 둔다. */
export function moveLayers(state, ids, parentId, index) {
  const picked = topmostIds(state, ids);
  if (parentId && picked.some((id) => id === parentId || isInside(state, parentId, id))) return null;
  const order = flattenLayers(state.layers).filter((e) => picked.includes(e.layer.id) && e.layer.type !== 'paper');
  if (!order.length) return null;
  const moving = order.map((e) => e.layer).reverse();
  const set = new Set(moving.map((l) => l.id));
  const siblings = parentId ? findLayer(state, parentId).layer.children : state.layers;
  let at = index - siblings.slice(0, index).filter((l) => set.has(l.id)).length;
  if (!parentId && state.layers[0]?.type === 'paper') at = Math.max(1, at);
  const next = insertLayers(removeLayers(state, set), parentId, at, moving);
  return next;
}

/** 이웃한 레이어와 자리를 바꾼다. dir: +1 위로, −1 아래로 */
export function nudgeLayer(state, id, dir) {
  const found = findLayer(state, id);
  if (!found || found.layer.type === 'paper') return null;
  const target = found.index + dir;
  if (target < 0 || target >= found.siblings.length || found.siblings[target].type === 'paper') return null;
  return moveLayers(state, new Set([id]), found.parent?.id ?? null, dir > 0 ? found.index + 2 : target);
}

/** 효과·폴더를 모두 픽셀로 구운 셀 목록. 같은 그림의 프레임은 셀을 연결한다. */
function bakeCels(state, layer) {
  if (layer.type === 'raster' && !layer.outline?.on && !layer.tint?.on) {
    return layer.fixed ? new Array(state.frames.length).fill(layer.cels[0] ?? null) : layer.cels.slice();
  }
  const cache = new Map();
  return state.frames.map((_, f) => {
    const key = frameSignature(state, f, [layer]);
    if (!cache.has(key)) {
      const cel = celFromCanvas(renderLayer(state, layer, f), state.w, state.h);
      cache.set(key, cel?.w ? cel : null);
    }
    return cache.get(key);
  });
}

function bakeOpacity(cel, opacity) {
  if (!cel || !cel.w || opacity >= 100) return cel;
  const px = new Uint32Array(cel.px.length);
  composite(px, cel.w, rect(0, 0, cel.w, cel.h), { px: cel.px, x: 0, y: 0, w: cel.w, h: cel.h }, opacity);
  return makeCel(cel.x, cel.y, cel.w, cel.h, px);
}

/** 위 레이어를 바로 아래 레이어에 합친다. */
export function mergeDown(state, id) {
  const found = findLayer(state, id);
  if (!found || found.index === 0 || found.layer.type === 'paper') return null;
  const upper = found.layer;
  const lower = found.siblings[found.index - 1];
  if (lower.type === 'paper') return null;
  const up = bakeCels(state, upper);
  const low = bakeCels(state, lower);
  const cache = new Map();
  const cels = up.map((u, f) => {
    const l = low[f];
    const key = `${u?.uid ?? '-'}/${l?.uid ?? '-'}`;
    if (cache.has(key)) return cache.get(key);
    let cel = null;
    if (u || l) {
      const px = celPixels(bakeOpacity(l, lower.opacity), state.w, state.h);
      if (u) composite(px, state.w, rect(0, 0, state.w, state.h), u, upper.opacity, upper.blend === 'pass' ? 'normal' : upper.blend, upper.clip);
      cel = celFromCanvas(px, state.w, state.h);
    }
    cache.set(key, cel);
    return cel;
  });
  const fixed = Boolean((upper.fixed ?? false) && (lower.fixed ?? false));
  const merged = createLayer({
    ...(lower.type === 'raster' ? lower : { name: lower.name, visible: lower.visible, clip: lower.clip, label: lower.label }),
    id: lower.id,
    type: 'raster',
    opacity: 100,
    blend: lower.blend === 'pass' ? 'normal' : lower.blend,
    outline: null,
    tint: null,
    fixed,
    cels: fixed ? [cels[0]] : cels,
  });
  delete merged.children;
  const next = mapLayers(state, (layer) => (layer.id === upper.id ? null : layer.id === lower.id ? merged : layer));
  return { state: next, id: lower.id };
}

function flattenedCels(state, opts) {
  const cache = new Map();
  return state.frames.map((_, f) => {
    const key = frameSignature(state, f);
    if (!cache.has(key)) cache.set(key, celFromCanvas(renderFrame(state, f, opts), state.w, state.h));
    return cache.get(key);
  });
}

/** 보이는 레이어만 하나로 합친다. 숨긴 레이어와 용지는 남는다. */
export function mergeVisible(state) {
  const targets = state.layers.filter((l) => l.visible && l.type !== 'paper');
  if (!targets.length) return null;
  const cels = flattenedCels(state, { skipPaper: true });
  const layer = createLayer({ name: targets[targets.length - 1].name, cels });
  const at = state.layers.indexOf(targets[targets.length - 1]);
  const layers = state.layers.slice();
  layers.splice(at + 1, 0, layer);
  return { state: { ...state, layers: layers.filter((l) => !targets.includes(l)) }, id: layer.id };
}

/** 화상 통합: 용지까지 포함해 한 장으로 만든다. */
export function flattenImage(state) {
  const layer = createLayer({ name: '레이어 1', cels: flattenedCels(state, {}) });
  return { state: { ...state, layers: [layer] }, id: layer.id };
}

/** 폴더를 한 장의 래스터 레이어로 바꾼다(효과도 굽는다). */
export function rasterizeLayer(state, id) {
  const found = findLayer(state, id);
  if (!found || found.layer.type === 'paper') return null;
  const { layer } = found;
  const cels = bakeCels(state, layer);
  const next = createLayer({
    name: layer.name,
    visible: layer.visible,
    opacity: layer.opacity,
    clip: layer.clip,
    label: layer.label,
    blend: layer.blend === 'pass' ? 'normal' : layer.blend,
    fixed: Boolean(layer.fixed),
    cels: layer.fixed ? [cels[0]] : cels,
  });
  return { state: mapLayers(state, (l) => (l.id === id ? next : l)), id: next.id };
}

/** 모든 프레임에 고정 ↔ 프레임별로 그리기 */
export function setLayerFixed(state, id, fixed, frame) {
  return updateLayer(state, id, (layer) => {
    if (layer.type !== 'raster' || layer.fixed === fixed) return layer;
    if (fixed) return { ...layer, fixed, cels: [layer.cels[frame] ?? layer.cels.find(Boolean) ?? null] };
    return { ...layer, fixed, cels: new Array(state.frames.length).fill(layer.cels[0] ?? null) };
  });
}

// ── 프레임 ───────────────────────────────────────────────────────

const eachFrameLayer = (state, fn) =>
  mapLayers(state, (layer) => (layer.type === 'raster' && !layer.fixed ? { ...layer, cels: fn(layer.cels, layer) } : layer));

/**
 * at 자리에 새 프레임을 넣는다.
 * mode: 'copy'(source 프레임을 복사) · 'link'(source와 셀 연결) · 'empty'(빈 프레임)
 */
export function insertFrame(state, at, source, mode = 'copy') {
  const ms = state.frames[source]?.ms ?? Math.round(1000 / state.fps);
  const frames = state.frames.slice();
  frames.splice(at, 0, createFrame(ms));
  const next = eachFrameLayer(state, (cels) => {
    const out = cels.slice();
    const src = cels[source] ?? null;
    out.splice(at, 0, mode === 'empty' ? null : mode === 'link' ? src : cloneCel(src));
    return out;
  });
  const tags = state.tags.map((t) => {
    if (source >= t.from && source <= t.to) return { ...t, to: t.to + 1 };
    return at <= t.from ? { ...t, from: t.from + 1, to: t.to + 1 } : t;
  });
  return { ...next, frames, tags };
}

export function deleteFrames(state, from, to) {
  const n = to - from + 1;
  if (n >= state.frames.length) return null;
  const cut = (list) => list.filter((_, i) => i < from || i > to);
  const next = eachFrameLayer(state, cut);
  const tags = [];
  for (const t of state.tags) {
    const before = Math.max(0, Math.min(to + 1, t.from) - from);
    const overlap = Math.max(0, Math.min(to, t.to) - Math.max(from, t.from) + 1);
    const len = t.to - t.from + 1 - overlap;
    if (len <= 0) continue;
    const start = t.from - (t.from > from ? before : 0);
    tags.push({ ...t, from: start, to: start + len - 1 });
  }
  return { ...next, frames: cut(state.frames), tags };
}

export function duplicateFrames(state, from, to) {
  const n = to - from + 1;
  const frames = state.frames.slice();
  frames.splice(to + 1, 0, ...state.frames.slice(from, to + 1).map((f) => createFrame(f.ms)));
  const next = eachFrameLayer(state, (cels) => {
    const done = new Map();
    const copies = cels.slice(from, to + 1).map((c) => {
      if (!c) return null;
      if (!done.has(c)) done.set(c, cloneCel(c));
      return done.get(c);
    });
    const out = cels.slice();
    out.splice(to + 1, 0, ...copies);
    return out;
  });
  const tags = state.tags.map((t) => {
    if (t.from > to) return { ...t, from: t.from + n, to: t.to + n };
    return t.to > to || (from >= t.from && to <= t.to) ? { ...t, to: t.to + n } : t;
  });
  return { ...next, frames, tags };
}

/** from..to 프레임을 dest 앞으로 옮긴다. */
export function moveFrames(state, from, to, dest) {
  if (dest >= from && dest <= to + 1) return null;
  const n = to - from + 1;
  const at = dest > to ? dest - n : dest;
  const shift = (list) => {
    const out = list.slice();
    const cut = out.splice(from, n);
    out.splice(at, 0, ...cut);
    return out;
  };
  return { state: { ...eachFrameLayer(state, shift), frames: shift(state.frames) }, at };
}

export function reverseFrames(state, from, to) {
  const flip = (list) => [...list.slice(0, from), ...list.slice(from, to + 1).reverse(), ...list.slice(to + 1)];
  return { ...eachFrameLayer(state, flip), frames: flip(state.frames) };
}

export function setFrameDuration(state, from, to, ms) {
  return { ...state, frames: state.frames.map((f, i) => (i >= from && i <= to ? { ...f, ms } : f)) };
}

export function setFps(state, fps) {
  const ms = Math.round(1000 / fps);
  return { ...state, fps, frames: state.frames.map((f) => ({ ...f, ms })) };
}

// ── 셀 ───────────────────────────────────────────────────────────

export function linkCels(state, layerId, from, to) {
  return updateLayer(state, layerId, (layer) => {
    if (layer.type !== 'raster' || layer.fixed) return layer;
    const src = layer.cels.slice(from, to + 1).find(Boolean) ?? null;
    return { ...layer, cels: layer.cels.map((c, i) => (i >= from && i <= to ? src : c)) };
  });
}

export function unlinkCels(state, layerId, from, to) {
  return updateLayer(state, layerId, (layer) => {
    if (layer.type !== 'raster' || layer.fixed) return layer;
    return { ...layer, cels: layer.cels.map((c, i) => (i >= from && i <= to ? cloneCel(c) : c)) };
  });
}

export function clearCels(state, layerId, from, to) {
  return updateLayer(state, layerId, (layer) => {
    if (layer.type !== 'raster') return layer;
    if (layer.fixed) return { ...layer, cels: [null] };
    return { ...layer, cels: layer.cels.map((c, i) => (i >= from && i <= to ? null : c)) };
  });
}

/** 셀 하나를 다른 칸으로 옮기거나 복사한다. */
export function moveCel(state, fromLayer, fromFrame, toLayer, toFrame, copy) {
  if (fromLayer === toLayer && fromFrame === toFrame) return null;
  const src = findLayer(state, fromLayer)?.layer;
  const dst = findLayer(state, toLayer)?.layer;
  if (src?.type !== 'raster' || dst?.type !== 'raster' || src.fixed || dst.fixed) return null;
  const cel = celAt(src, fromFrame);
  if (!cel) return null;
  let next = state;
  if (!copy) {
    next = updateLayer(next, fromLayer, (l) => ({ ...l, cels: l.cels.map((c, i) => (i === fromFrame ? null : c)) }));
  }
  return updateLayer(next, toLayer, (l) => ({
    ...l,
    cels: l.cels.map((c, i) => (i === toFrame ? (copy ? cloneCel(cel) : cel) : c)),
  }));
}

// ── 태그 ─────────────────────────────────────────────────────────

export const TAG_COLORS = ['#e2705f', '#e0a64b', '#7fb069', '#4fa3b8', '#6c86d8', '#a77bd0', '#d678a8'];

export function addTag(state, from, to, name) {
  const color = TAG_COLORS[state.tags.length % TAG_COLORS.length];
  const tag = { id: uid('T'), name, from, to, color, dir: 'forward' };
  return { state: { ...state, tags: [...state.tags, tag] }, id: tag.id };
}

// ── 캔버스 ───────────────────────────────────────────────────────

export function resizeCanvas(state, w, h, dx, dy) {
  const next = mapCels(state, (c) => (c.w ? makeCel(c.x + dx, c.y + dy, c.w, c.h, c.px) : c));
  const sel = state.sel ? shiftSelection(state.sel, dx, dy, w, h) : null;
  return { ...next, w, h, sel };
}

export function scaleImage(state, w, h, smooth) {
  const next = mapCels(state, (c) => scaleCelInCanvas(c, state.w, state.h, w, h, smooth));
  return { ...next, w, h, sel: null };
}

export function flipCanvas(state, horizontal) {
  const next = mapCels(state, (c) => flipCelInCanvas(c, state.w, state.h, horizontal));
  return { ...next, sel: null };
}

export function rotateCanvas(state, quarter) {
  const next = mapCels(state, (c) => rotateCelInCanvas(c, state.w, state.h, quarter));
  const swap = quarter % 2 !== 0;
  return { ...next, w: swap ? state.h : state.w, h: swap ? state.w : state.h, sel: null };
}

/** 모든 프레임에서 그림이 있는 범위(용지 제외) */
export function drawnBounds(state) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { layer } of iterLayers(state.layers)) {
    if (!layer.cels) continue;
    for (const c of layer.cels) {
      const t = c?.w ? trimCel(c) : null;
      if (!t?.w) continue;
      x0 = Math.min(x0, t.x);
      y0 = Math.min(y0, t.y);
      x1 = Math.max(x1, t.x + t.w);
      y1 = Math.max(y1, t.y + t.h);
    }
  }
  return x1 > x0 ? rect(x0, y0, x1, y1) : null;
}

export { blankCel };

// ── 셀의 일부를 떼어 내고 다시 얹기 (이동·변형·붙여넣기) ──────────────

/** 선택 범위 안쪽을 떼어 낸다. rest는 남은 그림, float는 떼어 낸 조각이다. */
export function cutCel(cel, sel) {
  if (!cel?.w) return { rest: cel ?? null, float: null };
  const { x0, y0, x1, y1 } = sel.bounds;
  const w = x1 - x0;
  const h = y1 - y0;
  const rest = makeCel(cel.x, cel.y, cel.w, cel.h, cel.px.slice());
  const float = makeCel(x0, y0, w, h, new Uint32Array(w * h));
  let any = false;
  for (let y = Math.max(y0, cel.y); y < Math.min(y1, cel.y + cel.h); y++) {
    for (let x = Math.max(x0, cel.x); x < Math.min(x1, cel.x + cel.w); x++) {
      if (!sel.mask[y * sel.w + x]) continue;
      const i = (y - cel.y) * cel.w + (x - cel.x);
      const c = rest.px[i];
      if (!(c >>> 24)) continue;
      float.px[(y - y0) * w + (x - x0)] = c;
      rest.px[i] = 0;
      any = true;
    }
  }
  return any ? { rest, float: trimCel(float) } : { rest: cel, float: null };
}

/** 셀 위에 다른 셀을 얹은 새 셀. 캔버스 밖 내용도 지킨다. */
export function stackCels(bottom, top) {
  if (!top?.w) return bottom ?? null;
  if (!bottom?.w) return top;
  const x0 = Math.min(bottom.x, top.x);
  const y0 = Math.min(bottom.y, top.y);
  const w = Math.max(bottom.x + bottom.w, top.x + top.w) - x0;
  const h = Math.max(bottom.y + bottom.h, top.y + top.h) - y0;
  const px = new Uint32Array(w * h);
  for (let y = 0; y < bottom.h; y++) {
    px.set(bottom.px.subarray(y * bottom.w, (y + 1) * bottom.w), (y + bottom.y - y0) * w + bottom.x - x0);
  }
  composite(px, w, rect(0, 0, w, h), { px: top.px, x: top.x - x0, y: top.y - y0, w: top.w, h: top.h });
  return makeCel(x0, y0, w, h, px);
}

export const shiftCel = (cel, dx, dy) => (cel?.w ? makeCel(cel.x + dx, cel.y + dy, cel.w, cel.h, cel.px) : cel);

/** 타일 그림용 이동: 밖으로 나간 부분이 반대쪽에서 들어온다. */
export function rollCel(cel, w, h, dx, dy) {
  const src = celPixels(cel, w, h);
  const out = new Uint32Array(w * h);
  const ox = ((dx % w) + w) % w;
  const oy = ((dy % h) + h) % h;
  for (let y = 0; y < h; y++) {
    const row = ((y + oy) % h) * w;
    out.set(src.subarray(y * w, y * w + w - ox), row + ox);
    out.set(src.subarray(y * w + w - ox, (y + 1) * w), row);
  }
  return celFromCanvas(out, w, h);
}

/** 고른 레이어들 가운데 실제로 픽셀을 가진 레이어(폴더는 안쪽까지) */
export function rasterTargets(state, ids) {
  const out = [];
  const visit = (layers, on) => {
    for (const layer of layers) {
      const hit = on || ids.has(layer.id);
      if (layer.children) visit(layer.children, hit);
      else if (hit && layer.type === 'raster') out.push(layer);
    }
  };
  visit(state.layers, false);
  return out;
}
