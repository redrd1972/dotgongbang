// 캔버스 화면: 그림·격자·선택 범위를 그리고, 마우스와 펜 입력을 도구에 넘긴다.
// zoom은 그림 1픽셀이 화면의 실제 픽셀 몇 개인지다(1 = 100%).

import { h } from './dom.js';
import { FrameCache } from './frame-cache.js';
import { composite } from '../core/blend.js';
import { changedRegion, frameSignature, renderFrame } from '../core/compositor.js';
import { luminance, pack, parseHex } from '../core/color.js';
import { selectionEdges } from '../core/selection.js';
import { clamp, onNextFrame, rect, rectEmpty, rectUnion } from '../core/util.js';

export const ZOOM_LEVELS = [0.0625, 0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];

const CHECKERS = { light: ['#ffffff', '#dcdcdc'], mid: ['#b4b4b4', '#9c9c9c'], dark: ['#4a4a4a', '#3c3c3c'] };

const DRAWING = new Set(['brush', 'fill', 'enclose', 'gradient', 'figure']);

const CROSS = (() => {
  const line = 'M12 2v6M12 16v6M2 12h6M16 12h6';
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' fill='none'><path d='${line}' stroke='white' stroke-width='3'/><path d='${line}' stroke='black' stroke-width='1'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, crosshair`;
})();

export class CanvasView {
  constructor(app) {
    this.app = app;
    app.view = this;
    this.base = h('canvas.base');
    this.over = h('canvas.over');
    this.el = h('div.viewport', this.base, this.over);
    this.bctx = this.base.getContext('2d');
    this.octx = this.over.getContext('2d');
    this.image = document.createElement('canvas');
    this.ictx = this.image.getContext('2d');
    this.cache = new FrameCache();
    this.size = { width: 0, height: 0 };
    this.dpr = 1;
    this.region = null;
    this.whole = true;
    this.drawn = null;
    this.viewDirty = true;
    this.pointer = null;
    this.active = null;
    this.releasedAt = -Infinity;
    this.space = false;
    this.mods = { shift: false, ctrl: false, alt: false };
    this.touches = new Map();
    this.schedule = onNextFrame(() => this.draw());

    new ResizeObserver(() => this.resize()).observe(this.el);
    this.bindApp();
    this.bindInput();
    setInterval(() => {
      if (this.app.doc?.shown.sel && this.app.settings.showSelection && !this.app.doc.playing) this.redrawOverlay();
    }, 110);
  }

  bindApp() {
    const { app } = this;
    app.on('docs', () => this.onDoc());
    app.on('pixels', (region) => this.invalidate(region));
    for (const type of ['state', 'frame', 'play']) app.on(type, () => this.invalidate(null));
    app.on('active', () => this.invalidate(null));
    app.on('settings', () => this.invalidate(null));
    for (const type of ['tool', 'params', 'color', 'session']) {
      app.on(type, () => {
        this.updateCursor();
        this.redrawOverlay();
      });
    }
  }

  onDoc() {
    const { doc } = this.app;
    if (doc && this.size.width) this.refit();
    this.invalidate(null);
    this.updateCursor();
    this.app.emit('view');
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.dpr = dpr;
    this.size = { width: r.width, height: r.height };
    for (const c of [this.base, this.over]) {
      c.width = Math.max(1, Math.round(r.width * dpr));
      c.height = Math.max(1, Math.round(r.height * dpr));
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
    }
    const { doc } = this.app;
    if (doc && r.width > 0) this.refit();
    this.viewDirty = true;
    // 크기를 바꾸면 캔버스가 비므로 깜빡이지 않게 바로 그린다.
    this.draw();
    this.app.emit('view');
  }

  // ── 좌표 변환 ───────────────────────────────────────────────

