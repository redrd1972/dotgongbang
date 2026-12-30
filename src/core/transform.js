// 뒤집기·회전·확대. 도트가 뭉개지지 않도록 색을 섞지 않는다.

import { makeCel, trimCel } from './state.js';

/** 이미지 {w,h,px} 를 뒤집거나 90° 단위로 돌린다. */
export function flipImage(img, horizontal) {
  const { w, h, px } = img;
  const out = new Uint32Array(px.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out[y * w + x] = horizontal ? px[y * w + (w - 1 - x)] : px[(h - 1 - y) * w + x];
  }
  return { w, h, px: out };
}

export function rotateImage(img, quarter) {
  const q = ((quarter % 4) + 4) % 4;
  const { w, h, px } = img;
  if (q === 0) return { w, h, px: px.slice() };
  const nw = q === 2 ? w : h;
  const nh = q === 2 ? h : w;
  const out = new Uint32Array(px.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [nx, ny] = q === 1 ? [h - 1 - y, x] : q === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
      out[ny * nw + nx] = px[y * w + x];
    }
  }
  return { w: nw, h: nh, px: out };
}

/** 최근접 이웃으로 크기를 바꾼다. */
export function resizeImage(img, nw, nh) {
  const { w, h, px } = img;
  const out = new Uint32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor(((y + 0.5) * h) / nh));
    for (let x = 0; x < nw; x++) out[y * nw + x] = px[sy * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / nw))];
  }
  return { w: nw, h: nh, px: out };
}

/** 도트의 대각선을 살리는 2배 확대(Scale2x). */
export function scale2x(img) {
  const { w, h, px } = img;
  const out = new Uint32Array(w * h * 4);
  const at = (x, y) => px[(y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = px[y * w + x];
      const a = at(x, y - 1);
      const b = at(x + 1, y);
      const c = at(x - 1, y);
      const d = at(x, y + 1);
      const o = (y * 2 * w + x) * 2;
      const row = w * 2;
      out[o] = c === a && c !== d && a !== b ? a : p;
      out[o + 1] = a === b && a !== c && b !== d ? b : p;
      out[o + row] = d === c && d !== b && c !== a ? c : p;
      out[o + row + 1] = b === d && b !== a && d !== c ? d : p;
    }
  }
  return { w: w * 2, h: h * 2, px: out };
}

/** 여백을 한 칸 둘러야 가장자리도 제대로 확대된다. */
function padImage(img, n) {
  const w = img.w + n * 2;
  const h = img.h + n * 2;
  const px = new Uint32Array(w * h);
  for (let y = 0; y < img.h; y++) px.set(img.px.subarray(y * img.w, (y + 1) * img.w), (y + n) * w + n);
  return { w, h, px };
}

/** 변형에 쓸 원본. 'rotsprite'면 8배로 다듬어 키운 그림을 미리 만들어 둔다. */
export function prepareSource(img, method) {
  if (method !== 'rotsprite' || img.w * img.h > 128 * 128) return { img, pad: 0, k: 1 };
  return { img: scale2x(scale2x(scale2x(padImage(img, 1)))), pad: 1, k: 8 };
}

/**
 * 자유 변형. box는 회전하기 전의 놓일 자리(캔버스 좌표), angle은 라디안.
 * method: 'nearest' | 'rotsprite'(8배로 다듬어 키운 뒤 돌려 줄인다)
 */
