// 색 칸 격자. 클릭으로 고르고, 끌어서 순서를 바꾼다.

import { h } from './dom.js';
import { toCss, toHex } from '../core/color.js';

export function swatchGrid(app, { label, onMenu, onMove, onReplace }) {
  const el = h('div.swatches.scroll', { role: 'listbox', 'aria-label': label });
  const mark = h('div.swatch-mark');
  let colors = [];

  const indexAt = (e) => {
    const s = e.target.closest?.('.swatch');
    return s ? Number(s.dataset.i) : -1;
  };

  const highlight = () => {
    const c = app.paintColor;
    for (const s of el.querySelectorAll('.swatch')) s.classList.toggle('on', colors[s.dataset.i] === c);
  };

  el.addEventListener('pointerdown', (e) => {
    const i = indexAt(e);
    if (i < 0 || e.button !== 0) return;
    e.preventDefault();
    if (e.altKey && onReplace) {
      onReplace(i);
      return;
    }
    app.setColor(colors[i]);
    if (!onMove) return;
    const start = { x: e.clientX, y: e.clientY };
    let to = -1;
    const move = (ev) => {
      if (to < 0 && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.swatch');
      if (!hit || !el.contains(hit)) return;
      const r = hit.getBoundingClientRect();
      const after = ev.clientX > r.left + r.width / 2;
      to = Number(hit.dataset.i) + (after ? 1 : 0);
      el.append(mark);
      mark.style.left = `${hit.offsetLeft + (after ? hit.offsetWidth : 0) - 1}px`;
      mark.style.top = `${hit.offsetTop}px`;
      mark.style.height = `${hit.offsetHeight}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      mark.remove();
      if (to >= 0 && to !== i && to !== i + 1) onMove(i, to);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    onMenu?.(indexAt(e), e);
  });

  app.on('color', highlight);
  return {
    el,
    set(list) {
      colors = list;
      el.replaceChildren(
        ...list.map((c, i) => h('div.swatch', { role: 'option', title: toHex(c), dataset: { i }, style: { background: toCss(c) } })),
      );
      highlight();
    },
  };
}