  /** 캔버스 좌표 → 화면의 실제 픽셀 */
  matrix() {
    const { zoom, cx, cy, rot, flipX, flipY } = this.app.doc.view;
    const rad = (rot * Math.PI) / 180;
    const straight = rot % 90 === 0;
    const cos = straight ? Math.round(Math.cos(rad)) : Math.cos(rad);
    const sin = straight ? Math.round(Math.sin(rad)) : Math.sin(rad);
    const kx = zoom * (flipX ? -1 : 1);
    const ky = zoom * (flipY ? -1 : 1);
    const a = kx * cos;
    const b = kx * sin;
    const c = -ky * sin;
    const d = ky * cos;
    let e = this.base.width / 2 - a * cx - c * cy;
    let f = this.base.height / 2 - b * cx - d * cy;
    if (straight) {
      e = Math.round(e);
      f = Math.round(f);
    }
    return { a, b, c, d, e, f };
  }

  toScreen(x, y) {
    const m = this.matrix();
    return [(m.a * x + m.c * y + m.e) / this.dpr, (m.b * x + m.d * y + m.f) / this.dpr];
  }

  toDoc(sx, sy) {
    const m = this.matrix();
    const det = m.a * m.d - m.b * m.c;
    const px = sx * this.dpr - m.e;
    const py = sy * this.dpr - m.f;
    return [(m.d * px - m.c * py) / det, (m.a * py - m.b * px) / det];
  }

  /** 캔버스 단위로 경로를 만들게 해 준다. 선은 부른 쪽에서 긋는다. */
  inDoc(g, fn) {
    const m = this.matrix();
    g.save();
    g.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    fn();
    g.restore();
  }

  strokeContrast(g) {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.lineWidth = 3 * this.dpr;
    g.strokeStyle = 'rgba(0,0,0,.45)';
    g.stroke();
    g.lineWidth = this.dpr;
    g.strokeStyle = '#fff';
    g.stroke();
    g.restore();
  }

  drawHandle(g, x, y) {
    const [sx, sy] = this.toScreen(x, y);
    const r = 3.5;
    g.save();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#fff';
    g.strokeStyle = '#1d2430';
    g.lineWidth = 1;
    g.beginPath();
    g.rect(Math.round(sx - r) + 0.5, Math.round(sy - r) + 0.5, r * 2, r * 2);
    g.fill();
    g.stroke();
    g.restore();
  }

  // ── 보는 위치 ───────────────────────────────────────────────

  changed() {
    this.viewDirty = true;
    this.schedule();
    this.app.emit('view');
  }

  panBy(dx, dy) {
    const { view } = this.app.doc;
    const [x0, y0] = this.toDoc(0, 0);
    const [x1, y1] = this.toDoc(dx, dy);
    view.cx -= x1 - x0;
    view.cy -= y1 - y0;
    // 그림을 화면 밖으로 완전히 잃어버리지 않게 한다.
    view.cx = clamp(view.cx, -this.app.doc.w, this.app.doc.w * 2);
    view.cy = clamp(view.cy, -this.app.doc.h, this.app.doc.h * 2);
    view.fitted = false;
    this.changed();
  }

  centerOn(x, y) {
    const { doc } = this.app;
    doc.view.cx = clamp(x, 0, doc.w);
    doc.view.cy = clamp(y, 0, doc.h);
    doc.view.fitted = false;
    this.changed();
  }

  zoomAt(sx, sy, zoom, [x, y] = this.toDoc(sx, sy)) {
    const { view } = this.app.doc;
    view.zoom = clamp(zoom, ZOOM_LEVELS[0], ZOOM_LEVELS[ZOOM_LEVELS.length - 1]);
    const [nx, ny] = this.toDoc(sx, sy);
    view.cx += x - nx;
    view.cy += y - ny;
    view.fitted = false;
    this.changed();
  }

  zoomStep(dir, sx = this.size.width / 2, sy = this.size.height / 2) {
    const { zoom } = this.app.doc.view;
    const next = dir > 0 ? ZOOM_LEVELS.find((z) => z > zoom * 1.001) : ZOOM_LEVELS.findLast((z) => z < zoom * 0.999);
    if (next) this.zoomAt(sx, sy, next);
  }

  setZoom(zoom) {
    this.zoomAt(this.size.width / 2, this.size.height / 2, zoom);
  }

