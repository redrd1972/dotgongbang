// 그림을 바꾸는 도구: 붓, 채우기, 둘러싸고 칠하기, 그라데이션, 도형

import { Stroke, brushPoint, brushStamp, mirrorPoint } from './brush.js';
import {
  enclosedRegion, ellipseSpans, floodRegion, growMask, pixelPerfect, plotEvenLine, plotLine, polygonSpans, quadPoints,
  roundRectSpans,
} from '../core/raster.js';
import { polygonMask } from '../core/selection.js';
import { ditherById, patternById } from '../core/pattern.js';
import { mixColor, shadeColor } from '../core/color.js';
import { renderFrame } from '../core/compositor.js';
import { celAt, celPixels } from '../core/state.js';
import { clamp, lerp, onNextFrame } from '../core/util.js';

const patternTest = (id) => (id && id !== 'solid' ? patternById(id).test : null);

/** 채우기·자동 선택이 경계를 읽을 이미지 */
export function referenceImage(doc, ref) {
  const { state, frame } = doc;
  if (ref === 'all') return renderFrame(state, frame, { skipDraft: true, skipPaper: true });
  if (ref === 'reference') {
    return renderFrame(state, frame, { skipPaper: true, filter: (l) => l.reference });
  }
  return celPixels(celAt(doc.layer, frame), state.w, state.h);
}

const edgeCache = new WeakMap();

/** 붓 자국의 테두리 선분(캔버스 단위) */
function stampEdges(stamp) {
  if (edgeCache.has(stamp)) return edgeCache.get(stamp);
  const has = new Set(stamp.pts.map(([x, y]) => `${x},${y}`));
  const edges = [];
  for (const [x, y] of stamp.pts) {
    if (!has.has(`${x},${y - 1}`)) edges.push([x, y, x + 1, y]);
    if (!has.has(`${x},${y + 1}`)) edges.push([x, y + 1, x + 1, y + 1]);
    if (!has.has(`${x - 1},${y}`)) edges.push([x, y, x, y + 1]);
    if (!has.has(`${x + 1},${y}`)) edges.push([x + 1, y, x + 1, y + 1]);
  }
  edgeCache.set(stamp, edges);
  return edges;
}

/** 커서 자리에 붓이 칠할 픽셀을 보여 준다. */
export function drawFootprint(g, view, stamp, x, y, { color = null, sym = null } = {}) {
  const spots = [[x, y]];
  if (sym) {
    // 대칭 위치는 자국의 왼쪽 위 픽셀을 기준으로 뒤집는다.
    const flips = [];
    if (sym.h) flips.push([-1, 1]);
    if (sym.v) flips.push([1, -1]);
    if (sym.h && sym.v) flips.push([-1, -1]);
    for (const [fx, fy] of flips) spots.push([x, y, fx, fy]);
  }
  view.inDoc(g, () => {
    if (color && stamp.size <= 24) {
      g.fillStyle = color;
      g.beginPath();
      for (const [dx, dy] of stamp.pts) g.rect(x + dx, y + dy, 1, 1);
      g.fill();
    }
    g.beginPath();
    for (const [sx, sy, fx = 1, fy = 1] of spots) {
      const mx = (v) => (fx < 0 ? 2 * sym.x - (sx + v) : sx + v);
      const my = (v) => (fy < 0 ? 2 * sym.y - (sy + v) : sy + v);
      for (const [ax, ay, bx, by] of stampEdges(stamp)) {
        g.moveTo(mx(ax), my(ay));
        g.lineTo(mx(bx), my(by));
      }
    }
  });
  view.strokeContrast(g);
}

function makeShade(app, dir, p) {
  if (p.shadeBy === 'set') {
    const colors = app.setColors;
    const index = new Map(colors.map((c, i) => [c & 0xffffff, i]));
    return (c) => {
      const next = colors[(index.get(c & 0xffffff) ?? -99) + dir];
      return next === undefined ? c : ((next & 0xffffff) | (c & 0xff000000)) >>> 0;
    };
  }
  const cache = new Map();
  return (c) => {
    if (!cache.has(c)) cache.set(c, shadeColor(c, (dir * p.amount) / 100, p.hue));
    return cache.get(c);
  };
}

// ── 붓 ───────────────────────────────────────────────────────────

export class BrushTool {
  constructor(app) {
    this.app = app;
    this.stroke = null;
    this.end = null;
    this.hoverAt = null;
  }

