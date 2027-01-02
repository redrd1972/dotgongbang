// 확정하거나 취소할 때까지 이어지는 작업: 변형, 텍스트 입력

import { celAt, makeCel, trimCel, updateLayer, withCel } from '../core/state.js';
import { addRasterLayer, cutCel, stackCels } from '../core/ops.js';
import { prepareSource, transformImage } from '../core/transform.js';
import { makeSelection } from '../core/selection.js';
import { clamp, onNextFrame, rect, rectUnion } from '../core/util.js';
import { editableTargets } from './move.js';
import { isFontFile } from '../io/fonts.js';

const DEG = 180 / Math.PI;

/** 셀에서 r 영역만 잘라 낸 이미지 */
function cropCel(cel, r) {
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  const px = new Uint32Array(w * h);
  for (let y = 0; y < cel.h; y++) px.set(cel.px.subarray(y * cel.w, (y + 1) * cel.w), (y + cel.y - r.y0) * w + cel.x - r.x0);
  return { w, h, px };
}

// ── 확대/축소/회전 ───────────────────────────────────────────────

export class TransformSession {
  /** 변형할 그림이 없으면 null을 돌려준다. */
  static open(app) {
    const targets = editableTargets(app);
    if (!targets) return null;
    const { state, frame } = app.doc;
    const parts = [];
    let box = null;
    for (const layer of targets) {
      const cel = celAt(layer, frame);
      const cut = state.sel ? cutCel(cel, state.sel) : { rest: null, float: cel?.w ? trimCel(cel) : null };
      if (!cut.float?.w) continue;
      const { x, y, w, h } = cut.float;
      box = rectUnion(box, rect(x, y, x + w, y + h));
      parts.push({ id: layer.id, ...cut });
    }
    if (!parts.length) {
      app.toast(state.sel ? '선택 범위 안에 변형할 그림이 없습니다.' : '이 프레임에는 변형할 그림이 없습니다.');
      return null;
    }
    return new TransformSession(app, parts, box);
  }

  /** force: 움직이지 않아도 확정하면 반영한다(붙여넣기처럼 이미 새 그림이 얹힌 경우). */
  constructor(app, parts, box, { title = '확대/축소/회전', state = app.doc.state, force = false } = {}) {
    this.app = app;
    this.title = title;
    this.force = force;
    this.doc = app.doc;
    this.state = state;
    this.picked = new Set(app.doc.picked);
    this.origin = box;
    this.parts = parts.map((p) => ({ ...p, img: cropCel(p.float, box) }));
    if (this.state.sel) {
      const { sel } = this.state;
      const px = new Uint32Array((box.x1 - box.x0) * (box.y1 - box.y0));
      for (let y = box.y0, i = 0; y < box.y1; y++) {
        for (let x = box.x0; x < box.x1; x++, i++) if (x >= 0 && y >= 0 && x < sel.w && y < sel.h && sel.mask[y * sel.w + x]) px[i] = 0xffffffff;
      }
      this.maskImg = { w: box.x1 - box.x0, h: box.y1 - box.y0, px };
    }
    this.method = app.settings.transformMethod ?? 'rotsprite';
    this.keepRatio = false;
    this.refresh = onNextFrame(() => this.render());
    this.reset();
  }

  reset() {
    this.box = { ...this.origin };
    this.angle = 0;
    this.flipX = false;
    this.flipY = false;
    this.changed();
  }

  changed() {
    this.refresh();
    this.app.emit('session');
  }

  get scaleX() {
    return ((this.box.x1 - this.box.x0) / (this.origin.x1 - this.origin.x0)) * 100;
  }

  get scaleY() {
    return ((this.box.y1 - this.box.y0) / (this.origin.y1 - this.origin.y0)) * 100;
  }

  get center() {
    return [(this.box.x0 + this.box.x1) / 2, (this.box.y0 + this.box.y1) / 2];
  }

  setScale(axis, percent) {
    const o = this.origin;
    const set = (which, value) => {
      const [a, b] = which === 'x' ? ['x0', 'x1'] : ['y0', 'y1'];
      const size = Math.max(1, Math.round(((o[b] - o[a]) * value) / 100));
      const start = Math.round((this.box[a] + this.box[b]) / 2 - size / 2);
      this.box = { ...this.box, [a]: start, [b]: start + size };
    };
    set(axis, percent);
    if (this.keepRatio) set(axis === 'x' ? 'y' : 'x', percent);
    this.changed();
  }

  setAngle(deg) {
    this.angle = (((deg + 180) % 360) + 360) % 360 - 180;
    this.changed();
  }