export function transformImage(img, box, { angle = 0, flipX = false, flipY = false, method = 'nearest', prepared = null } = {}) {
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const hw = (Math.abs(bw * cos) + Math.abs(bh * sin)) / 2;
  const hh = (Math.abs(bw * sin) + Math.abs(bh * cos)) / 2;
  const x0 = Math.floor(cx - hw + 1e-6);
  const y0 = Math.floor(cy - hh + 1e-6);
  const x1 = Math.ceil(cx + hw - 1e-6);
  const y1 = Math.ceil(cy + hh - 1e-6);
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const px = new Uint32Array(w * h);

  // 회전 없는 정수배는 어떤 방법이든 그대로 늘리는 것이 가장 깨끗하다.
  const straight = Math.abs(sin) < 1e-9 && bw % img.w === 0 && bh % img.h === 0;
  const { img: src, pad, k } = straight ? { img, pad: 0, k: 1 } : (prepared ?? prepareSource(img, method));
  for (let y = 0; y < h; y++) {
    const dy = y + y0 + 0.5 - cy;
    for (let x = 0; x < w; x++) {
      const dx = x + x0 + 0.5 - cx;
      let u = (dx * cos + dy * sin) / bw + 0.5;
      let v = (-dx * sin + dy * cos) / bh + 0.5;
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      if (flipX) u = 1 - u;
      if (flipY) v = 1 - v;
      const sx = Math.min(src.w - 1, Math.max(0, Math.floor((u * img.w + pad) * k)));
      const sy = Math.min(src.h - 1, Math.max(0, Math.floor((v * img.h + pad) * k)));
      px[y * w + x] = src.px[sy * src.w + sx];
    }
  }
  return { x: x0, y: y0, w, h, px };
}

// ── 셀 단위: 캔버스 전체를 뒤집거나 돌릴 때 ────────────────────────

export function flipCelInCanvas(cel, w, h, horizontal) {
  if (!cel.w) return cel;
  const img = flipImage(cel, horizontal);
  return makeCel(horizontal ? w - cel.x - cel.w : cel.x, horizontal ? cel.y : h - cel.y - cel.h, img.w, img.h, img.px);
}

export function rotateCelInCanvas(cel, w, h, quarter) {
  if (!cel.w) return cel;
  const q = ((quarter % 4) + 4) % 4;
  const img = rotateImage(cel, q);
  const [x, y] =
    q === 1 ? [h - cel.y - cel.h, cel.x] : q === 2 ? [w - cel.x - cel.w, h - cel.y - cel.h] : q === 3 ? [cel.y, w - cel.x - cel.w] : [cel.x, cel.y];
  return makeCel(x, y, img.w, img.h, img.px);
}

export function scaleCelInCanvas(cel, w, h, nw, nh, smooth) {
  if (!cel.w) return cel;
  const kx = nw / w;
  const ky = nh / h;
  const x0 = Math.floor(cel.x * kx + 1e-6);
  const y0 = Math.floor(cel.y * ky + 1e-6);
  const x1 = Math.ceil((cel.x + cel.w) * kx - 1e-6);
  const y1 = Math.ceil((cel.y + cel.h) * ky - 1e-6);
  let src = cel;
  let k = 1;
  if (smooth && kx >= 2 && ky >= 2 && cel.w * cel.h <= 512 * 512) {
    // 정수배 확대일 때만 의미가 있다. 2배씩 키운 뒤 최근접으로 맞춘다.
    let img = { w: cel.w, h: cel.h, px: cel.px };
    while (k * 2 <= Math.min(kx, ky)) {
      img = scale2x(img);
      k *= 2;
    }
    src = { x: cel.x * k, y: cel.y * k, w: img.w, h: img.h, px: img.px };
  }
  const ow = Math.max(1, x1 - x0);
  const oh = Math.max(1, y1 - y0);
  const px = new Uint32Array(ow * oh);
  for (let y = 0; y < oh; y++) {
    const sy = Math.floor(((y + y0 + 0.5) / ky) * k) - src.y;
    if (sy < 0 || sy >= src.h) continue;
    for (let x = 0; x < ow; x++) {
      const sx = Math.floor(((x + x0 + 0.5) / kx) * k) - src.x;
      if (sx >= 0 && sx < src.w) px[y * ow + x] = src.px[sy * src.w + sx];
    }
  }
  return trimCel(makeCel(x0, y0, ow, oh, px));
}
