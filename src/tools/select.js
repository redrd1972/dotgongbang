// 선택 범위 도구와 자동 선택

import { brushPoint, brushStamp } from './brush.js';
import { drawFootprint, referenceImage } from './draw.js';
import { combineSelection, ellipseMask, makeSelection, polygonMask, rectMask } from '../core/selection.js';
import { floodRegion, plotLine } from '../core/raster.js';
import { onNextFrame, rect } from '../core/util.js';

const NOTHING = rect(0, 0, 0, 0);

/** Shift·Alt로 고른 작성 방법이 도구 속성보다 먼저다. */
export function selectionOp(e, fallback) {
  if (e.shift) return 'add';
  if (e.alt) return 'sub';
  return fallback;
}

export class SelectTool {
  constructor(app) {
    this.app = app;
    this.drag = null;
    this.points = null;
    this.refresh = onNextFrame(() => this.redraw());
  }

  get busy() {
    return Boolean(this.drag);
  }

  get form() {
    return this.app.sub.form;
  }

  down(e) {
    const { doc, params: p } = this.app;
    if (this.form === 'poly') {
      if (!this.points) {
        this.drag = { op: selectionOp(e, p.op), prev: doc.state.sel };
        this.points = [[e.x, e.y], [e.x, e.y]];
      } else {
        const [lx, ly] = this.points[this.points.length - 2];
        if (Math.floor(lx) === Math.floor(e.x) && Math.floor(ly) === Math.floor(e.y)) {
          this.finishPoly();
          return;
        }
        this.points[this.points.length - 1] = [e.x, e.y];
        this.points.push([e.x, e.y]);
      }
      return;
    }
    const pen = this.form === 'pen' || this.form === 'eraser';
    this.drag = {
      op: pen ? (this.form === 'pen' ? 'add' : 'sub') : selectionOp(e, p.op),
      prev: doc.state.sel,
      start: [e.x, e.y],
      end: [e.x, e.y],
      shiftAtStart: e.shift,
      moved: pen,
    };
    if (this.form === 'lasso') this.points = [[e.x, e.y]];
    if (pen) {
      this.drag.mask = new Uint8Array(doc.w * doc.h);
      this.drag.last = null;
      this.paint(e);
      this.redraw();
    }
  }

  paint(e) {
    const { w, h } = this.app.doc;
    const { size, shape } = this.app.params;
    const stamp = brushStamp(shape, size);
    const [x, y] = brushPoint(e.x, e.y, size);
    const [lx, ly] = this.drag.last ?? [x, y];
    plotLine(lx, ly, x, y, (px, py) => {
      for (const [dx, dy] of stamp.pts) {
        const ax = px + dx;
        const ay = py + dy;
        if (ax >= 0 && ay >= 0 && ax < w && ay < h) this.drag.mask[ay * w + ax] = 1;
      }
    });
    this.drag.last = [x, y];
  }

  move(e) {
    const d = this.drag;
    if (!d || this.form === 'poly') return;
    if (d.mask) for (const c of e.points) this.paint(c);
    else if (this.form === 'lasso') for (const c of e.points) this.points.push([c.x, c.y]);
    d.end = [e.x, e.y];
    if (!e.shift) d.shiftAtStart = false;
    d.square = e.shift && !d.shiftAtStart;
    if (Math.floor(d.start?.[0]) !== Math.floor(e.x) || Math.floor(d.start?.[1]) !== Math.floor(e.y)) d.moved = true;
    this.refresh();
  }

  hover(e) {
    if (this.points && this.form === 'poly') this.points[this.points.length - 1] = [e.x, e.y];
  }

  area() {
    const { w, h } = this.app.doc;
    const d = this.drag;
    if (d.mask) return d.mask;
    if (this.form === 'lasso' || this.form === 'poly') return polygonMask(w, h, this.points);
    let [x0, y0, x1, y1] = [...d.start, ...d.end].map(Math.floor);
    if (d.square) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      x1 = x0 + (x1 < x0 ? -n : n);
      y1 = y0 + (y1 < y0 ? -n : n);
    }
    this.app.setHint(`${Math.abs(x1 - x0) + 1} × ${Math.abs(y1 - y0) + 1}`);
    return (this.form === 'ellipse' ? ellipseMask : rectMask)(w, h, x0, y0, x1, y1);
  }

  result() {
    const { w, h } = this.app.doc;
    return combineSelection(this.drag.prev, this.area(), w, h, this.drag.op);
  }

  redraw() {
    if (!this.drag?.moved || this.form === 'lasso' || this.form === 'poly') return;
    const { doc } = this.app;
    doc.setPreview({ ...doc.state, sel: this.result() }, NOTHING);
  }

  up() {
    const d = this.drag;
    if (!d || this.form === 'poly') return;
    this.finish(d.moved);
  }

  finish(moved) {
    const { doc } = this.app;
    const { state } = doc;
    this.app.setHint('');
    if (moved) {
      const sel = this.result();
      this.end();
      if (sel === state.sel) doc.clearPreview();
      else doc.commit(this.app.sub.name, { ...state, sel });
      return;
    }
    const { op } = this.drag;
    this.end();
    if (op === 'new' && state.sel) doc.commit('선택 해제', { ...state, sel: null });
    else doc.clearPreview();
  }

  finishPoly() {
    this.points.pop();
    if (this.points.length < 3) this.cancel();
    else this.finish(true);
  }

  end() {
    this.drag = null;
    this.points = null;
  }

  key(e) {
    if (this.form !== 'poly' || !this.points) return false;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') this.finishPoly();
    else if (e.code === 'Backspace') {
      if (this.points.length > 2) this.points.splice(this.points.length - 2, 1);
      else this.cancel();
    } else return false;
    return true;
  }

  cancel() {
    this.end();
    this.app.setHint('');
    this.app.doc?.clearPreview();
  }

  overlay(g, view) {
    if (this.points) {
      view.inDoc(g, () => {
        g.beginPath();
        this.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      });
      view.strokeContrast(g);
      if (this.form === 'poly') for (const [x, y] of this.points.slice(0, -1)) view.drawHandle(g, x, y);
    }
    if (this.form === 'pen' || this.form === 'eraser') {
      const e = view.pointer;
      if (!e) return;
      const { size, shape } = this.app.params;
      const [x, y] = brushPoint(e.x, e.y, size);
      drawFootprint(g, view, brushStamp(shape, size), x, y);
    }
  }
}

export class WandTool {
  constructor(app) {
    this.app = app;
  }

  get busy() {
    return false;
  }

  down(e) {
    const { doc, params: p, sub } = this.app;
    const { w, h, state } = doc;
    const op = selectionOp(e, p.op);
    const found = floodRegion(referenceImage(doc, p.ref), w, h, Math.floor(e.x), Math.floor(e.y), {
      tolerance: p.tolerance,
      diagonal: p.diagonal,
      contiguous: sub.contiguous,
    });
    if (!found) {
      if (op === 'new' && state.sel) doc.commit('선택 해제', { ...state, sel: null });
      return;
    }
    const sel = op === 'new' ? makeSelection(found.mask, w, h) : combineSelection(state.sel, found.mask, w, h, op);
    doc.commit(sub.name, { ...state, sel });
  }
}