  get busy() {
    return Boolean(this.stroke);
  }

  get p() {
    return this.app.params;
  }

  stampFor(e) {
    const { size, shape = 'round', pressure } = this.p;
    const n = pressure && e.pen ? Math.max(1, Math.round(size * e.pressure)) : size;
    return brushStamp(shape, n);
  }

  down(e) {
    const { app } = this;
    const { doc, sub } = app;
    if (!app.canPaint()) return;
    const p = this.p;
    const o = {
      color: sub.erase ? 0 : app.paintColor,
      opacity: p.opacity ?? 100,
      ink: p.ink ?? 'normal',
      pattern: patternTest(p.pattern),
      symmetry: app.symmetryFor(doc),
      wrap: app.settings.wrap,
      perfect: p.perfect && !sub.shade,
      target: app.subColor,
    };
    if (sub.shade) {
      o.ink = 'shade';
      o.color = 0xff000000;
      o.shade = makeShade(app, sub.shade, p);
    }
    this.stroke = new Stroke(doc, o);
    this.smooth = { x: e.x, y: e.y };
    if (sub.spray) {
      this.sprayAt = [e.x, e.y];
      this.spray(e.x, e.y);
      this.stroke.flush();
      this.timer = setInterval(() => {
        this.spray(...this.sprayAt);
        this.stroke.flush();
      }, 30);
      return;
    }
    const stamp = this.stampFor(e);
    const [x, y] = brushPoint(e.x, e.y, stamp.size);
    if (e.shift && this.end?.doc === doc) this.stroke.lineTo(this.end.x, this.end.y, stamp);
    this.stroke.lineTo(x, y, stamp);
    this.stroke.flush();
  }

  move(e) {
    if (!this.stroke) return;
    if (this.app.sub.spray) {
      // 빠르게 움직여도 끊기지 않도록 지나온 길에도 고르게 뿌린다.
      const [x0, y0] = this.sprayAt;
      const steps = Math.floor(Math.hypot(e.x - x0, e.y - y0) / Math.max(1, this.p.size / 5));
      for (let i = 1; i <= steps; i++) this.spray(lerp(x0, e.x, i / steps), lerp(y0, e.y, i / steps));
      if (steps) {
        this.sprayAt = [e.x, e.y];
        this.stroke.flush();
      }
      return;
    }
    const level = this.p.stabilize ?? 0;
    const k = 1 / (1 + level * 0.45);
    for (const c of e.points) {
      this.smooth.x += (c.x - this.smooth.x) * k;
      this.smooth.y += (c.y - this.smooth.y) * k;
      const stamp = this.stampFor(c);
      const [x, y] = brushPoint(this.smooth.x, this.smooth.y, stamp.size);
      this.stroke.lineTo(x, y, stamp);
    }
    this.stroke.flush();
  }

  up(e) {
    if (!this.stroke) return;
    clearInterval(this.timer);
    if (!this.app.sub.spray) {
      // 손떨림 보정으로 뒤처진 만큼 마지막에 따라잡는다.
      const stamp = this.stroke.stamp ?? this.stampFor(e);
      const [x, y] = brushPoint(e.x, e.y, stamp.size);
      if ((this.p.stabilize ?? 0) > 0) this.stroke.lineTo(x, y, stamp);
      this.end = { doc: this.app.doc, x: this.stroke.last[0], y: this.stroke.last[1] };
    }
    const stroke = this.stroke;
    this.stroke = null;
    const { sub } = this.app;
    if (stroke.finish(sub.name) && !sub.erase && !sub.shade) this.app.rememberColor();
  }

