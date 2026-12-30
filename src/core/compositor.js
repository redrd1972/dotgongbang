// 레이어 트리를 한 장의 이미지로 합친다.

import { composite, overPixel } from './blend.js';
import { rect, rectExpand, rectIntersect, rectEmpty, rectUnion } from './util.js';
import { luminance, pack } from './color.js';
import { celAt, celRect, iterLayers } from './state.js';

// 합성에 쓰는 임시 버퍼는 같은 크기끼리 돌려쓴다.
const pool = [];

function takeBuffer(size) {
  const i = pool.findIndex((b) => b.length === size);
  return i >= 0 ? pool.splice(i, 1)[0] : new Uint32Array(size);
}

function giveBuffer(buf) {
  if (pool.length < 8) pool.push(buf);
}

function clearRect(buf, w, r) {
  if (r.x0 === 0 && r.x1 === w) {
    buf.fill(0, r.y0 * w, r.y1 * w);
    return;
  }
  for (let y = r.y0; y < r.y1; y++) buf.fill(0, y * w + r.x0, y * w + r.x1);
}

const kernels = new Map();

/** 경계 효과에 쓰는 이웃 좌표. round면 모서리를 둥글게(4방향), 아니면 각지게(8방향). */
export function outlineKernel(size, round) {
  const key = size * 2 + (round ? 1 : 0);
  if (!kernels.has(key)) {
    const list = [];
    const limit = (size + 0.4) ** 2;
    for (let dy = -size; dy <= size; dy++) {
      for (let dx = -size; dx <= size; dx++) {
        if ((dx || dy) && (!round || dx * dx + dy * dy <= limit)) list.push([dx, dy]);
      }
    }
    list.sort((a, b) => a[0] ** 2 + a[1] ** 2 - (b[0] ** 2 + b[1] ** 2));
    kernels.set(key, list);
  }
  return kernels.get(key);
}

const hasEffects = (layer) => Boolean(layer.outline?.on || layer.tint?.on);

export const effectMargin = (layer) => (layer.outline?.on ? layer.outline.size : 0);

/** 레이어 컬러와 경계 효과를 입힌 픽셀을 out(폭 w)에 쓴다. */
function applyEffects(layer, src, out, w, r) {
  const { px } = src;
  const sw = src.w;
  const sh = src.h;
  const tint = layer.tint?.on ? layer.tint.color : null;
  const line = layer.outline?.on ? layer.outline : null;
  const kernel = line ? outlineKernel(line.size, line.round) : null;
  const tr = tint === null ? 0 : tint & 255;
  const tg = tint === null ? 0 : (tint >>> 8) & 255;
  const tb = tint === null ? 0 : (tint >>> 16) & 255;

  for (let y = r.y0; y < r.y1; y++) {
    const sy = y - src.y;
    for (let x = r.x0; x < r.x1; x++) {
      const sx = x - src.x;
      let c = sx >= 0 && sy >= 0 && sx < sw && sy < sh ? px[sy * sw + sx] : 0;
      const a = c >>> 24;
      if (tint !== null && a) {
        const k = luminance(c) / 255;
        c = pack(Math.round(tr + (255 - tr) * k), Math.round(tg + (255 - tg) * k), Math.round(tb + (255 - tb) * k), a);
      }
      if (kernel && a < 255) {
        for (let i = 0; i < kernel.length; i++) {
          const nx = sx + kernel[i][0];
          const ny = sy + kernel[i][1];
          if (nx >= 0 && ny >= 0 && nx < sw && ny < sh && px[ny * sw + nx] >>> 24 >= 128) {
            c = a ? overPixel(line.color, c) : line.color;
            break;
          }
        }
      }
      out[y * w + x] = c;
    }
  }
}