  fit() {
    const { doc } = this.app;
    const { view } = doc;
    const pad = 28 * this.dpr;
    const rad = (view.rot * Math.PI) / 180;
    const bw = Math.abs(doc.w * Math.cos(rad)) + Math.abs(doc.h * Math.sin(rad));
    const bh = Math.abs(doc.w * Math.sin(rad)) + Math.abs(doc.h * Math.cos(rad));
    let z = Math.min((this.base.width - pad * 2) / bw, (this.base.height - pad * 2) / bh);
    z = z >= 1 ? Math.floor(z) : z;
    view.zoom = clamp(z, ZOOM_LEVELS[0], 128);
    view.cx = doc.w / 2;
    view.cy = doc.h / 2;
    view.fitted = true;
    this.changed();
  }

  /** 화면에 맞춰 둔 채로 확대·이동하지 않았으면 창 크기가 바뀌어도 계속 맞춘다. */
  refit() {
    const { view } = this.app.doc;
    if (!view.zoom || view.fitted) this.fit();
  }

  setRotation(deg) {
    this.app.doc.view.rot = ((((deg + 180) % 360) + 360) % 360) - 180;
    this.changed();
  }

  flipView(axis) {
    // 획을 긋는 중에 뒤집으면 선이 반대쪽으로 튄다.
    if (this.active) return;
    const { view } = this.app.doc;
    if (axis === 'x') view.flipX = !view.flipX;
    else view.flipY = !view.flipY;
    this.changed();
  }

  resetView() {
    Object.assign(this.app.doc.view, { rot: 0, flipX: false, flipY: false });
    this.fit();
  }

  // ── 그리기 ──────────────────────────────────────────────────

  /** region: 다시 합성할 범위. null이면 이전 화면과 견주어 달라진 곳을 스스로 찾는다. */
  invalidate(region) {
    if (region === null) this.whole = true;
    else if (!rectEmpty(region)) this.region = rectUnion(this.region, region);
    this.viewDirty = true;
    this.schedule();
  }

  redrawOverlay() {
    this.schedule();
  }

  draw() {
    if (!this.size.width) return;
    if (this.viewDirty) {
      this.viewDirty = false;
      this.drawBase();
    }
    this.drawOver();
  }

  /** 지금 보여 줄 그림을 캔버스로 */
  source() {
    const { doc } = this.app;
    const state = doc.shown;
    if (doc.playing) return this.cache.get(state, doc.playFrame);
    const { w, h: ht } = state;
    if (this.image.width !== w || this.image.height !== ht || !this.pixels) {
      this.image.width = w;
      this.image.height = ht;
      this.pixels = new Uint32Array(w * ht);
      this.data = new ImageData(new Uint8ClampedArray(this.pixels.buffer), w, ht);
      this.drawn = null;
    }
    const backdrop = this.onionBackdrop(state, doc.frame);
    const { drawn } = this;
    let { region } = this;
    if (!drawn || drawn.backdrop !== backdrop) region = rect(0, 0, w, ht);
    else if (this.whole) region = rectUnion(region, changedRegion(drawn.state, drawn.frame, state, doc.frame) ?? rect(0, 0, w, ht));
    this.drawn = { state, frame: doc.frame, backdrop };
    this.whole = false;
    this.region = null;
    if (!rectEmpty(region)) {
      renderFrame(state, doc.frame, { out: this.pixels, region, backdrop, skipPaper: Boolean(backdrop) });
      const x = Math.max(0, region.x0);
      const y = Math.max(0, region.y0);
      this.ictx.putImageData(this.data, 0, 0, x, y, Math.min(w, region.x1) - x, Math.min(ht, region.y1) - y);
    }
    return this.image;
  }