  spray(x, y) {
    const { size, density } = this.p;
    const r = size / 2;
    const n = Math.max(1, Math.round(((density / 100) * r * r * Math.PI) / 9));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      this.stroke.mark(Math.floor(x + Math.cos(a) * d), Math.floor(y + Math.sin(a) * d));
    }
  }

  cancel() {
    clearInterval(this.timer);
    this.stroke?.cancel();
    this.stroke = null;
  }

  hover(e) {
    this.hoverAt = e;
  }

  overlay(g, view) {
    const e = this.hoverAt;
    if (!e) return;
    const { app } = this;
    const p = this.p;
    const spray = app.sub.spray;
    const stamp = spray ? brushStamp('round', p.size) : this.stampFor(e);
    const [x, y] = brushPoint(e.x, e.y, stamp.size);
    const erase = app.sub.erase || app.paintColor === 0;
    const plain = !this.stroke && !erase && !app.sub.shade && !spray && (!p.pattern || p.pattern === 'solid');
    drawFootprint(g, view, stamp, x, y, { color: plain ? app.paintCss : null, sym: app.symmetryFor(app.doc) });
    if (e.shift && !this.stroke && this.end?.doc === app.doc && !spray) {
      const half = stamp.size % 2 ? 0.5 : 0;
      view.inDoc(g, () => {
        g.beginPath();
        g.moveTo(this.end.x + half, this.end.y + half);
        g.lineTo(x + half, y + half);
      });
      view.strokeContrast(g);
    }
  }
}

// ── 채우기 ───────────────────────────────────────────────────────

export class FillTool {
  constructor(app) {
    this.app = app;
    this.stroke = null;
  }

  get busy() {
    return Boolean(this.stroke);
  }

  down(e) {
    const { app } = this;
    if (!app.canPaint()) return;
    const { doc } = app;
    const p = app.params;
    this.image = referenceImage(doc, p.ref ?? 'layer');
    this.done = new Uint8Array(doc.w * doc.h);
    this.stroke = new Stroke(doc, { color: app.paintColor, opacity: p.opacity, pattern: patternTest(p.pattern) });
    this.pour(e);
  }

  pour(e) {
    const { doc, params: p, sub } = this.app;
    const { w, h } = doc;
    const x = Math.floor(e.x);
    const y = Math.floor(e.y);
    if (x < 0 || y < 0 || x >= w || y >= h || this.done[y * w + x]) return;
    const found = floodRegion(this.image, w, h, x, y, {
      tolerance: p.tolerance,
      diagonal: p.diagonal,
      contiguous: sub.contiguous,
      limit: doc.state.sel?.mask ?? null,
    });
    if (!found) return;
    const mask = p.grow ? growMask(found.mask, w, h, p.grow) : found.mask;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i] || this.done[i]) continue;
      this.done[i] = 1;
      this.stroke.mark(i % w, Math.floor(i / w));
    }
    this.stroke.flush();
  }

  // 누른 채 끌면 지나간 영역도 이어서 채운다.
  move(e) {
    if (this.stroke && this.app.sub.contiguous) this.pour(e);
  }

  up() {
    const stroke = this.stroke;
    this.stroke = null;
    if (stroke?.finish(this.app.sub.name)) this.app.rememberColor();
  }

  cancel() {
    this.stroke?.cancel();
    this.stroke = null;
  }
}

export class EncloseTool {
  constructor(app) {
    this.app = app;
    this.points = null;
  }

  get busy() {
    return Boolean(this.points);
  }

  down(e) {
    if (this.app.canPaint()) this.points = [[e.x, e.y]];
  }

  move(e) {
    if (this.points) for (const c of e.points) this.points.push([c.x, c.y]);
  }

  up() {
    const { app } = this;
    const points = this.points;
    this.points = null;
    if (!points || points.length < 3) return;
    const { doc, params: p } = app;
    const { w, h } = doc;
    const area = polygonMask(w, h, points);
    const mask = enclosedRegion(referenceImage(doc, p.ref), w, h, area);
    const stroke = new Stroke(doc, { color: app.paintColor, opacity: p.opacity, pattern: patternTest(p.pattern) });
    for (let i = 0; i < mask.length; i++) if (mask[i]) stroke.mark(i % w, Math.floor(i / w));
    if (stroke.finish(app.sub.name)) app.rememberColor();
    else app.toast('둘러싼 범위 안에 선으로 막힌 빈 곳이 없습니다.');
  }

  cancel() {
    this.points = null;
  }

  overlay(g, view) {
    if (!this.points) return;
    view.inDoc(g, () => {
      g.beginPath();
      this.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    });
    view.strokeContrast(g);
  }
}

// ── 그라데이션 ───────────────────────────────────────────────────

export class GradientTool {
  constructor(app) {
    this.app = app;
    this.stroke = null;
    this.refresh = onNextFrame(() => this.redraw());
  }

  get busy() {
    return Boolean(this.stroke);
  }

