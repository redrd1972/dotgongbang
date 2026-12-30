// 컬러 서클 팔레트

import { dragHandle, fill, fitCanvas, h, iconButton, numberInput, whenShown } from '../dom.js';
import { icon } from '../icons.js';
import { svToTriangle, toCss, triangleToSv } from '../../core/color.js';
import { clamp } from '../../core/util.js';
import { colorSlots } from './color-slots.js';

const pureCss = (hue) => `hsl(${hue} 100% 50%)`;

/**
 * 고리 안쪽에서 채도와 명도를 고르는 모양. 자리는 중심이 (0, 0)이고 크기가 1인 좌표로 주고받는다.
 *   size  고리 안쪽 반지름에 대한 크기
 *   at    채도와 명도 → 자리
 *   pick  자리 → 채도와 명도. 밖이면 가장 가까운 색
 *   paint 빈 캔버스에 채도와 명도가 변하는 모양을 칠한다
 */
const SHAPES = {
  square: {
    name: '사각형',
    icon: 'wheel',
    size: 0.97 / Math.SQRT2,
    at: (s, v) => ({ x: s * 2 - 1, y: 1 - v * 2 }),
    pick: (x, y) => ({ s: clamp((x + 1) / 2, 0, 1), v: clamp((1 - y) / 2, 0, 1) }),
    paint(g, cx, cy, r, hue) {
      const sat = g.createLinearGradient(cx - r, 0, cx + r, 0);
      sat.addColorStop(0, '#fff');
      sat.addColorStop(1, pureCss(hue));
      const val = g.createLinearGradient(0, cy - r, 0, cy + r);
      val.addColorStop(0, 'rgba(0,0,0,0)');
      val.addColorStop(1, '#000');
      for (const style of [sat, val]) {
        g.fillStyle = style;
        g.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
    },
  },
  triangle: {
    name: '삼각형',
    icon: 'wheel-triangle',
    size: 0.97,
    at: svToTriangle,
    pick: triangleToSv,
    paint(g, cx, cy, r, hue) {
      const point = (x, y) => [cx + x * r, cy + y * r];
      const [pure, white, black] = [svToTriangle(1, 1), svToTriangle(0, 1), svToTriangle(0, 0)].map((p) => point(p.x, p.y));
      // 꼭짓점에서 맞은편 변까지 옅어지는 순색과 흰색을 더하면 세 색이 고르게 섞인다. 남는 몫이 검정이다.
      const fade = (from, a, b, color) => {
        const style = g.createLinearGradient(...from, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        style.addColorStop(0, color);
        style.addColorStop(1, '#000');
        g.fillStyle = style;
        g.fillRect(cx - r, cy - r, r * 2, r * 2);
      };
      g.save();
      fade(pure, white, black, pureCss(hue));
      g.globalCompositeOperation = 'lighter';
      fade(white, pure, black, '#fff');
      g.globalCompositeOperation = 'destination-in';
      g.beginPath();
      g.moveTo(...pure);
      g.lineTo(...white);
      g.lineTo(...black);
      g.fill();
      g.restore();
    },
  },
};

export function wheelPalette(app) {
  const canvas = h('canvas', { role: 'img', 'aria-label': '컬러 서클' });
  const shape = () => SHAPES[app.settings.wheelShape] ?? SHAPES.square;
  const other = () => (shape() === SHAPES.square ? SHAPES.triangle : SHAPES.square);
  const toggle = iconButton('wheel', '', () => app.run('wheel-shape'));
  const area = h('div.wheel-area', canvas, toggle);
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
    const form = shape();
    const size = inner * form.size;
    geo = { cx, cy, outer, inner, form, size };
    // 팔레트가 작아 고리와 겹치면 단추를 치운다. 그때는 팔레트 메뉴에서 바꾼다.
    toggle.hidden = Math.hypot(w / 2 - 22, ht / 2 - 20) < outer;
    const { h: hue, s, v } = current();
    form.paint(g, cx, cy, size, hue);

    const ring = g.createConicGradient(0, cx, cy);
    for (let i = 0; i <= 12; i++) ring.addColorStop(i / 12, pureCss(i * 30));
    g.fillStyle = ring;
    g.beginPath();
    g.arc(cx, cy, outer, 0, Math.PI * 2);
    g.arc(cx, cy, inner, 0, Math.PI * 2, true);
    g.fill();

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
    const spot = form.at(s, v);
    knob(cx + spot.x * size, cy + spot.y * size, 5);
  };

  /** 누른 자리. 고리의 중심에서 잰다. */
  const place = (e) => {
    const r = canvas.getBoundingClientRect();
    return { dx: e.clientX - r.left - geo.cx, dy: e.clientY - r.top - geo.cy };
  };
  /** 모양 안인지. 가장자리에서 2px까지는 안으로 본다. */
  const inside = (dx, dy) => {
    const { form, size } = geo;
    const { s, v } = form.pick(dx / size, dy / size);
    const near = form.at(s ?? 0, v);
    return Math.hypot(near.x * size - dx, near.y * size - dy) <= 2;
  };
  const pick = (e, part) => {
    const { dx, dy } = place(e);
    const c = current();
    if (part === 'ring') app.setHsv(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, c.s, c.v);
    else {
      const { s, v } = geo.form.pick(dx / geo.size, dy / geo.size);
      app.setHsv(c.h, s ?? c.s, v);
    }
  };
  dragHandle(canvas, {
    start: (e) => {
      if (!geo) return false;
      const { dx, dy } = place(e);
      const d = Math.hypot(dx, dy);
      if (d > geo.outer + 4) return false;
      const part = inside(dx, dy) ? 'inside' : d >= geo.inner - 4 ? 'ring' : null;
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

  /** 단추에는 누르면 바뀔 모양을 보여 준다. */
  const dress = () => {
    const { shortcut } = app.command('wheel-shape');
    toggle.title = `${other().name}으로 바꾸기${shortcut && ` (${shortcut})`}`;
    toggle.setAttribute('aria-label', toggle.title);
    fill(toggle, icon(other().icon));
  };
  app.on('keys', dress);
  app.on('settings', (patch) => {
    if (!('wheelShape' in patch)) return;
    dress();
    redraw();
  });
  dress();
  return {
    id: 'wheel',
    title: '컬러 서클',
    icon: 'wheel',
    el,
    menu: () => Object.entries(SHAPES).map(([id, s]) => ({ label: s.name, icon: s.icon, checked: shape() === s, run: () => app.updateSettings({ wheelShape: id }) })),
  };
}