  setMethod(method) {
    this.method = method;
    this.app.updateSettings({ transformMethod: method });
    this.changed();
  }

  flip(axis) {
    if (axis === 'x') this.flipX = !this.flipX;
    else this.flipY = !this.flipY;
    this.changed();
  }

  // ── 결과 ─────────────────────────────────────────────────────

  build() {
    const { frame } = this.doc;
    const opts = { angle: this.angle / DEG, flipX: this.flipX, flipY: this.flipY, method: this.method };
    let next = this.state;
    for (const p of this.parts) {
      if (p.method !== this.method) {
        p.prepared = prepareSource(p.img, this.method);
        p.method = this.method;
      }
      const t = transformImage(p.img, this.box, { ...opts, prepared: p.prepared });
      const cel = stackCels(p.rest, trimCel(makeCel(t.x, t.y, t.w, t.h, t.px)));
      next = updateLayer(next, p.id, (l) => withCel(l, frame, cel ?? makeCel(0, 0, 0, 0, new Uint32Array(0))));
    }
    if (this.maskImg) {
      const { w, h } = this.state;
      const t = transformImage(this.maskImg, this.box, { ...opts, method: 'nearest' });
      const mask = new Uint8Array(w * h);
      for (let y = 0; y < t.h; y++) {
        for (let x = 0; x < t.w; x++) {
          const cx = x + t.x;
          const cy = y + t.y;
          if (t.px[y * t.w + x] && cx >= 0 && cy >= 0 && cx < w && cy < h) mask[cy * w + cx] = 1;
        }
      }
      next = { ...next, sel: makeSelection(mask, w, h) };
    }
    return next;
  }

  render() {
    if (this.app.session === this) this.doc.setPreview(this.build());
  }

  commit() {
    const o = this.origin;
    const b = this.box;
    const same = !this.angle && !this.flipX && !this.flipY && o.x0 === b.x0 && o.y0 === b.y0 && o.x1 === b.x1 && o.y1 === b.y1;
    if (same && !this.force) this.doc.clearPreview();
    else this.doc.commit(this.title, this.build(), { picked: this.picked });
    this.app.endSession(this);
  }

  cancel() {
    this.doc.clearPreview();
    this.app.endSession(this);
  }

  // ── 조작 ─────────────────────────────────────────────────────

  rotatePoint(x, y, sign = 1) {
    const [cx, cy] = this.center;
    const a = (sign * this.angle) / DEG;
    const dx = x - cx;
    const dy = y - cy;
    return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
  }

