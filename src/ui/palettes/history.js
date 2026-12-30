// 작업 내역 팔레트

import { h, whenShown } from '../dom.js';

export function historyPalette(app) {
  const list = h('div.history.scroll', { role: 'listbox', 'aria-label': '작업 내역' });
  let shown = [];

  const draw = () => {
    const { doc } = app;
    const steps = doc?.history ?? [];
    // 앞부분이 그대로면 바뀐 줄만 고친다.
    let same = 0;
    while (same < steps.length && same < shown.length && steps[same] === shown[same]) same++;
    while (list.children.length > same) list.lastChild.remove();
    for (let i = same; i < steps.length; i++) {
      list.append(h('div.step', { role: 'option', dataset: { i } }, h('span.no', i), h('span', steps[i].label)));
    }
    shown = steps.slice();
    [...list.children].forEach((el, i) => {
      el.classList.toggle('on', i === doc.cursor);
      el.classList.toggle('future', i > doc.cursor);
    });
    list.children[doc?.cursor ?? 0]?.scrollIntoView({ block: 'nearest' });
  };

  list.addEventListener('click', (e) => {
    const step = e.target.closest('.step');
    if (!step) return;
    app.session?.cancel();
    app.stop();
    app.doc.goTo(Number(step.dataset.i));
  });

  const el = h('div.column-palette', list);
  const redraw = whenShown(el, draw);
  app.on('docs', redraw);
  app.on('state', redraw);
  return { id: 'history', title: '작업 내역', icon: 'history', el };
}
