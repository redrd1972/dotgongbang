// 보조 도구가 긋는 획을 작은 도트 그림으로 보여 준다.

import { brushPoint, brushStamp } from '../tools/brush.js';
import { patternById } from '../core/pattern.js';
import { pixelPerfect, plotLine } from '../core/raster.js';

/** 붓처럼 획을 긋는 보조 도구인지 */
export const hasStroke = (sub) => sub.kind === 'brush' || (sub.kind === 'figure' && sub.form !== 'rect' && sub.form !== 'ellipse');

export function drawStrokePreview(canvas, sub, params, w, h, color) {
  canvas.width = w;
  canvas.height = h;
  const on = new Uint8Array(w * h);
  const put = (x, y) => {
    if (x >= 0 && y >= 0 && x < w && y < h) on[y * w + x] = 1;
  };
  const size = Math.max(1, Math.min(params.size ?? 1, h - 2));

  if (sub.spray) {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const n = Math.round((w * h * (params.density ?? 25)) / 130);
    for (let i = 0; i < n; i++) {
      const t = random();
      const edge = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
      put(Math.floor(t * w), Math.round(h / 2 + (random() + random() - 1) * (h / 2) * (0.35 + 0.65 * edge)));
    }
  } else {
    const amp = Math.max(0, (h - size) / 2 - 1);
    const path = [];
    let last = null;
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const n = params.pressure ? Math.max(1, Math.round(size * Math.sin(Math.PI * t))) : size;
      const p = brushPoint(size / 2 + 1 + t * (w - size - 2), h / 2 - Math.sin(t * Math.PI * 2) * amp, n);
      if (last) plotLine(last[0], last[1], p[0], p[1], (x, y) => path.push([x, y, n]));
      else path.push([...p, n]);
      last = p;
    }
    const line = params.perfect && size === 1 ? pixelPerfect(path) : path;
    for (const [x, y, n = size] of line) for (const [dx, dy] of brushStamp(params.shape ?? 'round', n).pts) put(x + dx, y + dy);
  }

  const test = params.pattern && params.pattern !== 'solid' ? patternById(params.pattern).test : () => true;
  const g = canvas.getContext('2d');
  const paint = (fn) => {
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (on[i] && test(x, y)) fn(x, y);
  };
  g.fillStyle = color;
  if (sub.erase || sub.shade) {
    g.globalAlpha = 0.4;
    g.fillRect(0, 2, w, h - 4);
    g.globalAlpha = 1;
    if (sub.shade) g.fillStyle = sub.shade > 0 ? '#ffffff' : '#000000';
    paint((x, y) => (sub.shade ? g.fillRect(x, y, 1, 1) : g.clearRect(x, y, 1, 1)));
    if (sub.shade) {
      g.clearRect(0, 0, w, 2);
      g.clearRect(0, h - 2, w, 2);
    }
  } else {
    paint((x, y) => g.fillRect(x, y, 1, 1));
  }
}
