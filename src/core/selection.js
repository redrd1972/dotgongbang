// 선택 범위: 캔버스 크기의 0/1 마스크. 한 번 만든 선택 범위는 고치지 않는다.

import { rect } from './util.js';
import { ellipseSpans, polygonSpans, plotLine, growMask } from './raster.js';

/** 마스크에서 선택 범위를 만든다. 아무것도 없으면 null. */
export function makeSelection(mask, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  let count = 0;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (!mask[i]) continue;
      count++;
      if (x < x0) x0 = x;
      if (x >= x1) x1 = x + 1;
      if (y < y0) y0 = y;
      y1 = y + 1;
    }
  }
  return count ? { mask, w, h, count, bounds: rect(x0, y0, x1, y1) } : null;
}

function spanWriter(mask, w, h) {
  return (y, l, r) => {
    if (y < 0 || y >= h) return;
    const a = Math.max(0, l);
    const b = Math.min(w - 1, r);
    if (b >= a) mask.fill(1, y * w + a, y * w + b + 1);
  };
}

export function rectMask(w, h, x0, y0, x1, y1) {
  const mask = new Uint8Array(w * h);
  const span = spanWriter(mask, w, h);
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) span(y, Math.min(x0, x1), Math.max(x0, x1));
  return mask;
}

export function ellipseMask(w, h, x0, y0, x1, y1) {
  const mask = new Uint8Array(w * h);
  ellipseSpans(x0, y0, x1, y1, spanWriter(mask, w, h));
  return mask;
}

/** 올가미: 손으로 그은 선 위의 픽셀도 함께 고른다. */
export function polygonMask(w, h, points) {
  const mask = new Uint8Array(w * h);
  polygonSpans(points, h, spanWriter(mask, w, h));
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    plotLine(Math.floor(a[0]), Math.floor(a[1]), Math.floor(b[0]), Math.floor(b[1]), (x, y) => {
      if (x >= 0 && y >= 0 && x < w && y < h) mask[y * w + x] = 1;
    });
  }
  return mask;
}

/** op: new(새로) · add(추가) · sub(부분 해제) · and(겹친 곳만) */
export function combineSelection(prev, mask, w, h, op = 'new') {
  if (!prev || op === 'new') {
    if (op === 'sub' || op === 'and') return prev ?? null;
    return makeSelection(mask, w, h);
  }
  const out = new Uint8Array(w * h);
  const p = prev.mask;
  for (let i = 0; i < out.length; i++) {
    out[i] = op === 'add' ? p[i] | mask[i] : op === 'sub' ? (p[i] && !mask[i] ? 1 : 0) : p[i] & mask[i];
  }
  return makeSelection(out, w, h);
}

export function selectAll(w, h) {
  return makeSelection(new Uint8Array(w * h).fill(1), w, h);
}

export function invertSelection(sel, w, h) {
  if (!sel) return selectAll(w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = sel.mask[i] ? 0 : 1;
  return makeSelection(out, w, h);
}

export function growSelection(sel, n) {
  return sel && makeSelection(growMask(sel.mask, sel.w, sel.h, n), sel.w, sel.h);
}

export function shrinkSelection(sel, n) {
  if (!sel) return null;
  const { w, h } = sel;
  // 캔버스 가장자리에서도 줄어들도록 한 칸 넓은 판에서 바깥을 넓힌다.
  const pw = w + 2;
  const ph = h + 2;
  const inv = new Uint8Array(pw * ph).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sel.mask[y * w + x]) inv[(y + 1) * pw + x + 1] = 0;
  const grown = growMask(inv, pw, ph, n);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = grown[(y + 1) * pw + x + 1] ? 0 : 1;
  return makeSelection(out, w, h);
}

/** 선택 범위의 테두리만 n픽셀 두께로 남긴다. */
export function borderSelection(sel, n) {
  if (!sel) return null;
  const inner = shrinkSelection(sel, n);
  if (!inner) return sel;
  const out = sel.mask.map((v, i) => (v && !inner.mask[i] ? 1 : 0));
  return makeSelection(out, sel.w, sel.h);
}

export function shiftSelection(sel, dx, dy, w = sel?.w, h = sel?.h) {
  if (!sel) return null;
  const out = new Uint8Array(w * h);
  const b = sel.bounds;
  for (let y = b.y0; y < b.y1; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= h) continue;
    for (let x = b.x0; x < b.x1; x++) {
      const nx = x + dx;
      if (nx >= 0 && nx < w && sel.mask[y * sel.w + x]) out[ny * w + nx] = 1;
    }
  }
  return makeSelection(out, w, h);
}

/** 불투명한 픽셀로 선택 범위를 만든다. */
export function selectionFromPixels(px, w, h) {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) if (px[i] >>> 24) mask[i] = 1;
  return makeSelection(mask, w, h);
}

const edgeCache = new WeakMap();

/** 경계선을 [x0, y0, x1, y1] 선분 목록으로 돌려준다(점선 표시용). */
export function selectionEdges(sel) {
  if (!sel) return [];
  if (edgeCache.has(sel)) return edgeCache.get(sel);
  const { mask, w, h, bounds } = sel;
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0);
  const edges = [];
  for (let y = bounds.y0; y <= bounds.y1; y++) {
    let start = -1;
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      const edge = x < bounds.x1 && at(x, y) !== at(x, y - 1);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) {
        edges.push([start, y, x, y]);
        start = -1;
      }
    }
  }
  for (let x = bounds.x0; x <= bounds.x1; x++) {
    let start = -1;
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      const edge = y < bounds.y1 && at(x, y) !== at(x - 1, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) {
        edges.push([x, start, x, y]);
        start = -1;
      }
    }
  }
  edgeCache.set(sel, edges);
  return edges;
}
