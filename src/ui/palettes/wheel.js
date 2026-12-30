// 컬러 서클 팔레트

import { dragHandle, fitCanvas, h, numberInput, whenShown } from '../dom.js';
import { toCss } from '../../core/color.js';
import { clamp } from '../../core/util.js';
import { colorSlots } from './color-slots.js';

export function wheelPalette(app) {
  const canvas = h('canvas', { role: 'img', 'aria-label': '컬러 서클' });
  const area = h('div.wheel-area', canvas);
  let geo = null;

  const current = () => app.colors[app.editSlot];

  const draw = () => {
    const w = area.clientWidth;
    const ht = area.clientHeight;
    if (w < 20 || ht < 20) return;
    const dpr = fitCanvas(canvas, w, ht);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    const cx = w / 2;
    const cy = ht / 2;
    const outer = Math.min(w, ht) / 2 - 4;
    const thick = Math.max(9, outer * 0.17);
    const inner = outer - thick;
    const half = (inner * 0.97) / Math.SQRT2;
    geo = { cx, cy, outer, inner, half };
    const { h: hue, s, v } = current();

    const ring = g.createConicGradient(0, cx, cy);
    for (let i = 0; i <= 12; i++) ring.addColorStop(i / 12, `hsl(${i * 30} 100% 50%)`);
    g.fillStyle = ring;
    g.beginPath();
    g.arc(cx, cy, outer, 0, Math.PI * 2);
    g.arc(cx, cy, inner, 0, Math.PI * 2, true);
    g.fill();

    const x = cx - half;
    const y = cy - half;
    const side = half * 2;
    const sat = g.createLinearGradient(x, 0, x + side, 0);
    sat.addColorStop(0, '#fff');
    sat.addColorStop(1, `hsl(${hue} 100% 50%)`);
    g.fillStyle = sat;
    g.fillRect(x, y, side, side);
    const val = g.createLinearGradient(0, y, 0, y + side);
    val.addColorStop(0, 'rgba(0,0,0,0)');
    val.addColorStop(1, '#000');
    g.fillStyle = val;
    g.fillRect(x, y, side, side);

    const knob = (kx, ky, r) => {
      g.beginPath();
      g.arc(kx, ky, r, 0, Math.PI * 2);
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(0,0,0,.65)';
      g.stroke();
      g.lineWidth = 1.8;
      g.strokeStyle = '#fff';
      g.stroke();
    };
    const a = (hue / 180) * Math.PI;
    const mid = (outer + inner) / 2;
    knob(cx + Math.cos(a) * mid, cy + Math.sin(a) * mid, thick / 2 - 1);
    knob(x + s * side, y + (1 - v) * side, 5);
  };

  const pick = (e, part) => {
    const r = canvas.getBoundingClientRect();
    const dx = e.clientX - r.left - geo.cx;
    const dy = e.clientY - r.top - geo.cy;
    const c = current();
    if (part === 'ring') app.setHsv(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, c.s, c.v);
    else app.setHsv(c.h, clamp((dx + geo.half) / (geo.half * 2), 0, 1), clamp(1 - (dy + geo.half) / (geo.half * 2), 0, 1));
  };
  dragHandle(canvas, {
    start: (e) => {
      if (!geo) return false;
      const r = canvas.getBoundingClientRect();
      const dx = e.clientX - r.left - geo.cx;
      const dy = e.clientY - r.top - geo.cy;
      const d = Math.hypot(dx, dy);
      if (d > geo.outer + 4) return false;
      const part = Math.max(Math.abs(dx), Math.abs(dy)) <= geo.half + 2 ? 'square' : d >= geo.inner - 4 ? 'ring' : null;
      if (!part) return false;
      pick(e, part);
      return part;
    },
    move: (e, part) => pick(e, part),
  });

  const hue = numberInput({ value: 0, min: 0, max: 360, width: 32, label: '색상', onChange: (v) => app.setHsv(v % 360, current().s, current().v) });
  const sat = numberInput({ value: 0, min: 0, max: 100, width: 32, label: '채도', onChange: (v) => app.setHsv(current().h, v / 100, current().v) });
  const val = numberInput({ value: 0, min: 0, max: 100, width: 32, label: '명도', onChange: (v) => app.setHsv(current().h, current().s, v / 100) });
  const bar = h(
    'div.wheel-bar',
    colorSlots(app),
    h('div.hsv', h('label', 'H', hue.el), h('label', 'S', sat.el), h('label', 'V', val.el)),
  );

  const el = h('div.column-palette.wheel', area, bar);
  const redraw = whenShown(area, draw);
  const update = () => {
    const c = current();
    hue.set(c.h);
    sat.set(c.s * 100);
    val.set(c.v * 100);
    bar.style.setProperty('--c', toCss(c.c));
    redraw();
  };
  app.on('color', update);
  update();
  return { id: 'wheel', title: '컬러 서클', icon: 'wheel', el };
}
