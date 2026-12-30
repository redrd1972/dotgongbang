// 붓 모양과 한 획(Stroke). 획은 시작할 때의 그림을 기억해 두고
// "어느 픽셀이 칠해졌는지"만 관리하므로, 겹쳐 그어도 색이 진해지지 않는다.

import { ellipseSpans, isCorner, plotLine } from '../core/raster.js';
import { overPixel } from '../core/blend.js';
import { sameColor } from '../core/color.js';
import { mod, rect, rectUnion } from '../core/util.js';
import { celAt, expandCel, trimCel, updateLayer, withCel } from '../core/state.js';

export const BRUSH_SHAPES = [
  { id: 'round', name: '원형' },
  { id: 'square', name: '사각' },
  { id: 'slash', name: '빗금 ／' },
  { id: 'backslash', name: '빗금 ＼' },
  { id: 'hline', name: '가로선' },
  { id: 'vline', name: '세로선' },
];

const stamps = new Map();

/** 붓 자국의 픽셀 위치 목록. 기준점은 brushPoint()가 돌려주는 자리다. */
export function brushStamp(shape, size) {
  const key = `${shape}/${size}`;
  if (stamps.has(key)) return stamps.get(key);
  const pts = [];
  const o = Math.floor(size / 2);
  if (shape === 'round') {
    ellipseSpans(0, 0, size - 1, size - 1, (y, l, r) => {
      for (let x = l; x <= r; x++) pts.push([x - o, y - o]);
    });
  } else if (shape === 'square') {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) pts.push([x - o, y - o]);
  } else {
    for (let i = 0; i < size; i++) {
      // 빗금은 계단 모양으로 이어 대각선으로 그어도 구멍이 나지 않게 한다.
      const joint = i < size - 1;
      if (shape === 'slash') {
        pts.push([i - o, size - 1 - i - o]);
        if (joint) pts.push([i + 1 - o, size - 1 - i - o]);
      } else if (shape === 'backslash') {
        pts.push([i - o, i - o]);
        if (joint) pts.push([i + 1 - o, i - o]);
      } else if (shape === 'hline') pts.push([i - o, 0]);
      else pts.push([0, i - o]);
    }
  }
  const stamp = { pts, size };
  if (stamps.size > 400) stamps.clear();
  stamps.set(key, stamp);
  return stamp;
}

/** 짝수 크기는 픽셀 모서리에, 홀수 크기는 픽셀 가운데에 맞춘다. */
export function brushPoint(x, y, size) {
  return size % 2 ? [Math.floor(x), Math.floor(y)] : [Math.round(x), Math.round(y)];
}

/** 대칭 자와 타일 모드를 적용해 실제로 칠할 좌표들을 넘긴다. */
export function mirrorPoint(x, y, sym, fn) {
  fn(x, y);
  if (!sym) return;
  const mx = 2 * sym.x - 1 - x;
  const my = 2 * sym.y - 1 - y;
  if (sym.h) fn(mx, y);
  if (sym.v) fn(x, my);
  if (sym.h && sym.v) fn(mx, my);
}

export class Stroke {
  /**
   * @param {import('../core/document.js').Doc} doc
   * @param {object} o
   * @param {number} o.color       칠할 색(0이면 지우기)
   * @param {number} [o.opacity]   1–100
   * @param {string} [o.ink]       normal · behind · replace · shade · erase
   * @param {(x:number,y:number)=>boolean} [o.pattern]
   * @param {object} [o.symmetry]  {h, v, x, y}
   * @param {boolean} [o.wrap]     타일 모드
   * @param {boolean} [o.perfect]  픽셀 퍼펙트
   * @param {number} [o.target]    replace 모드에서 바꿀 색
   * @param {(c:number)=>number} [o.shade]
   * @param {(x:number,y:number)=>number} [o.colorAt]  픽셀마다 다른 색을 칠할 때
   */
  constructor(doc, o) {
    const { layer, state, frame } = doc;
    this.doc = doc;
    this.o = { opacity: 100, ink: 'normal', ...o };
    this.w = state.w;
    this.h = state.h;
    this.before = state;
    this.cel = expandCel(celAt(layer, frame), this.w, this.h);
    this.base = this.cel.px.slice();
    this.count = new Uint16Array(this.w * this.h);
    this.touched = [];
    this.sel = state.sel?.mask ?? null;
    this.lockAlpha = layer.lockAlpha || o.lockAlpha;
    this.path = [];
    this.last = null;
    this.stamp = null;
    this.dirty = null;
    this.next = updateLayer(state, layer.id, (l) => withCel(l, frame, this.cel));
    this.ink = this.makeInk();
    /** true면 이미 칠한 픽셀도 지금 색으로 덮는다(도형의 칠 위에 선을 그을 때). */
    this.overwrite = false;
    doc.setPreview(this.next, rect(0, 0, 0, 0));
  }

  setColor(color) {
    this.o.color = color;
    this.ink = this.makeInk();
  }