  /** 어니언 스킨: 앞뒤 프레임을 옅게 깔아 둔 바탕. 꺼져 있으면 null */
  onionBackdrop(state, frame) {
    const s = this.app.settings;
    const { doc } = this.app;
    if (!s.onion || state.frames.length < 2) {
      this.onionKey = null;
      return null;
    }
    const list = [];
    const add = (count, dir, color) => {
      for (let k = count; k >= 1; k--) {
        const f = frame + dir * k;
        if (f >= 0 && f < state.frames.length) list.push({ f, color, alpha: s.onionOpacity * (1 - (k - 1) / (count + 1)) });
      }
    };
    add(s.onionPrev, -1, s.onionPrevColor);
    add(s.onionNext, 1, s.onionNextColor);
    const only = s.onionLayerOnly ? doc.layerId : null;
    const paper = state.layers.find((l) => l.type === 'paper');
    const key = [
      state.w, state.h, frame, only, s.onionTint, paper?.visible ? `${paper.color}/${paper.opacity}` : '-',
      ...list.map((o) => `${o.f}:${o.color}:${o.alpha}:${frameSignature(state, o.f)}`),
    ].join('~');
    if (key === this.onionKey) return this.onionPixels;
    this.onionKey = key;
    const { w, h: ht } = state;
    const full = rect(0, 0, w, ht);
    const out = new Uint32Array(w * ht);
    if (paper?.visible) composite(out, w, full, { px: new Uint32Array(w * ht).fill(paper.color), x: 0, y: 0, w, h: ht }, paper.opacity);
    for (const o of list) {
      const px = renderFrame(state, o.f, { skipPaper: true, skipFixed: true, filter: only ? (l) => l.id === only : undefined });
      if (s.onionTint) tintPixels(px, parseHex(o.color));
      composite(out, w, full, { px, x: 0, y: 0, w, h: ht }, o.alpha);
    }
    this.onionPixels = out;
    return out;
  }

  checker() {
    const name = this.app.settings.checker;
    const key = `${name}/${this.dpr}`;
    if (this.checkerKey !== key) {
      const n = Math.round(8 * this.dpr);
      const c = document.createElement('canvas');
      c.width = c.height = n * 2;
      const g = c.getContext('2d');
      const [a, b] = CHECKERS[name] ?? CHECKERS.mid;
      g.fillStyle = a;
      g.fillRect(0, 0, n * 2, n * 2);
      g.fillStyle = b;
      g.fillRect(0, 0, n, n);
      g.fillRect(n, n, n, n);
      this.checkerFill = this.bctx.createPattern(c, 'repeat');
      this.checkerKey = key;
    }
    return this.checkerFill;
  }

  drawBase() {
    const g = this.bctx;
    const { doc, settings } = this.app;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = getComputedStyle(this.el).getPropertyValue('--canvas-bg') || '#5b5b5b';
    g.fillRect(0, 0, this.base.width, this.base.height);
    if (!doc) return;
    const src = this.source();
    const { w, h: ht } = doc.shown;
    const m = this.matrix();
    const wrap = settings.wrap;

    const paper = this.checker();
    paper.setTransform(new DOMMatrix([1, 0, 0, 1, m.e, m.f]));
    this.inDoc(g, () => {
      g.beginPath();
      if (wrap) g.rect(-w, -ht, w * 3, ht * 3);
      else g.rect(0, 0, w, ht);
    });
    g.fillStyle = paper;
    g.fill();

    g.save();
    g.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    g.imageSmoothingEnabled = doc.view.zoom < 1;
    g.imageSmoothingQuality = 'high';
    if (wrap) {
      g.globalAlpha = 0.55;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x || y) g.drawImage(src, x * w, y * ht);
      g.globalAlpha = 1;
    }
    g.drawImage(src, 0, 0);
    g.restore();

    if (settings.grid && doc.view.zoom >= 6 * Math.min(1.5, this.dpr) && !doc.playing) this.drawGrid(g, 1, 1, settings.gridColor, 0.3);
    if (settings.tileGrid && settings.tileW * doc.view.zoom >= 6) this.drawGrid(g, settings.tileW, settings.tileH, settings.tileColor, 0.75);