/** 레이어 하나(폴더 포함)를 dst에 합성한다. */
function drawLayer(ctx, layer, dst, r, opacity, mode, atop) {
  const { w, h, frame } = ctx;
  if (layer.type === 'paper') {
    const one = { px: new Uint32Array((r.x1 - r.x0) * (r.y1 - r.y0)).fill(layer.color), x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 };
    composite(dst, w, r, one, opacity, mode, atop);
    return;
  }

  if (layer.type === 'raster') {
    const cel = celAt(layer, frame);
    if (!cel || !cel.w) return;
    if (!hasEffects(layer)) {
      composite(dst, w, r, cel, opacity, mode, atop);
      return;
    }
    const tmp = takeBuffer(w * h);
    applyEffects(layer, cel, tmp, w, r);
    composite(dst, w, r, { px: tmp, x: 0, y: 0, w, h }, opacity, mode, atop);
    giveBuffer(tmp);
    return;
  }

  // 폴더: 안쪽을 따로 합친 뒤 한 장처럼 얹는다.
  const margin = effectMargin(layer);
  const inner = margin ? rectIntersect(rectExpand(r, margin), rect(0, 0, w, h)) : r;
  const group = takeBuffer(w * h);
  clearRect(group, w, inner);
  drawChildren(ctx, layer.children, group, inner);
  if (hasEffects(layer)) {
    const tmp = takeBuffer(w * h);
    applyEffects(layer, { px: group, x: 0, y: 0, w, h }, tmp, w, r);
    composite(dst, w, r, { px: tmp, x: 0, y: 0, w, h }, opacity, mode, atop);
    giveBuffer(tmp);
  } else {
    composite(dst, w, r, { px: group, x: 0, y: 0, w, h }, opacity, mode, atop);
  }
  giveBuffer(group);
}

function skipped(ctx, layer) {
  if (!layer.visible) return true;
  if (ctx.skipDraft && layer.draft) return true;
  if (ctx.skipPaper && layer.type === 'paper') return true;
  if (ctx.skipFixed && layer.fixed) return true;
  return Boolean(ctx.filter && !layer.children && !ctx.filter(layer));
}

function drawChildren(ctx, children, dst, r) {
  const { w, h } = ctx;
  for (let i = 0; i < children.length; ) {
    const base = children[i];
    let j = i + 1;
    while (j < children.length && children[j].clip) j++;
    const clipped = children.slice(i + 1, j).filter((l) => !skipped(ctx, l));
    i = j;
    if (skipped(ctx, base)) continue;

    const passes = base.type === 'folder' && base.blend === 'pass';
    if (!clipped.length) {
      if (passes && base.opacity >= 100 && !hasEffects(base)) drawChildren(ctx, base.children, dst, r);
      else drawLayer(ctx, base, dst, r, base.opacity, passes ? 'normal' : base.blend, false);
      continue;
    }

    // 아래 레이어에서 클리핑: 바탕 레이어의 모양 안에만 위 레이어들을 칠한다.
    const group = takeBuffer(w * h);
    clearRect(group, w, r);
    drawLayer(ctx, base, group, r, 100, 'normal', false);
    for (const layer of clipped) {
      drawLayer(ctx, layer, group, r, layer.opacity, layer.blend === 'pass' ? 'normal' : layer.blend, true);
    }
    composite(dst, w, r, { px: group, x: 0, y: 0, w, h }, base.opacity, passes ? 'normal' : base.blend, false);
    giveBuffer(group);
  }
}

/**
 * 한 프레임을 합성한다.
 *
 * @param {object} state
 * @param {number} frame
 * @param {object} [opts]
 * @param {Uint32Array} [opts.out]       결과를 쓸 버퍼(없으면 새로 만든다)
 * @param {object} [opts.region]         다시 그릴 영역(없으면 전체)
 * @param {Uint32Array} [opts.backdrop]  맨 아래에 깔 이미지(어니언 스킨 등)
 * @param {boolean} [opts.skipPaper]     용지 제외
 * @param {boolean} [opts.skipDraft]     밑그림 레이어 제외
 * @param {boolean} [opts.skipFixed]     모든 프레임에 고정된 레이어 제외
 * @param {(layer:object)=>boolean} [opts.filter]  그릴 레이어 고르기(폴더에는 묻지 않는다)
 */
export function renderFrame(state, frame, opts = {}) {
  const { w, h } = state;
  const out = opts.out ?? new Uint32Array(w * h);
  const full = rect(0, 0, w, h);
  const r = opts.region ? rectIntersect(opts.region, full) : full;
  if (rectEmpty(r)) return out;
  if (opts.backdrop) {
    for (let y = r.y0; y < r.y1; y++) out.set(opts.backdrop.subarray(y * w + r.x0, y * w + r.x1), y * w + r.x0);
  } else {
    clearRect(out, w, r);
  }
  drawChildren({ w, h, frame, ...opts }, state.layers, out, r);
  return out;
}