  makeInk() {
    const { opacity, target, shade, color } = this.o;
    const ink = color === 0 && this.o.ink !== 'shade' ? 'erase' : this.o.ink;
    const a = Math.round((opacity / 100) * (ink === 'erase' ? 255 : color >>> 24));
    const c = ((color & 0xffffff) | (a << 24)) >>> 0;
    const lock = this.lockAlpha;
    const over = (b) => this.blendColor(b, c);
    switch (ink) {
      case 'erase':
        return (b) => {
          if (lock) return b;
          const na = Math.round((b >>> 24) * (1 - opacity / 100));
          return na ? ((b & 0xffffff) | (na << 24)) >>> 0 : 0;
        };
      case 'behind':
        return (b) => (lock ? b : overPixel(c, b));
      case 'replace':
        return (b) => (sameColor(b, target, 0) ? over(b) : b);
      case 'shade':
        return (b) => (b >>> 24 ? shade(b) : b);
      default:
        return over;
    }
  }

  blendColor(b, c) {
    if (!this.lockAlpha) return overPixel(b, c);
    const ba = b >>> 24;
    return ba === 0 ? b : ((overPixel((b | 0xff000000) >>> 0, c) & 0xffffff) | (ba << 24)) >>> 0;
  }

  // ── 픽셀 표시 ───────────────────────────────────────────────

  mark(x, y, delta = 1) {
    const { symmetry, wrap, pattern, colorAt } = this.o;
    mirrorPoint(x, y, symmetry, (px, py) => {
      if (wrap) {
        px = mod(px, this.w);
        py = mod(py, this.h);
      } else if (px < 0 || py < 0 || px >= this.w || py >= this.h) return;
      const i = py * this.w + px;
      if (this.sel && !this.sel[i]) return;
      if (pattern && !pattern(px, py)) return;
      const n = this.count[i];
      const m = n + delta;
      if (m < 0 || m > 65535) return;
      this.count[i] = m;
      if ((n > 0) === (m > 0) && !this.overwrite) return;
      const bi = (py - this.cel.y) * this.cel.w + (px - this.cel.x);
      if (m === 0) this.cel.px[bi] = this.base[bi];
      else if (colorAt) this.cel.px[bi] = this.blendColor(this.base[bi], colorAt(px, py));
      else this.cel.px[bi] = this.ink(this.base[bi]);
      if (n === 0) this.touched.push(i);
      const d = this.dirty;
      if (!d) this.dirty = rect(px, py, px + 1, py + 1);
      else {
        if (px < d.x0) d.x0 = px;
        if (py < d.y0) d.y0 = py;
        if (px >= d.x1) d.x1 = px + 1;
        if (py >= d.y1) d.y1 = py + 1;
      }
    });
  }

  span(y, l, r) {
    for (let x = l; x <= r; x++) this.mark(x, y);
  }

  stampAt(x, y, delta = 1) {
    for (const [dx, dy] of this.stamp.pts) this.mark(x + dx, y + dy, delta);
  }

  // ── 자유곡선 ────────────────────────────────────────────────

  place(x, y) {
    const path = this.path;
    path.push([x, y, this.stamp]);
    this.stampAt(x, y);
    if (!this.o.perfect) return;
    const n = path.length;
    if (n >= 3 && isCorner(path[n - 3], path[n - 2], path[n - 1])) {
      const [cx, cy, stamp] = path[n - 2];
      for (const [dx, dy] of stamp.pts) this.mark(cx + dx, cy + dy, -1);
      path.splice(n - 2, 1);
    }
  }

  lineTo(x, y, stamp) {
    this.stamp = stamp;
    if (!this.last) this.place(x, y);
    else {
      const [lx, ly] = this.last;
      let first = true;
      plotLine(lx, ly, x, y, (px, py) => {
        if (!first) this.place(px, py);
        first = false;
      });
    }
    this.last = [x, y];
  }

  /** 도형처럼 매번 처음부터 다시 그릴 때 지금까지 칠한 것을 지운다. */
  reset() {
    for (const i of this.touched) {
      if (!this.count[i]) continue;
      this.count[i] = 0;
      const x = i % this.w;
      const y = (i - x) / this.w;
      const bi = (y - this.cel.y) * this.cel.w + (x - this.cel.x);
      this.cel.px[bi] = this.base[bi];
      this.dirty = rectUnion(this.dirty, rect(x, y, x + 1, y + 1));
    }
    this.touched.length = 0;
    this.path.length = 0;
    this.last = null;
  }

  /** 바뀐 부분을 화면에 알린다. */
  flush() {
    if (!this.dirty) return;
    this.doc.touch(this.dirty);
    this.dirty = null;
  }

  finish(label) {
    this.flush();
    let changed = false;
    for (const i of this.touched) {
      if (!this.count[i]) continue;
      const x = i % this.w;
      const y = (i - x) / this.w;
      const bi = (y - this.cel.y) * this.cel.w + (x - this.cel.x);
      if (this.cel.px[bi] !== this.base[bi]) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      this.doc.clearPreview();
      return false;
    }
    const { layer, frame } = this.doc;
    const cel = trimCel(this.cel);
    this.doc.commit(label, updateLayer(this.before, layer.id, (l) => withCel(l, frame, cel)));
    return true;
  }

  cancel() {
    this.flush();
    this.doc.clearPreview();
  }
}