  down(e) {
    const { app } = this;
    if (!app.canPaint()) return;
    const { doc, params: p } = app;
    const { w, h } = doc;
    this.from = [e.x, e.y];
    this.to = [e.x, e.y];
    this.region = null;
    if (p.area === 'same') {
      const x = Math.floor(e.x);
      const y = Math.floor(e.y);
      this.region = floodRegion(referenceImage(doc, 'layer'), w, h, x, y)?.mask ?? null;
      if (!this.region) return;
    }
    const start = app.paintColor || app.subColor;
    const end = p.to === 'clear' ? (start & 0xffffff) >>> 0 : app.subColor;
    const ramp = Array.from({ length: p.steps }, (_, i) => mixColor(start, end, i / (p.steps - 1)));
    const { at } = ditherById(p.dither);
    this.colorAt = (x, y) => {
      const v = this.ratio(x + 0.5, y + 0.5) * (ramp.length - 1);
      const k = Math.min(ramp.length - 1, Math.floor(v));
      return ramp[k + (k < ramp.length - 1 && v - k > at(x, y) ? 1 : 0)];
    };
    this.stroke = new Stroke(doc, { color: start, colorAt: (x, y) => this.colorAt(x, y) });
  }

  ratio(x, y) {
    const [ax, ay] = this.from;
    const dx = this.to[0] - ax;
    const dy = this.to[1] - ay;
    const len2 = dx * dx + dy * dy || 1;
    if (this.app.params.form === 'radial') return clamp(Math.hypot(x - ax, y - ay) / Math.sqrt(len2), 0, 1);
    return clamp(((x - ax) * dx + (y - ay) * dy) / len2, 0, 1);
  }

  move(e) {
    if (!this.stroke) return;
    this.to = [e.x, e.y];
    if (e.shift) {
      const dx = e.x - this.from[0];
      const dy = e.y - this.from[1];
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const d = Math.hypot(dx, dy);
      this.to = [this.from[0] + Math.cos(a) * d, this.from[1] + Math.sin(a) * d];
    }
    this.refresh();
  }

  redraw() {
    const { stroke } = this;
    if (!stroke) return;
    stroke.reset();
    const { w, h } = stroke;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (!this.region || this.region[i]) stroke.mark(x, y);
    stroke.flush();
  }

  up() {
    if (!this.stroke) return;
    const moved = Math.hypot(this.to[0] - this.from[0], this.to[1] - this.from[1]) >= 1;
    if (moved) this.redraw();
    const stroke = this.stroke;
    this.stroke = null;
    if (moved) {
      if (stroke.finish('그라데이션')) this.app.rememberColor();
    } else {
      stroke.cancel();
      this.app.toast('누른 채 끌어서 그라데이션의 방향과 길이를 정해 주세요.');
    }
  }

  cancel() {
    this.stroke?.cancel();
    this.stroke = null;
  }

  overlay(g, view) {
    if (!this.stroke) return;
    view.inDoc(g, () => {
      g.beginPath();
      g.moveTo(...this.from);
      g.lineTo(...this.to);
    });
    view.strokeContrast(g);
    view.drawHandle(g, this.from[0], this.from[1]);
    view.drawHandle(g, this.to[0], this.to[1]);
  }
}

// ── 도형 ─────────────────────────────────────────────────────────

/** 가로:세로가 1:0, 2:1, 1:1, 1:2, 0:1 가운데 가장 가까운 방향으로 맞춘다. */
export function snapDotAngle(x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const sx = Math.sign(dx) || 1;
  const sy = Math.sign(dy) || 1;
  const angle = (Math.atan2(ay, ax) * 180) / Math.PI;
  if (angle < 13.3) return [x1, y0];
  if (angle > 76.7) return [x0, y1];
  if (angle >= 35.8 && angle <= 54.2) {
    const n = Math.max(ax, ay);
    return [x0 + sx * n, y0 + sy * n];
  }
  if (angle < 35.8) {
    const rows = Math.max(1, Math.round((ax + 1) / 2));
    return [x0 + sx * (rows * 2 - 1), y0 + sy * (rows - 1)];
  }
  const cols = Math.max(1, Math.round((ay + 1) / 2));
  return [x0 + sx * (cols - 1), y0 + sy * (cols * 2 - 1)];
}

export class FigureTool {
  constructor(app) {
    this.app = app;
    this.stroke = null;
    this.points = null;
    this.bend = null;
    this.refresh = onNextFrame(() => this.redraw());
  }

  get busy() {
    return Boolean(this.stroke);
  }

