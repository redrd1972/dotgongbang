// 메인 · 서브 · 투명색 칸

import { followKeys, h, iconButton } from '../dom.js';
import { toCss } from '../../core/color.js';

export function colorSlots(app) {
  const make = (slot, title) => {
    const b = h('button', { type: 'button', className: `color-slot ${slot}`, title, 'aria-label': title, onclick: () => app.setSlot(slot) });
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    return b;
  };
  const main = make('main', '메인 컬러');
  const sub = make('sub', '서브 컬러');
  const clear = followKeys(app, make('clear', ''), () => {
    const { shortcut } = app.command('clear-color');
    return `투명색${shortcut && ` (${shortcut})`} — 붓이 지우개처럼 동작합니다`;
  });
  const swap = followKeys(app, iconButton('swap', '', () => app.swapColors(), { className: 'icon-btn slot-swap' }), () => app.command('swap-colors').title);
  const el = h('div.color-slots', h('div.pair', sub, main), clear, swap);
  const update = () => {
    main.style.setProperty('--c', toCss(app.colors.main.c));
    sub.style.setProperty('--c', toCss(app.colors.sub.c));
    for (const [b, slot] of [[main, 'main'], [sub, 'sub'], [clear, 'clear']]) {
      b.classList.toggle('on', app.colors.slot === slot);
      b.setAttribute('aria-pressed', app.colors.slot === slot ? 'true' : 'false');
    }
  };
  app.on('color', update);
  update();
  return el;
}
