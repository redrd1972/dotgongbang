// 색조 보정과 픽셀 필터. 셀 하나의 픽셀(캔버스 크기)을 받아 새 픽셀을 돌려준다.

import { clamp } from './util.js';
import { hslToRgb, luminance, nearestColor, pack, rgbToHsl, sameColor } from './color.js';
import { ditherById } from './pattern.js';
import { outlineKernel } from './compositor.js';
import { celAt, expandCel, findLayer, mapCels, trimCel, updateLayer, withCel } from './state.js';

/**
 * 레이어들의 셀에 fn(픽셀, 폭, 높이) → 새 픽셀 을 적용한다. 선택 범위가 있으면 그 안쪽만 바뀐다.
 * frame이 null이면 모든 프레임에 적용한다.
 */
export function filterCels(state, ids, frame, fn) {
  const { sel, w, h } = state;
  const run = (cel) => {
    if (!cel?.w) return cel;
    const src = expandCel(cel, w, h);
    const px = fn(src.px, src.w, src.h);
    if (sel) {
      for (let y = 0, i = 0; y < src.h; y++) {
        for (let x = 0; x < src.w; x++, i++) {
          const cx = x + src.x;
          const cy = y + src.y;
          if (cx < 0 || cy < 0 || cx >= w || cy >= h || !sel.mask[cy * w + cx]) px[i] = src.px[i];
        }
      }
    }
    return trimCel({ ...src, px });
  };
  if (frame === null) return mapCels(state, run, (l) => ids.has(l.id));
  let next = state;
  for (const id of ids) {
    const cel = celAt(findLayer(state, id)?.layer, frame);
    if (cel?.w) next = updateLayer(next, id, (l) => withCel(l, frame, run(cel)));
  }
  return next;
}

/** 투명하지 않은 픽셀마다 fn(r,g,b,a) → packed 를 적용한다. */
function mapPixels(px, fn) {
  const out = new Uint32Array(px.length);
  const cache = new Map();
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    if (c >>> 24 === 0) continue;
    let v = cache.get(c);
    if (v === undefined) {
      v = fn(c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24);
      cache.set(c, v);
    }
    out[i] = v;
  }
  return out;
}

export function adjustHsl(px, { hue = 0, sat = 0, lum = 0 }) {
  return mapPixels(px, (r, g, b, a) => {
    const c = rgbToHsl(r, g, b);
    const s = clamp(sat >= 0 ? c.s + (1 - c.s) * (sat / 100) * (c.s > 0 ? 1 : 0) : c.s * (1 + sat / 100), 0, 1);
    const l = clamp(lum >= 0 ? c.l + (1 - c.l) * (lum / 100) : c.l * (1 + lum / 100), 0, 1);
    const o = hslToRgb(c.h + hue, s, l);
    return pack(o.r, o.g, o.b, a);
  });
}

export function adjustBrightness(px, { brightness = 0, contrast = 0 }) {
  const k = contrast >= 0 ? 1 + (contrast / 100) * 2 : 1 + contrast / 100;
  const f = (v) => clamp(Math.round((v - 128) * k + 128 + brightness * 1.27), 0, 255);
  return mapPixels(px, (r, g, b, a) => pack(f(r), f(g), f(b), a));
}

export const invertColors = (px) => mapPixels(px, (r, g, b, a) => pack(255 - r, 255 - g, 255 - b, a));

export function posterize(px, { levels = 4 }) {
  const f = (v) => Math.round((Math.round((v / 255) * (levels - 1)) / (levels - 1)) * 255);
  return mapPixels(px, (r, g, b, a) => pack(f(r), f(g), f(b), a));
}

/** 팔레트에 있는 색으로만 바꾼다. dither가 있으면 두 색을 섞어 중간색을 흉내 낸다. */
export function mapToPalette(px, w, { palette, dither = 'none', strength = 50 }) {
  if (!palette.length) return px.slice();
  if (dither === 'none') return mapPixels(px, (r, g, b, a) => (nearestColor(pack(r, g, b), palette) & 0xffffff | (a << 24)) >>> 0);
  const { at } = ditherById(dither);
  const out = new Uint32Array(px.length);
  const cache = new Map();
  const amp = (strength / 100) * 96;
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    const a = c >>> 24;
    if (!a) continue;
    const t = (at(i % w, Math.floor(i / w)) - 0.5) * amp;
    const f = (v) => clamp(Math.round(v + t), 0, 255);
    const q = pack(f(c & 255), f((c >>> 8) & 255), f((c >>> 16) & 255));
    if (!cache.has(q)) cache.set(q, nearestColor(q, palette) & 0xffffff);
    out[i] = (cache.get(q) | (a << 24)) >>> 0;
  }
  return out;
}

/** 명암에 따라 어두운 색 → 밝은 색으로 바꾼다. colors는 어두운 순서. */
export function gradientMap(px, { colors }) {
  return mapPixels(px, (r, g, b, a) => {
    const i = clamp(Math.floor((luminance(pack(r, g, b)) / 256) * colors.length), 0, colors.length - 1);
    return ((colors[i] & 0xffffff) | (a << 24)) >>> 0;
  });
}

/** 반투명 픽셀을 불투명하거나 투명하게 정리한다(붙여 넣은 그림 다듬기). */
export function hardenAlpha(px, { threshold = 128 }) {
  const out = new Uint32Array(px.length);
  for (let i = 0; i < px.length; i++) if (px[i] >>> 24 >= threshold) out[i] = (px[i] | 0xff000000) >>> 0;
  return out;
}

export function replaceColor(px, { from, to, tolerance = 0 }) {
  const out = px.slice();
  for (let i = 0; i < px.length; i++) if (px[i] >>> 24 && sameColor(px[i], from, tolerance)) out[i] = to;
  return out;
}

/** 그림 바깥(또는 안쪽) 테두리를 픽셀로 그린다. */
export function drawOutline(px, w, h, { color, size = 1, round = true, inside = false }) {
  const kernel = outlineKernel(size, round);
  const out = px.slice();
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && px[y * w + x] >>> 24 > 0;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (solid(x, y) !== inside) continue;
      if (kernel.some(([dx, dy]) => solid(x + dx, y + dy) !== inside)) out[i] = color;
    }
  }
  return out;
}

/** 외톨이 픽셀(주변에 같은 색이 없는 점)을 가장 많은 이웃 색으로 바꾼다. */
export function removeNoise(px, w, h) {
  const out = px.slice();
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const count = new Map();
      let same = false;
      for (let dy = -1; dy <= 1 && !same; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          const c = nx >= 0 && ny >= 0 && nx < w && ny < h ? px[ny * w + nx] : 0;
          if (c === px[i]) {
            same = true;
            break;
          }
          count.set(c, (count.get(c) ?? 0) + 1);
        }
      }
      if (same) continue;
      let best = px[i];
      let n = 0;
      for (const [c, k] of count) {
        if (k > n) {
          best = c;
          n = k;
        }
      }
      out[i] = best;
    }
  }
  return out;
}
