// 도트용 도형 그리기와 채우기. 모두 안티에일리어싱 없이 픽셀 단위로 계산한다.

import { sameColor } from './color.js';
import { rect } from './util.js';

/** 두 점을 잇는 픽셀을 차례로 넘긴다(브레젠험). 양 끝점을 포함한다. */
export function plotLine(x0, y0, x1, y1, plot) {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/**
 * 계단이 고른 직선. 2:1, 3:1 같은 비율에서 모든 칸의 길이가 같아진다.
 * 도형의 직선 도구에서 Shift로 각도를 고정했을 때 쓴다.
 */
export function plotEvenLine(x0, y0, x1, y1, plot) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const n = Math.max(Math.abs(dx), Math.abs(dy)) + 1;
  const short = Math.min(Math.abs(dx), Math.abs(dy)) + 1;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  for (let i = 0; i < n; i++) {
    const k = Math.floor((i * short) / n);
    if (horizontal) plot(x0 + sx * i, y0 + sy * k);
    else plot(x0 + sx * k, y0 + sy * i);
  }
}

/** 사각형에 꼭 맞는 타원의 외곽선(양 끝 좌표 포함). */
export function plotEllipse(x0, y0, x1, y1, plot) {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  let a = x1 - x0;
  const b = y1 - y0;
  if (a === 0 || b === 0) {
    plotLine(x0, y0, x1, y1, plot);
    return;
  }
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;
  y0 += (b + 1) >> 1;
  y1 = y0 - b1;
  a *= 8 * a;
  b1 = 8 * b * b;
  do {
    plot(x1, y0);
    plot(x0, y0);
    plot(x0, y1);
    plot(x1, y1);
    const e2 = 2 * err;
    if (e2 <= dy) {
      y0++;
      y1--;
      err += dy += a;
    }
    if (e2 >= dx || 2 * err > dy) {
      x0++;
      x1--;
      err += dx += b1;
    }
  } while (x0 <= x1);
  while (y0 - y1 <= b) {
    plot(x0 - 1, y0);
    plot(x1 + 1, y0++);
    plot(x0 - 1, y1);
    plot(x1 + 1, y1--);
  }
}

/** 타원 안쪽을 가로줄 단위로 넘긴다: span(y, 왼쪽, 오른쪽) (양 끝 포함) */
export function ellipseSpans(x0, y0, x1, y1, span) {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  const left = new Map();
  const right = new Map();
  plotEllipse(x0, y0, x1, y1, (x, y) => {
    if (y < y0 || y > y1) return;
    if (!left.has(y) || x < left.get(y)) left.set(y, x);
    if (!right.has(y) || x > right.get(y)) right.set(y, x);
  });
  for (const [y, l] of left) span(y, l, right.get(y));
}

/** 모서리가 둥근 사각형의 가로줄. radius 0이면 그냥 사각형이다. */
export function roundRectSpans(x0, y0, x1, y1, radius, span) {
  if (x0 > x1) [x0, x1] = [x1, x0];
  if (y0 > y1) [y0, y1] = [y1, y0];
  const rad = Math.min(radius, Math.floor((x1 - x0 + 1) / 2), Math.floor((y1 - y0 + 1) / 2));
  const inset = new Map();
  if (rad > 0) {
    ellipseSpans(0, 0, rad * 2 - 1, rad * 2 - 1, (y, l) => {
      if (y < rad) inset.set(y, l);
    });
  }
  for (let y = y0; y <= y1; y++) {
    const i = inset.get(Math.min(y - y0, y1 - y)) ?? 0;
    span(y, x0 + i, x1 - i);
  }
}

/** 픽셀 중심이 다각형 안에 드는 칸(짝홀 규칙). points는 실수 좌표 [x, y] 목록. */
export function polygonSpans(points, h, span) {
  const n = points.length;
  if (n < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const xs = [];
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(h - 1, Math.ceil(maxY)); y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % n];
      if (ay <= cy === by <= cy) continue;
      xs.push(ax + ((cy - ay) * (bx - ax)) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const l = Math.ceil(xs[i] - 0.5);
      const r = Math.ceil(xs[i + 1] - 0.5) - 1;
      if (r >= l) span(y, l, r);
    }
  }
}

/** 2차 베지어 곡선을 끊김 없는 픽셀 점 목록으로 바꾼다. */
export function quadPoints(x0, y0, cx, cy, x1, y1) {
  const len = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  const steps = Math.max(2, Math.ceil(len));
  const pts = [];
  const push = (x, y) => {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== x || last[1] !== y) pts.push([x, y]);
  };
  let px = x0;
  let py = y0;
  push(x0, y0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = Math.round(u * u * x0 + 2 * u * t * cx + t * t * x1);
    const y = Math.round(u * u * y0 + 2 * u * t * cy + t * t * y1);
    plotLine(px, py, x, y, push);
    px = x;
    py = y;
  }
  return pts;
}

