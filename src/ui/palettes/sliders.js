// 컬러 슬라이더 팔레트: RGB · HSV · 색 번호

import { h, slider } from '../dom.js';
import { hsvToPacked, pack, parseHex, toCss, toHex, unpack } from '../../core/color.js';

export function slidersPalette(app) {
  const current = () => app.colors[app.editSlot];
  const rgb = (key) => (v) => {
    const c = { ...unpack(current().c), [key]: v };
    app.setColor(pack(c.r, c.g, c.b));
  };
  const make = (label, max, onInput) => slider({ label, value: 0, min: 0, max, gradient: true, numWidth: 34, onInput });
  const r = make('R', 255, rgb('r'));
  const g = make('G', 255, rgb('g'));
  const b = make('B', 255, rgb('b'));
  const hue = make('H', 360, (v) => app.setHsv(v % 360, current().s, current().v));
  const sat = make('S', 100, (v) => app.setHsv(current().h, v / 100, current().v));
  const val = make('V', 100, (v) => app.setHsv(current().h, current().s, v / 100));

  const chip = h('span.chip');
  const hex = h('input.text.hex', { type: 'text', spellcheck: false, maxLength: 9, 'aria-label': '색 번호' });
  const apply = () => {
    const c = parseHex(hex.value);
    if (c === null) app.toast('색 번호는 #RRGGBB 모양으로 적어 주세요.');
    else app.setColor(c);
    hex.value = toHex(current().c);
  };
  hex.addEventListener('focus', () => hex.select());
  hex.addEventListener('change', apply);
  hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') hex.blur();
    if (e.key === 'Escape') {
      hex.value = toHex(current().c);
      hex.blur();
    }
  });

  const update = () => {
    const c = current();
    const { r: cr, g: cg, b: cb } = unpack(c.c);
    r.set(cr);
    g.set(cg);
    b.set(cb);
    hue.set(Math.round(c.h));
    sat.set(Math.round(c.s * 100));
    val.set(Math.round(c.v * 100));
    const ramp = (from, to) => `linear-gradient(90deg, ${toCss(from)}, ${toCss(to)})`;
    r.background(ramp(pack(0, cg, cb), pack(255, cg, cb)));
    g.background(ramp(pack(cr, 0, cb), pack(cr, 255, cb)));
    b.background(ramp(pack(cr, cg, 0), pack(cr, cg, 255)));
    hue.background(`linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => toCss(hsvToPacked(i * 30, Math.max(0.25, c.s), Math.max(0.35, c.v)))).join(',')})`);
    sat.background(ramp(hsvToPacked(c.h, 0, c.v), hsvToPacked(c.h, 1, c.v)));
    val.background(ramp(hsvToPacked(c.h, c.s, 0), hsvToPacked(c.h, c.s, 1)));
    chip.style.background = toCss(c.c);
    if (document.activeElement !== hex) hex.value = toHex(c.c);
  };
  app.on('color', update);
  update();

  const el = h('div.scroll.fields.pad', r.el, g.el, b.el, h('div.gap'), hue.el, sat.el, val.el, h('div.gap'), h('div.field', chip, h('span.label', '색 번호'), hex));
  return { id: 'sliders', title: '컬러 슬라이더', icon: 'sliders', el };
}
