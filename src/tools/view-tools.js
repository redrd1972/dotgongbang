// 보는 방법을 바꾸는 도구와 스포이트

import { pickColor } from '../core/compositor.js';
import { celAt, celPixel } from '../core/state.js';
import { toCss } from '../core/color.js';

export class HandTool {
  constructor(app) {
    this.app = app;
  }

  down(e) {
    this.at = [e.sx, e.sy];
  }

  move(e) {
    if (!this.at) return;
    this.app.view.panBy(e.sx - this.at[0], e.sy - this.at[1]);
    this.at = [e.sx, e.sy];
  }

  up() {
    this.at = null;
  }

  cancel() {
    this.at = null;
  }

  cursor() {
    return this.at ? 'grabbing' : 'grab';
  }
}

export class RotateTool {
  constructor(app) {
    this.app = app;
  }

  angle(e) {
    const { width, height } = this.app.view.size;
    return (Math.atan2(e.sy - height / 2, e.sx - width / 2) * 180) / Math.PI;
  }

  down(e) {
    this.from = this.angle(e);
    this.base = this.app.doc.view.rot;
  }

  move(e) {
    if (this.from === undefined) return;
    let rot = this.base + this.angle(e) - this.from;
    if (e.shift) rot = Math.round(rot / 15) * 15;
    this.app.view.setRotation(rot);
  }

  up() {
    this.from = undefined;
  }

  cancel() {
    this.up();
  }

  cursor() {
    return 'crosshair';
  }
}

export class ZoomTool {
  constructor(app) {
    this.app = app;
  }

  /** 다른 도구에서 Ctrl+Space로 잠시 불러왔을 때는 확대로 동작한다. */
  dir(alt) {
    return (this.app.sub.dir ?? 1) * (alt ? -1 : 1);
  }

  down(e) {
    this.start = e;
    this.zoom = this.app.doc.view.zoom;
    this.dragged = false;
  }

  move(e) {
    if (!this.start) return;
    const dx = e.sx - this.start.sx;
    if (Math.abs(dx) > 4) this.dragged = true;
    if (this.dragged) this.app.view.zoomAt(this.start.sx, this.start.sy, this.zoom * 2 ** (dx / 120));
  }

  up(e) {
    if (this.start && !this.dragged) {
      this.app.view.zoomStep(this.dir(e.alt), this.start.sx, this.start.sy);
    }
    this.start = null;
  }

  cancel() {
    this.start = null;
  }

  cursor(e) {
    return this.dir(e?.alt) > 0 ? 'zoom-in' : 'zoom-out';
  }
}

/** Shift+Alt를 누르고 끌기: 위로 확대, 아래로 축소. 펜을 댄 자리를 중심으로 커진다. */
export class DragZoomTool {
  constructor(app) {
    this.app = app;
  }

  down(e) {
    this.start = e;
    this.y = e.sy;
    // 화면은 픽셀에 맞춰 반올림되므로, 처음 댄 자리를 기억해 두어야 끄는 동안 조금씩 밀리지 않는다.
    this.spot = this.app.view.toDoc(e.sx, e.sy);
  }

  move(e) {
    if (!this.start) return;
    // 움직인 만큼씩 곱해 가므로, 한계까지 간 뒤에 방향을 바꾸면 바로 따라온다.
    this.app.view.zoomAt(this.start.sx, this.start.sy, this.app.doc.view.zoom * 2 ** ((this.y - e.sy) / 100), this.spot);
    this.y = e.sy;
  }

  up() {
    this.start = null;
  }

  cancel() {
    this.start = null;
  }

  cursor() {
    return 'ns-resize';
  }
}

/** 한 점의 색을 읽어 지금 고른 색 칸에 넣는다. 투명한 곳이면 아무 일도 하지 않는다. */
export function pickAt(app, e, from) {
  const { doc } = app;
  const x = Math.floor(e.x);
  const y = Math.floor(e.y);
  const c = from === 'layer' ? celPixel(celAt(doc.layer, doc.frame), x, y) : pickColor(doc.state, doc.visibleFrame, x, y);
  if (c >>> 24) app.setColor((c | 0xff000000) >>> 0);
  return c;
}

export class PickerTool {
  constructor(app) {
    this.app = app;
    this.live = null;
  }

  down(e) {
    this.before = this.app.paintCss;
    this.move(e);
  }

  move(e) {
    if (this.before === undefined) return;
    this.live = { e, color: pickAt(this.app, e, this.app.sub.from ?? 'all') };
  }

  up() {
    this.live = null;
    this.before = undefined;
  }

  cancel() {
    this.up();
  }

  overlay(g, view) {
    if (this.live) drawPickRing(g, view, this.live.e, this.live.color, this.before);
  }
}

/** 고르는 색(위)과 이전 색(아래)을 커서 둘레에 보여 준다. */
export function drawPickRing(g, view, e, color, before) {
  const { dpr } = view;
  const x = e.sx * dpr;
  const y = e.sy * dpr;
  const r = 26 * dpr;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.lineWidth = 10 * dpr;
  g.strokeStyle = '#0008';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.lineWidth = 13 * dpr;
  g.stroke();
  g.lineWidth = 10 * dpr;
  g.strokeStyle = color >>> 24 ? toCss(color) : '#888';
  g.beginPath();
  g.arc(x, y, r, Math.PI, 0);
  g.stroke();
  g.strokeStyle = before;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI);
  g.stroke();
  g.restore();
}