  /** 여덟 손잡이: [방향x, 방향y, 캔버스 좌표] */
  handles() {
    const { x0, y0, x1, y1 } = this.box;
    const [cx, cy] = this.center;
    const at = (dx, dy) => this.rotatePoint(dx < 0 ? x0 : dx > 0 ? x1 : cx, dy < 0 ? y0 : dy > 0 ? y1 : cy);
    const list = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) list.push([dx, dy, at(dx, dy)]);
    return list;
  }

  hit(e) {
    const { view } = this.app;
    for (const [dx, dy, [x, y]] of this.handles()) {
      const [sx, sy] = view.toScreen(x, y);
      if (Math.hypot(sx - e.sx, sy - e.sy) <= 9) return { type: 'size', dx, dy };
    }
    const [lx, ly] = this.rotatePoint(e.x, e.y, -1);
    const { x0, y0, x1, y1 } = this.box;
    return { type: lx >= x0 && lx <= x1 && ly >= y0 && ly <= y1 ? 'move' : 'rotate' };
  }

  down(e) {
    const [cx, cy] = this.center;
    this.drag = { ...this.hit(e), e, box: { ...this.box }, angle: this.angle, from: Math.atan2(e.y - cy, e.x - cx) };
    if (this.drag.type === 'size') {
      const { dx, dy } = this.drag;
      this.drag.anchor = this.handles().find(([hx, hy]) => hx === -dx && hy === -dy)[2];
    }
  }

  move(e) {
    const d = this.drag;
    if (!d) return;
    if (d.type === 'move') {
      const mx = Math.round(e.x - d.e.x);
      const my = Math.round(e.y - d.e.y);
      this.box = rect(d.box.x0 + mx, d.box.y0 + my, d.box.x1 + mx, d.box.y1 + my);
    } else if (d.type === 'rotate') {
      const [cx, cy] = this.center;
      let deg = d.angle + (Math.atan2(e.y - cy, e.x - cx) - d.from) * DEG;
      deg = e.shift ? Math.round(deg / 15) * 15 : Math.round(deg);
      this.angle = (((deg + 180) % 360) + 360) % 360 - 180;
    } else {
      this.resize(e, d);
    }
    this.changed();
  }

  resize(e, d) {
    const a = this.angle / DEG;
    const vx = e.x - d.anchor[0];
    const vy = e.y - d.anchor[1];
    const lx = vx * Math.cos(a) + vy * Math.sin(a);
    const ly = -vx * Math.sin(a) + vy * Math.cos(a);
    const w0 = d.box.x1 - d.box.x0;
    const h0 = d.box.y1 - d.box.y0;
    let w = d.dx ? Math.max(1, Math.round(lx * d.dx)) : w0;
    let h = d.dy ? Math.max(1, Math.round(ly * d.dy)) : h0;
    if (this.keepRatio !== e.shift) {
      const k = d.dx && d.dy ? Math.max(w / w0, h / h0) : d.dx ? w / w0 : h / h0;
      w = Math.max(1, Math.round(w0 * k));
      h = Math.max(1, Math.round(h0 * k));
    }
    const ox = (d.dx * w) / 2;
    const oy = (d.dy * h) / 2;
    const cx = d.anchor[0] + ox * Math.cos(a) - oy * Math.sin(a);
    const cy = d.anchor[1] + ox * Math.sin(a) + oy * Math.cos(a);
    let x0 = cx - w / 2;
    let y0 = cy - h / 2;
    if (!this.angle) {
      x0 = Math.round(x0);
      y0 = Math.round(y0);
    }
    this.box = rect(x0, y0, x0 + w, y0 + h);
  }

  up() {
    this.drag = null;
  }

  key(e) {
    const step = e.shiftKey ? 8 : 1;
    const dirs = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = dirs[e.code];
    if (!d) return false;
    const b = this.box;
    this.box = rect(b.x0 + d[0], b.y0 + d[1], b.x1 + d[0], b.y1 + d[1]);
    this.changed();
    return true;
  }

  cursor(e) {
    const { type, dx, dy } = this.drag ?? this.hit(e);
    if (type === 'move') return 'move';
    if (type === 'rotate') return 'crosshair';
    const { rot, flipX, flipY } = this.doc.view;
    const deg = Math.atan2(dy * (flipY ? -1 : 1), dx * (flipX ? -1 : 1)) * DEG + this.angle + rot;
    return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(deg / 45) % 4) + 4) % 4];
  }

  /** 확인·취소 막대를 놓을 자리(캔버스 좌표의 점들) */
  corners() {
    const { x0, y0, x1, y1 } = this.box;
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => this.rotatePoint(x, y));
  }

  overlay(g, view) {
    const pts = this.corners();
    view.inDoc(g, () => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    });
    view.strokeContrast(g);
    for (const [, , [x, y]] of this.handles()) view.drawHandle(g, x, y);
    const [cx, cy] = view.toScreen(...this.center);
    const r = 5;
    g.save();
    g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    g.beginPath();
    g.moveTo(cx - r, cy);
    g.lineTo(cx + r, cy);
    g.moveTo(cx, cy - r);
    g.lineTo(cx, cy + r);
    g.restore();
    view.strokeContrast(g);
  }
}

// ── 텍스트 ───────────────────────────────────────────────────────

/** 굴림·돋움·바탕은 작은 크기의 도트 글자 모양을 갖고 있어 또렷하게 나온다. */
export const TEXT_FONTS = ['돋움', '굴림', '바탕', '궁서', '맑은 고딕', 'Consolas', 'Courier New', 'Arial', 'Verdana', 'Georgia', 'Impact'];

const TEXT_DEFAULTS = { font: '돋움', size: 12, bold: false, italic: false, threshold: 110, spacing: 0, line: 120 };

export class TextSession {
  constructor(app, x, y) {
    this.app = app;
    this.title = '도트 텍스트';
    this.doc = app.doc;
    this.state = app.doc.state;
    this.text = '';
    this.o = { ...TEXT_DEFAULTS, ...app.settings.text };
    // 누른 곳이 첫 줄의 가운데 높이가 되게 한다(pos는 글자의 밑선).
    this.pos = [x, y + Math.round(this.o.size * 0.4)];
    this.cel = null;
    this.checkFont();
    const offs = [
      app.on('color', () => this.render()),
      app.on('fonts', () => {
        this.checkFont();
        this.render();
        app.emit('session');
      }),
    ];
    this.off = () => offs.forEach((off) => off());
  }

  /** 넣었던 글꼴 파일이 없어졌으면 처음 글꼴로 돌아간다. */
  checkFont() {
    const { fonts } = this.app;
    if (isFontFile(this.o.font) && !fonts.loading && !fonts.has(this.o.font)) this.o = { ...this.o, font: TEXT_DEFAULTS.font };
  }

