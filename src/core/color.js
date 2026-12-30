// 색 표현: 픽셀은 Uint32 한 칸(리틀엔디언 ABGR = 메모리상 R,G,B,A 순서)

import { clamp } from './util.js';

export const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

export const unpack = (c) => ({ r: c & 255, g: (c >>> 8) & 255, b: (c >>> 16) & 255, a: c >>> 24 });

const hex2 = (n) => n.toString(16).padStart(2, '0');

export function toHex(c) {
  return `#${hex2(c & 255)}${hex2((c >>> 8) & 255)}${hex2((c >>> 16) & 255)}`;
}

export function toCss(c) {
  const a = c >>> 24;
  return `rgba(${c & 255},${(c >>> 8) & 255},${(c >>> 16) & 255},${(a / 255).toFixed(3)})`;
}

/** '#rgb', '#rrggbb', '#rrggbbaa' 를 읽는다. 읽을 수 없으면 null. */
export function parseHex(text) {
  let s = String(text).trim().replace(/^#|^0x/i, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = [...s].map((ch) => ch + ch).join('');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) return null;
  const n = (i) => parseInt(s.slice(i, i + 2), 16);
  return pack(n(0), n(2), n(4), s.length === 8 ? n(6) : 255);
}

/** r,g,b 0–255 → h 0–360, s·v 0–1 */
export function rgbToHsv(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export function hsvToPacked(h, s, v, a = 255) {
  const { r, g, b } = hsvToRgb(h, s, v);
  return pack(r, g, b, a);
}

export function packedToHsv(c) {
  return rgbToHsv(c & 255, (c >>> 8) & 255, (c >>> 16) & 255);
}

export function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  return { h: h < 0 ? h + 360 : h, s, l };
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export const luminance = (c) => 0.299 * (c & 255) + 0.587 * ((c >>> 8) & 255) + 0.114 * ((c >>> 16) & 255);

/** 사람 눈에 가까운 색 차이(redmean). 팔레트에서 가까운 색을 찾을 때 쓴다. */
export function colorDistance(a, b) {
  const ar = a & 255;
  const br = b & 255;
  const rm = (ar + br) / 2;
  const dr = ar - br;
  const dg = ((a >>> 8) & 255) - ((b >>> 8) & 255);
  const db = ((a >>> 16) & 255) - ((b >>> 16) & 255);
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

export function nearestColor(c, palette) {
  let best = palette[0];
  let bestD = Infinity;
  for (const p of palette) {
    const d = colorDistance(c, p);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** 허용 오차(0–255) 안에서 같은 색인지. 완전히 투명한 픽셀끼리는 항상 같다. */
export function sameColor(a, b, tolerance) {
  if (a === b) return true;
  const aa = a >>> 24;
  const ba = b >>> 24;
  if (aa === 0 && ba === 0) return true;
  if (tolerance <= 0) return false;
  if (aa === 0 || ba === 0) return false;
  return (
    Math.abs((a & 255) - (b & 255)) <= tolerance &&
    Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) <= tolerance &&
    Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) <= tolerance &&
    Math.abs(aa - ba) <= tolerance
  );
}

export function mixColor(a, b, t) {
  const m = (sh) => Math.round(((a >>> sh) & 255) + (((b >>> sh) & 255) - ((a >>> sh) & 255)) * t);
  return pack(m(0), m(8), m(16), m(24));
}

/**
 * 도트 명암용 색 이동. amount > 0 이면 밝은 쪽, < 0 이면 어두운 쪽.
 * hueShift(도)만큼 밝을 때는 노랑, 어두울 때는 파랑 쪽으로 색상을 돌린다.
 */
export function shadeColor(c, amount, hueShift) {
  const { r, g, b, a } = unpack(c);
  const hsv = rgbToHsv(r, g, b);
  const target = amount > 0 ? 60 : 250;
  let diff = ((target - hsv.h + 540) % 360) - 180;
  diff = clamp(diff, -hueShift, hueShift);
  const h = hsv.s > 0.02 ? hsv.h + diff : hsv.h;
  const v = clamp(hsv.v + amount, 0, 1);
  const s = hsv.s > 0.02 ? clamp(hsv.s - amount * 0.45, 0, 1) : hsv.s;
  return hsvToPacked(h, s, v, a);
}