/** 레이어 하나만 효과까지 입혀 캔버스 크기로 그린다(불투명도와 합성 모드는 뺀다). */
export function renderLayer(state, layer, frame, opts = {}) {
  const { w, h } = state;
  const out = new Uint32Array(w * h);
  drawLayer({ w, h, frame, ...opts }, layer, out, rect(0, 0, w, h), 100, 'normal', false);
  return out;
}

/** 같은 그림이 나오는 프레임끼리 같은 문자열을 돌려준다. 캐시 열쇠로 쓴다. */
export function frameSignature(state, frame, layers = state.layers) {
  const parts = [state.w, state.h];
  for (const { layer, depth } of iterLayers(layers)) parts.push(lookOf(layer, depth), celAt(layer, frame)?.uid ?? '-');
  return parts.join('|');
}

/** 셀을 뺀, 겉보기에 영향을 주는 레이어 속성 */
const lookOf = (layer, depth) =>
  [
    depth,
    layer.type,
    layer.visible ? 1 : 0,
    layer.opacity,
    layer.blend,
    layer.clip ? 1 : 0,
    layer.draft ? 1 : 0,
    layer.outline?.on ? `${layer.outline.size}/${layer.outline.color}/${layer.outline.round}` : '',
    layer.tint?.on ? layer.tint.color : '',
    layer.type === 'paper' ? layer.color : '',
  ].join('/');

/** 두 셀에서 픽셀이 다른 곳을 감싸는 사각형. 같으면 null */
function celDifference(a, b, w, h) {
  if (a === b) return null;
  const box = rectIntersect(rectUnion(celRect(a), celRect(b)) ?? rect(0, 0, 0, 0), rect(0, 0, w, h));
  if (rectEmpty(box)) return null;
  let x0 = box.x1;
  let x1 = box.x0;
  let y0 = -1;
  let y1 = 0;
  for (let y = box.y0; y < box.y1; y++) {
    const ia = a?.w && y >= a.y && y < a.y + a.h ? (y - a.y) * a.w - a.x : null;
    const ib = b?.w && y >= b.y && y < b.y + b.h ? (y - b.y) * b.w - b.x : null;
    if (ia === null && ib === null) continue;
    const pa = (x) => (ia !== null && x >= a.x && x < a.x + a.w ? a.px[ia + x] : 0);
    const pb = (x) => (ib !== null && x >= b.x && x < b.x + b.w ? b.px[ib + x] : 0);
    let l = box.x0;
    while (l < box.x1 && pa(l) === pb(l)) l++;
    if (l === box.x1) continue;
    let r = box.x1 - 1;
    while (r > l && pa(r) === pb(r)) r--;
    if (l < x0) x0 = l;
    if (r + 1 > x1) x1 = r + 1;
    if (y0 < 0) y0 = y;
    y1 = y + 1;
  }
  return y0 < 0 ? null : rect(x0, y0, x1, y1);
}

/**
 * 한 그림에서 다른 그림으로 바뀔 때 다시 합성해야 하는 범위.
 * 레이어 구성이 달라 부분만 고칠 수 없으면 null, 똑같이 보이면 빈 사각형이다.
 */
export function changedRegion(before, frameA, after, frameB) {
  if (before.w !== after.w || before.h !== after.h) return null;
  const a = [...iterLayers(before.layers)];
  const b = [...iterLayers(after.layers)];
  if (a.length !== b.length) return null;
  let region = null;
  let reach = 0;
  for (let i = 0; i < a.length; i++) {
    const la = a[i].layer;
    const lb = b[i].layer;
    if (la !== lb && lookOf(la, a[i].depth) !== lookOf(lb, b[i].depth)) return null;
    if (lb.outline?.on) reach = Math.max(reach, lb.outline.size);
    region = rectUnion(region, celDifference(celAt(la, frameA), celAt(lb, frameB), after.w, after.h));
  }
  if (rectEmpty(region)) return rect(0, 0, 0, 0);
  return reach ? rectExpand(region, reach + 1) : region;
}

/** 스포이트: 한 점의 색만 합성한다. */
export function pickColor(state, frame, x, y, opts = {}) {
  if (x < 0 || y < 0 || x >= state.w || y >= state.h) return 0;
  const region = rect(x, y, x + 1, y + 1);
  const buf = takeBuffer(state.w * state.h);
  renderFrame(state, frame, { ...opts, out: buf, region });
  const c = buf[y * state.w + x];
  giveBuffer(buf);
  return c;
}