    this.inDoc(g, () => {
      g.beginPath();
      g.rect(0, 0, w, ht);
    });
    g.lineWidth = Math.max(1, Math.round(this.dpr));
    g.strokeStyle = 'rgba(0,0,0,.6)';
    g.stroke();
  }

  drawGrid(g, stepX, stepY, color, alpha) {
    const { w, h: ht } = this.app.doc.shown;
    // 화면에 보이는 부분의 선만 긋는다.
    const pts = [[0, 0], [this.size.width, 0], [0, this.size.height], [this.size.width, this.size.height]].map((p) => this.toDoc(...p));
    const x0 = clamp(Math.floor(Math.min(...pts.map((p) => p[0])) / stepX) * stepX, 0, w);
    const x1 = clamp(Math.max(...pts.map((p) => p[0])), 0, w);
    const y0 = clamp(Math.floor(Math.min(...pts.map((p) => p[1])) / stepY) * stepY, 0, ht);
    const y1 = clamp(Math.max(...pts.map((p) => p[1])), 0, ht);
    const m = this.matrix();
    const straight = this.app.doc.view.rot % 90 === 0;
    g.save();
    g.globalAlpha = alpha;
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, Math.floor(this.dpr));
    const snap = (v) => (straight ? Math.round(v) + 0.5 : v);
    const line = (ax, ay, bx, by) => {
      g.moveTo(snap(m.a * ax + m.c * ay + m.e), snap(m.b * ax + m.d * ay + m.f));
      g.lineTo(snap(m.a * bx + m.c * by + m.e), snap(m.b * bx + m.d * by + m.f));
    };
    g.beginPath();
    for (let x = x0; x <= x1; x += stepX) line(x, y0, x, y1);
    for (let y = y0; y <= y1; y += stepY) line(x0, y, x1, y);
    g.stroke();
    g.restore();
  }

  drawOver() {
    const g = this.octx;
    const { doc, settings } = this.app;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.over.width, this.over.height);
    if (!doc || doc.playing) return;

    const sym = this.app.symmetryFor(doc);
    if (sym) this.drawSymmetry(g, sym);
    const { sel } = doc.shown;
    if (sel && settings.showSelection) this.drawAnts(g, sel);
    const tool = this.active ?? this.toolFor(this.mods);
    if (this.pointer || this.app.session || tool.busy || this.active) tool.overlay?.(g, this);
  }

  drawAnts(g, sel) {
    if (!this.antFill) {
      const n = 8;
      const c = document.createElement('canvas');
      c.width = c.height = n;
      const p = c.getContext('2d');
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          p.fillStyle = (x + y) % n < n / 2 ? '#fff' : '#000';
          p.fillRect(x, y, 1, 1);
        }
      }
      this.antFill = g.createPattern(c, 'repeat');
    }
    this.antFill.setTransform(new DOMMatrix([this.dpr, 0, 0, this.dpr, ((performance.now() / 110) % 8) * this.dpr, 0]));
    this.inDoc(g, () => {
      g.beginPath();
      for (const [x0, y0, x1, y1] of selectionEdges(sel)) {
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
      }
    });
    g.lineWidth = Math.max(1, Math.round(this.dpr * 1.25));
    g.strokeStyle = this.antFill;
    g.stroke();
  }

  drawSymmetry(g, sym) {
    const { w, h: ht } = this.app.doc.shown;
    const pad = 1000;
    this.inDoc(g, () => {
      g.beginPath();
      if (sym.h) {
        g.moveTo(sym.x, -pad);
        g.lineTo(sym.x, ht + pad);
      }
      if (sym.v) {
        g.moveTo(-pad, sym.y);
        g.lineTo(w + pad, sym.y);
      }
    });
    g.lineWidth = this.dpr;
    g.strokeStyle = 'rgba(186,85,255,.9)';
    g.stroke();
  }

  // ── 입력 ────────────────────────────────────────────────────

  /** 지금 누르면 동작할 도구. Space·Alt·Ctrl을 누르면 잠시 다른 도구가 된다. */
  toolFor({ button = 0, ctrl, alt, shift }) {
    const { app } = this;
    const { tools } = app;
    if (button === 1) return tools.hand;
    if (this.space) return ctrl ? tools.zoom : shift ? tools.rotate : tools.hand;
    if (button === 0 && shift && alt && !ctrl) return tools.dragZoom;
    if (app.session) return app.session;
    const own = tools[app.sub.kind];
    if (own.busy) return own;
    if (button === 2) return tools.picker;
    const { kind } = app.sub;
    if (DRAWING.has(kind) && alt) return tools.picker;
    if ((DRAWING.has(kind) || kind === 'select' || kind === 'wand') && ctrl) return tools.move;
    return own;
  }

  event(ev) {
    const r = this.over.getBoundingClientRect();
    const at = (p) => {
      const sx = p.clientX - r.left;
      const sy = p.clientY - r.top;
      const [x, y] = this.toDoc(sx, sy);
      return { x, y, sx, sy, pressure: p.pressure, pen: p.pointerType === 'pen', shift: ev.shiftKey, ctrl: ev.ctrlKey || ev.metaKey, alt: ev.altKey };
    };
    const e = at(ev);
    e.button = ev.button;
    const list = ev.getCoalescedEvents?.() ?? [];
    e.points = list.length ? list.map(at) : [e];
    return e;
  }

  bindInput() {
    const el = this.over;
    // 프로그램 안에서는 브라우저의 오른쪽 클릭 메뉴를 띄우지 않는다. 글자 칸은 붙여넣기에, 저장할 그림은 저장에 쓰므로 둔다.
    // 끄는 동안 펜 옆 단추가 눌리거나 길게 누른 것으로 여겨지면, 펜이 캔버스 밖에 있을 때 그 자리의 메뉴가 뜬다.
    // 그런 것은 펜을 뗀 직후까지 프로그램의 메뉴도 열지 않는다.
    window.addEventListener('contextmenu', (e) => {
      const dragging = this.active || performance.now() - this.releasedAt < 400;
      if (dragging) e.stopPropagation();
      if (dragging || !(e.target instanceof Element && e.target.closest('input, textarea, .save-picture'))) e.preventDefault();
    }, true);
    el.addEventListener('pointerdown', (ev) => this.onDown(ev));
    el.addEventListener('pointermove', (ev) => this.onMove(ev));
    el.addEventListener('pointerup', (ev) => this.onUp(ev));
    el.addEventListener('pointercancel', (ev) => this.onUp(ev, true));
    el.addEventListener('pointerleave', () => {
      if (this.active) return;
      this.pointer = null;
      this.app.emit('pointer', null);
      this.redrawOverlay();
    });
    el.addEventListener('wheel', (ev) => this.onWheel(ev), { passive: false });
    for (const type of ['keydown', 'keyup']) {
      window.addEventListener(type, (ev) => {
        this.mods = { shift: ev.shiftKey, ctrl: ev.ctrlKey || ev.metaKey, alt: ev.altKey };
        if (this.pointer) Object.assign(this.pointer, this.mods);
        this.updateCursor();
        this.redrawOverlay();
      });
    }
    window.addEventListener('blur', () => {
      this.space = false;
      this.mods = { shift: false, ctrl: false, alt: false };
      this.updateCursor();
    });
  }

  /** Space를 누르고 있는 동안 손바닥 도구가 된다. */
  holdSpace(on) {
    if (this.space === on) return;
    this.space = on;
    this.updateCursor();
    this.redrawOverlay();
  }

  onDown(ev) {
    const { app } = this;
    if (!app.doc) return;
    ev.preventDefault();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    if (ev.pointerType === 'touch' && this.touchDown(ev)) return;
    if (app.doc.playing) app.stop();
    if (this.active) return;
    // 바깥 창으로 나가도 획이 이어지게 한다. 이미 끝난 포인터면 그냥 넘어간다.
    try {
      this.over.setPointerCapture(ev.pointerId);
    } catch {
      // 합성된 입력에는 잡을 포인터가 없다.
    }
    const e = this.event(ev);
    this.pointer = e;
    this.active = this.toolFor(e);
    this.activeId = ev.pointerId;
    this.active.down?.(e);
    this.app.emit('pressed', true);
    this.updateCursor();
    this.redrawOverlay();
  }

  onMove(ev) {
    if (!this.app.doc) return;
    if (ev.pointerType === 'touch' && this.touchMove(ev)) return;
    if (this.active && ev.pointerId !== this.activeId) return;
    const e = this.event(ev);
    this.pointer = e;
    if (this.active) this.active.move?.(e);
    const tool = this.active ?? this.toolFor(e);
    tool.hover?.(e);
    this.updateCursor();
    this.redrawOverlay();
    this.app.emit('pointer', e);
  }

  onUp(ev, cancelled = false) {
    if (ev.pointerType === 'touch' && this.touchUp(ev)) return;
    if (!this.active || ev.pointerId !== this.activeId) return;
    const tool = this.active;
    this.active = null;
    this.releasedAt = performance.now();
    if (cancelled) tool.cancel?.();
    else tool.up?.(this.event(ev));
    this.app.emit('pressed', false);
    this.updateCursor();
    this.redrawOverlay();
  }

  onWheel(ev) {
    ev.preventDefault();
    const { app } = this;
    if (!app.doc) return;
    const r = this.over.getBoundingClientRect();
    const sx = ev.clientX - r.left;
    const sy = ev.clientY - r.top;
    const pinch = ev.ctrlKey && Math.abs(ev.deltaY) < 40;
    if (ev.shiftKey) this.panBy(-(ev.deltaX || ev.deltaY), 0);
    else if (pinch) this.zoomAt(sx, sy, app.doc.view.zoom * Math.exp(-ev.deltaY / 100));
    else if (app.settings.wheel === 'zoom' || ev.ctrlKey) {
      if (Math.sign(ev.deltaY)) this.zoomStep(ev.deltaY < 0 ? 1 : -1, sx, sy);
    } else this.panBy(-ev.deltaX, -ev.deltaY);
  }

  // 두 손가락: 벌리고 오므려 확대·축소, 끌어서 이동
  touchDown(ev) {
    this.touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (this.touches.size < 2) return false;
    if (this.active) {
      this.active.cancel?.();
      this.active = null;
      this.app.emit('pressed', false);
    }
    this.pinch = this.pinchState();
    return true;
  }

  pinchState() {
    const [a, b] = [...this.touches.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
  }

  touchMove(ev) {
    if (!this.touches.has(ev.pointerId)) return false;
    this.touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (!this.pinch || this.touches.size < 2) return Boolean(this.pinch);
    const now = this.pinchState();
    const r = this.over.getBoundingClientRect();
    this.panBy(now.x - this.pinch.x, now.y - this.pinch.y);
    if (this.pinch.d > 0) this.zoomAt(now.x - r.left, now.y - r.top, this.app.doc.view.zoom * (now.d / this.pinch.d));
    this.pinch = now;
    return true;
  }

  touchUp(ev) {
    this.touches.delete(ev.pointerId);
    if (!this.pinch) return false;
    if (!this.touches.size) this.pinch = null;
    return true;
  }

  updateCursor() {
    if (!this.app.doc) {
      this.over.style.cursor = 'default';
      return;
    }
    const tool = this.active ?? this.toolFor(this.mods);
    const e = this.pointer ?? { x: 0, y: 0, sx: 0, sy: 0, ...this.mods };
    this.over.style.cursor = tool.cursor?.(e) ?? CROSS;
  }
}

function tintPixels(px, color) {
  const tr = color & 255;
  const tg = (color >>> 8) & 255;
  const tb = (color >>> 16) & 255;
  for (let i = 0; i < px.length; i++) {
    const a = px[i] >>> 24;
    if (!a) continue;
    // 원래 명암을 조금 남겨 형태를 알아볼 수 있게 한다.
    const k = (luminance(px[i]) / 255) * 0.55;
    px[i] = pack(Math.round(tr + (255 - tr) * k), Math.round(tg + (255 - tg) * k), Math.round(tb + (255 - tb) * k), a);
  }
}