/**
 * 점 목록에서 ㄱ자로 꺾이는 모서리 픽셀을 뺀다(픽셀 퍼펙트).
 * 1픽셀 선이 계단에서 두꺼워 보이는 것을 막는다.
 */
export function pixelPerfect(points) {
  const out = [];
  for (const p of points) {
    out.push(p);
    while (out.length >= 3 && isCorner(out[out.length - 3], out[out.length - 2], out[out.length - 1])) {
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

export function isCorner(a, b, c) {
  return (a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1] &&
    Math.abs(a[0] - c[0]) === 1 && Math.abs(a[1] - c[1]) === 1;
}

/**
 * 시작점과 같은 색으로 이어진 영역을 찾는다.
 * @returns {{mask:Uint8Array, bounds:object}|null}
 */
export function floodRegion(px, w, h, sx, sy, { tolerance = 0, diagonal = false, contiguous = true, limit = null } = {}) {
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
  const mask = new Uint8Array(w * h);
  const target = px[sy * w + sx];
  const ok = (i) => !mask[i] && (!limit || limit[i]) && sameColor(px[i], target, tolerance);
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  const mark = (x, y) => {
    if (x < x0) x0 = x;
    if (x >= x1) x1 = x + 1;
    if (y < y0) y0 = y;
    if (y >= y1) y1 = y + 1;
  };

  if (!contiguous) {
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        if (ok(i)) {
          mask[i] = 1;
          mark(x, y);
        }
      }
    }
  } else {
    if (!ok(sy * w + sx)) return null;
    const stack = [sx, sy];
    while (stack.length) {
      const y = stack.pop();
      let x = stack.pop();
      let i = y * w + x;
      if (!ok(i)) continue;
      while (x > 0 && ok(i - 1)) {
        x--;
        i--;
      }
      let up = false;
      let down = false;
      if (diagonal && x > 0) {
        if (y > 0 && ok(i - w - 1)) stack.push(x - 1, y - 1);
        if (y < h - 1 && ok(i + w - 1)) stack.push(x - 1, y + 1);
      }
      while (x < w && ok(i)) {
        mask[i] = 1;
        mark(x, y);
        if (y > 0) {
          const hit = ok(i - w);
          if (hit && !up) stack.push(x, y - 1);
          up = hit;
        }
        if (y < h - 1) {
          const hit = ok(i + w);
          if (hit && !down) stack.push(x, y + 1);
          down = hit;
        }
        x++;
        i++;
      }
      if (diagonal && x < w) {
        if (y > 0 && ok(i - w)) stack.push(x, y - 1);
        if (y < h - 1 && ok(i + w)) stack.push(x, y + 1);
      }
    }
  }
  return x1 > x0 ? { mask, bounds: rect(x0, y0, x1, y1) } : null;
}

/**
 * 둘러싸고 칠하기: area 안에서 바깥(area 가장자리)과 이어지지 않은,
 * 투명한 영역만 골라 낸다.
 */
export function enclosedRegion(px, w, h, area) {
  const outside = new Uint8Array(w * h);
  const stack = [];
  const open = (i) => area[i] && !outside[i] && px[i] >>> 24 === 0;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (!open(i)) continue;
      const edge =
        x === 0 || y === 0 || x === w - 1 || y === h - 1 || !area[i - 1] || !area[i + 1] || !area[i - w] || !area[i + w];
      if (edge) stack.push(i);
    }
  }
  while (stack.length) {
    const i = stack.pop();
    if (!open(i)) continue;
    outside[i] = 1;
    const x = i % w;
    if (x > 0 && open(i - 1)) stack.push(i - 1);
    if (x < w - 1 && open(i + 1)) stack.push(i + 1);
    if (i >= w && open(i - w)) stack.push(i - w);
    if (i < w * (h - 1) && open(i + w)) stack.push(i + w);
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) if (area[i] && !outside[i] && px[i] >>> 24 === 0) mask[i] = 1;
  return mask;
}

/** 마스크를 n픽셀 넓힌다. */
export function growMask(mask, w, h, n, round = true) {
  let cur = mask;
  for (let k = 0; k < n; k++) {
    const next = cur.slice();
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        if (cur[i]) continue;
        const hit =
          (x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) || (y > 0 && cur[i - w]) || (y < h - 1 && cur[i + w]);
        const corner =
          !hit && (!round || k % 2 === 1) &&
          ((x > 0 && y > 0 && cur[i - w - 1]) || (x < w - 1 && y > 0 && cur[i - w + 1]) ||
            (x > 0 && y < h - 1 && cur[i + w - 1]) || (x < w - 1 && y < h - 1 && cur[i + w + 1]));
        if (hit || corner) next[i] = 1;
      }
    }
    cur = next;
  }
  return cur;
}