  get form() {
    return this.app.sub.form;
  }

  begin() {
    const { app } = this;
    if (!app.canPaint()) return false;
    const { doc, params: p } = app;
    this.stroke = new Stroke(doc, {
      color: app.paintColor,
      opacity: p.opacity,
      pattern: patternTest(p.pattern),
      symmetry: app.symmetryFor(doc),
      wrap: app.settings.wrap,
    });
    this.stroke.overwrite = true;
    this.color = app.paintColor;
    this.second = app.subColor;
    return true;
  }

  point(e) {
    return brushPoint(e.x, e.y, ['line', 'curve', 'poly'].includes(this.form) ? this.app.params.size : 1);
  }

  down(e) {
    if (this.form === 'poly') {
      const pt = this.point(e);
      if (!this.points) {
        if (!this.begin()) return;
        this.points = [pt, pt];
      } else {
        const last = this.points[this.points.length - 2];
        if (last[0] === pt[0] && last[1] === pt[1]) {
          this.finishPoly();
          return;
        }
        this.points[this.points.length - 1] = pt;
        this.points.push(pt);
      }
      this.redraw();
      return;
    }
    if (this.bend) {
      this.bend = [e.x, e.y];
      this.commit();
      return;
    }
    if (!this.begin()) return;
    this.a = this.point(e);
    this.b = this.a;
    this.redraw();
  }

  move(e) {
    if (!this.stroke) return;
    this.track(e);
    this.refresh();
  }

  track(e) {
    if (this.points) {
      let pt = this.point(e);
      const prev = this.points[this.points.length - 2];
      if (e.shift) pt = snapDotAngle(prev[0], prev[1], pt[0], pt[1]);
      this.points[this.points.length - 1] = pt;
      return;
    }
    if (this.bend) {
      this.bend = [e.x, e.y];
      return;
    }
    this.b = this.point(e);
    this.shift = e.shift;
    this.center = e.alt;
  }

  hover(e) {
    // 꺾은선과 곡선은 버튼을 떼고 움직이는 동안에도 모양이 따라온다.
    if (this.stroke && (this.points || this.bend)) {
      this.track(e);
      this.refresh();
    }
  }

  up(e) {
    if (!this.stroke || this.points || this.bend) return;
    this.track(e);
    if (this.form === 'curve') {
      if (this.a[0] === this.b[0] && this.a[1] === this.b[1]) {
        this.cancel();
        return;
      }
      this.bend = [(this.a[0] + this.b[0]) / 2, (this.a[1] + this.b[1]) / 2];
      this.app.setHint('마우스를 움직여 휘고, 클릭해서 확정하세요');
      return;
    }
    this.commit();
  }

  commit() {
    this.redraw();
    const stroke = this.stroke;
    this.stroke = null;
    this.bend = null;
    this.points = null;
    this.app.setHint('');
    if (stroke?.finish(this.app.sub.name)) this.app.rememberColor();
  }

  finishPoly() {
    this.points.pop();
    if (this.points.length < 2) this.cancel();
    else this.commit();
  }

  key(e) {
    if (!this.points) return false;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') this.finishPoly();
    else if (e.code === 'Backspace') {
      if (this.points.length > 2) this.points.splice(this.points.length - 2, 1);
      else this.cancel();
      this.redraw();
    } else return false;
    return true;
  }

  cancel() {
    this.stroke?.cancel();
    this.stroke = null;
    this.points = null;
    this.bend = null;
    this.app.setHint('');
  }