  set(patch) {
    if (patch.text !== undefined) this.text = patch.text;
    else {
      this.o = { ...this.o, ...patch };
      this.app.updateSettings({ text: this.o });
    }
    this.render();
    this.app.emit('session');
  }

  setFont(font) {
    this.set({ font });
  }

  /** 글자를 안티에일리어싱 없이 픽셀로 바꾼다. */
  raster() {
    const { font, size, bold, italic, threshold, spacing, line } = this.o;
    if (!this.text.trim()) return null;
    const lines = this.text.split('\n');
    const canvas = document.createElement('canvas');
    let g = canvas.getContext('2d', { willReadFrequently: true });
    const face = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px "${font}", "Malgun Gothic", sans-serif`;
    const setup = () => {
      g.font = face;
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#000';
      if ('letterSpacing' in g) g.letterSpacing = `${spacing}px`;
      if ('fontKerning' in g) g.fontKerning = 'none';
      if ('textRendering' in g) g.textRendering = 'geometricPrecision';
    };
    setup();
    const pad = Math.ceil(size / 2);
    const step = Math.max(1, Math.round((size * line) / 100));
    // 글꼴에 따라 글자가 제 칸 밖으로 나가기도 하므로, 실제로 칠해지는 만큼 자리를 둔다.
    const boxes = lines.map((t) => g.measureText(t));
    const most = (key, least) => Math.max(least, ...boxes.map((b) => Math.ceil(b[key] ?? 0) + 1));
    const left = most('actualBoundingBoxLeft', pad);
    const top = most('actualBoundingBoxAscent', size);
    const width = left + Math.max(most('width', 0), most('actualBoundingBoxRight', 0)) + pad;
    const height = top + step * (lines.length - 1) + most('actualBoundingBoxDescent', step) + pad;
    canvas.width = clamp(width, 1, 4096);
    canvas.height = clamp(height, 1, 4096);
    g = canvas.getContext('2d', { willReadFrequently: true });
    setup();
    lines.forEach((t, i) => g.fillText(t, left, top + i * step));
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const px = new Uint32Array(canvas.width * canvas.height);
    const color = this.app.paintColor || this.app.subColor;
    for (let i = 0; i < px.length; i++) if (data[i * 4 + 3] >= threshold) px[i] = color;
    return trimCel(makeCel(this.pos[0] - left, this.pos[1] - top, canvas.width, canvas.height, px));
  }

  build() {
    this.cel = this.raster();
    if (!this.cel?.w) return null;
    const cels = new Array(this.state.frames.length).fill(null);
    cels[this.doc.frame] = this.cel;
    const name = this.text.trim().split('\n')[0].slice(0, 16);
    return addRasterLayer(this.state, this.doc.layerId, { name, cels });
  }

  render() {
    const built = this.build();
    if (built) this.doc.setPreview(built.state);
    else this.doc.clearPreview();
  }

  commit() {
    const built = this.build();
    this.close();
    if (built) this.doc.commit('텍스트', built.state, { layerId: built.id });
    else this.doc.clearPreview();
  }

  cancel() {
    this.close();
    this.doc.clearPreview();
  }

  close() {
    this.off();
    this.app.endSession(this);
  }

  corners() {
    if (!this.cel?.w) {
      const [x, y] = this.pos;
      return [[x, y - this.o.size], [x + 1, y]];
    }
    const { x, y, w, h } = this.cel;
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }

  down(e) {
    this.drag = { x: e.x, y: e.y, pos: [...this.pos] };
  }

  move(e) {
    if (!this.drag) return;
    this.pos = [this.drag.pos[0] + Math.round(e.x - this.drag.x), this.drag.pos[1] + Math.round(e.y - this.drag.y)];
    this.render();
    this.app.emit('session-place');
  }

  up() {
    this.drag = null;
  }

  cursor() {
    return 'move';
  }

  overlay(g, view) {
    if (!this.cel?.w) {
      const [x, y] = this.pos;
      view.inDoc(g, () => {
        g.beginPath();
        g.moveTo(x, y - this.o.size);
        g.lineTo(x, y);
      });
      view.strokeContrast(g);
      return;
    }
    const pts = this.corners();
    view.inDoc(g, () => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    });
    view.strokeContrast(g);
  }
}

export class TextTool {
  constructor(app) {
    this.app = app;
  }

  down(e) {
    this.app.startSession(new TextSession(this.app, Math.floor(e.x), Math.floor(e.y)));
  }

  cursor() {
    return 'text';
  }
}
