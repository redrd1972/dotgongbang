// 셀과 레이어의 작은 그림

import { pixelsToCanvas } from './dom.js';

const canvases = new WeakMap();

/** 셀의 픽셀을 담은 캔버스. 셀은 바뀌지 않으므로 한 번만 만든다. */
export function celCanvas(cel) {
  if (!cel?.w) return null;
  if (!canvases.has(cel)) canvases.set(cel, pixelsToCanvas(cel.px, cel.w, cel.h));
  return canvases.get(cel);
}

/** w×h 그림이 칸(bw×bh)에 꽉 차게 들어가는 자리 */
export function fitBox(w, h, bw, bh) {
  const k = Math.min(bw / w, bh / h);
  const dw = Math.max(1, Math.round(w * k));
  const dh = Math.max(1, Math.round(h * k));
  return { x: Math.round((bw - dw) / 2), y: Math.round((bh - dh) / 2), w: dw, h: dh, k: dw / w };
}

/** 캔버스(w×h) 안에서의 셀 위치를 지키며 칸에 그린다. */
export function drawCel(g, cel, w, h, box) {
  const src = celCanvas(cel);
  if (!src) return;
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  g.imageSmoothingEnabled = box.k < 1;
  g.imageSmoothingQuality = 'medium';
  g.drawImage(src, box.x + cel.x * box.k, box.y + cel.y * box.k, cel.w * box.k, cel.h * box.k);
  g.restore();
}

export function drawChecker(g, x, y, w, h, n = 4, a = '#c9c9c9', b = '#f4f4f4') {
  g.fillStyle = b;
  g.fillRect(x, y, w, h);
  g.fillStyle = a;
  g.beginPath();
  for (let j = 0; j * n < h; j++) {
    for (let i = j % 2; i * n < w; i += 2) g.rect(x + i * n, y + j * n, Math.min(n, w - i * n), Math.min(n, h - j * n));
  }
  g.fill();
}