  /** 끌어 놓은 두 점을 사각형으로. Shift 정사각형, Alt 가운데 기준 */
  box() {
    let [x0, y0] = this.a;
    let [x1, y1] = this.b;
    if (this.shift) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      x1 = x0 + (x1 < x0 ? -n : n);
      y1 = y0 + (y1 < y0 ? -n : n);
    }
    if (this.center) {
      x0 = 2 * this.a[0] - x1;
      y0 = 2 * this.a[1] - y1;
    }
    return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  }

  redraw() {
    const { stroke, app } = this;
    if (!stroke) return;
    const p = app.params;
    stroke.reset();
    stroke.stamp = brushStamp(p.shape ?? 'round', p.size);
    stroke.setColor(this.color);

    if (this.form === 'line') {
      let [x1, y1] = this.b;
      if (this.shift) [x1, y1] = snapDotAngle(this.a[0], this.a[1], x1, y1);
      (p.even ? plotEvenLine : plotLine)(this.a[0], this.a[1], x1, y1, (x, y) => stroke.stampAt(x, y));
      app.setHint(`${Math.abs(x1 - this.a[0]) + 1} × ${Math.abs(y1 - this.a[1]) + 1}`);
    } else if (this.form === 'curve') {
      this.drawCurve(stroke, p);
    } else if (this.form === 'poly') {
      this.drawPoly(stroke, p);
    } else {
      const [x0, y0, x1, y1] = this.box();
      this.drawBox(stroke, p, x0, y0, x1, y1);
      app.setHint(`${x1 - x0 + 1} × ${y1 - y0 + 1}`);
    }
    stroke.flush();
  }

  drawCurve(stroke, p) {
    const [x0, y0] = this.a;
    const [x1, y1] = this.b;
    // 커서가 곡선의 가운데를 지나도록 조절점을 두 배로 당긴다.
    const cx = this.bend ? 2 * this.bend[0] - (x0 + x1) / 2 : (x0 + x1) / 2;
    const cy = this.bend ? 2 * this.bend[1] - (y0 + y1) / 2 : (y0 + y1) / 2;
    let pts = quadPoints(x0, y0, cx, cy, x1, y1);
    if (p.perfect) pts = pixelPerfect(pts);
    for (const [x, y] of pts) stroke.stampAt(x, y);
  }

  drawPoly(stroke, p) {
    const pts = this.points;
    const open = pts.slice(0, pts.length - 1).length < 2;
    if (p.closed && p.paint !== 'line' && !open) {
      stroke.setColor(p.paint === 'both' ? this.second : this.color);
      polygonSpans(pts.map(([x, y]) => [x + 0.5, y + 0.5]), stroke.h, (y, l, r) => stroke.span(y, l, r));
      stroke.setColor(this.color);
    }
    const n = pts.length - (p.closed && !open ? 0 : 1);
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      plotLine(a[0], a[1], b[0], b[1], (x, y) => stroke.stampAt(x, y));
    }
  }

  drawBox(stroke, p, x0, y0, x1, y1) {
    const t = p.size;
    const spans = (inset, fn) => {
      const ax = x0 + inset;
      const ay = y0 + inset;
      const bx = x1 - inset;
      const by = y1 - inset;
      if (bx < ax || by < ay) return;
      if (this.form === 'ellipse') ellipseSpans(ax, ay, bx, by, fn);
      else roundRectSpans(ax, ay, bx, by, Math.max(0, (p.radius ?? 0) - inset), fn);
    };
    if (p.paint !== 'line') {
      stroke.setColor(p.paint === 'both' ? this.second : this.color);
      spans(0, (y, l, r) => stroke.span(y, l, r));
      stroke.setColor(this.color);
    }
    if (p.paint === 'fill') return;

    const outer = new Map();
    spans(0, (y, l, r) => outer.set(y, [l, r]));
    if (t === 1) {
      // 바깥과 상하좌우로 맞닿은 픽셀만 남기면 모서리가 뭉치지 않는 1px 선이 된다.
      const inside = (x, y) => {
        const s = outer.get(y);
        return Boolean(s) && x >= s[0] && x <= s[1];
      };
      for (const [y, [l, r]] of outer) {
        for (let x = l; x <= r; x++) {
          if (x === l || x === r || !inside(x, y - 1) || !inside(x, y + 1)) stroke.mark(x, y);
        }
      }
      return;
    }
    const inner = new Map();
    spans(t, (y, l, r) => inner.set(y, [l, r]));
    for (const [y, [l, r]] of outer) {
      const hole = inner.get(y);
      if (!hole) stroke.span(y, l, r);
      else {
        stroke.span(y, l, hole[0] - 1);
        stroke.span(y, hole[1] + 1, r);
      }
    }
  }

  overlay(g, view) {
    if (this.stroke || !this.app.doc) return;
    const e = this.app.view?.pointer;
    if (!e) return;
    const p = this.app.params;
    const thin = !['line', 'curve', 'poly'].includes(this.form);
    const stamp = brushStamp(thin ? 'round' : p.shape, thin ? 1 : p.size);
    const [x, y] = this.point(e);
    drawFootprint(g, view, stamp, x, y, { sym: this.app.symmetryFor(this.app.doc) });
  }
}

export { mirrorPoint };
