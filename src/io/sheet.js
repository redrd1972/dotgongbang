// 스프라이트 시트: 프레임을 한 장에 늘어놓기, 한 장을 프레임으로 자르기

import { APP_NAME } from '../name.js';
import { trimCel } from '../core/state.js';

/** 픽셀을 k배로 키운다. */
export function upscale(px, w, h, k) {
  if (k === 1) return px;
  const out = new Uint32Array(w * h * k * k);
  for (let y = 0; y < h * k; y++) {
    const row = Math.floor(y / k) * w;
    const at = y * w * k;
    if (y % k) {
      out.copyWithin(at, at - w * k, at);
      continue;
    }
    for (let x = 0; x < w * k; x++) out[at + x] = px[row + Math.floor(x / k)];
  }
  return out;
}

/**
 * images: 같은 크기의 픽셀 목록. columns 칸마다 줄을 바꾼다.
 * border: 바깥 여백, gap: 그림 사이 간격
 */
export function buildSheet(images, w, h, { columns, border = 0, gap = 0 }) {
  const cols = Math.min(columns, images.length);
  const rows = Math.ceil(images.length / cols);
  const sw = border * 2 + cols * w + (cols - 1) * gap;
  const sh = border * 2 + rows * h + (rows - 1) * gap;
  const px = new Uint32Array(sw * sh);
  const boxes = images.map((img, i) => {
    const x = border + (i % cols) * (w + gap);
    const y = border + Math.floor(i / cols) * (h + gap);
    for (let row = 0; row < h; row++) px.set(img.subarray(row * w, (row + 1) * w), (y + row) * sw + x);
    return { x, y, w, h };
  });
  return { px, w: sw, h: sh, boxes, cols, rows };
}

/** Aseprite·Phaser·PixiJS 등에서 읽을 수 있는 모양의 정보 파일 */
export function sheetJson(name, sheet, frames, tags, image, scale = 1) {
  const list = {};
  sheet.boxes.forEach((b, i) => {
    list[`${name} ${i}.png`] = {
      frame: b,
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: b.w, h: b.h },
      sourceSize: { w: b.w, h: b.h },
      duration: frames[i].ms,
    };
  });
  return {
    frames: list,
    meta: {
      app: APP_NAME,
      version: '1.0',
      image,
      format: 'RGBA8888',
      size: { w: sheet.w, h: sheet.h },
      scale: String(scale),
      frameTags: tags.map((t) => ({ name: t.name, from: t.from, to: t.to, direction: t.dir, color: t.color })),
    },
  };
}

/** 한 장을 w×h 칸으로 잘라 셀 목록으로 만든다. 끝에 이어지는 빈 칸은 버린다. */
export function sliceSheet(img, { w, h, x = 0, y = 0, gap = 0, skipEmpty = true }) {
  const cells = [];
  for (let sy = y; sy + h <= img.h; sy += h + gap) {
    for (let sx = x; sx + w <= img.w; sx += w + gap) {
      const px = new Uint32Array(w * h);
      for (let row = 0; row < h; row++) px.set(img.px.subarray((sy + row) * img.w + sx, (sy + row) * img.w + sx + w), row * w);
      cells.push(trimCel({ x: 0, y: 0, w, h, px }));
    }
  }
  if (skipEmpty) while (cells.length > 1 && !cells[cells.length - 1].w) cells.pop();
  return cells;
}
