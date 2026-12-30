// 브러시 크기 팔레트

import { h, setOn } from '../dom.js';
import { brushStamp } from '../../tools/brush.js';
import { inkColor } from './subtool.js';

const SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48, 64, 96, 128];

export function brushsizePalette(app) {
  const buttons = new Map();
  const grid = h('div.sizes.scroll', { role: 'group', 'aria-label': '브러시 크기' });

  for (const n of SIZES) {
    const canvas = h('canvas', { width: 24, height: 24 });
    const b = h('button.size', { type: 'button', title: `${n} px` }, canvas, h('span', n));
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (app.params.size === undefined) app.toast('이 도구에는 브러시 크기가 없습니다.');
      else app.setParam('size', n);
    });
    buttons.set(n, { b, canvas });
    grid.append(b);
  }

  let shown = '';
  const draw = () => {
    const shape = app.params.shape ?? 'round';
    const color = inkColor();
    if (shown !== shape + color) {
      shown = shape + color;
      for (const [n, { canvas }] of buttons) {
        const g = canvas.getContext('2d');
        g.clearRect(0, 0, 24, 24);
        g.fillStyle = color;
        // 작은 붓은 픽셀 모양이 보이도록 확대하고, 큰 붓은 칸에 맞춰 줄인다.
        const k = n <= 4 ? 3 : n <= 10 ? 2 : n <= 22 ? 1 : 22 / n;
        const o = Math.floor(n / 2);
        const at = Math.round((24 - n * k) / 2);
        for (const [x, y] of brushStamp(shape, n).pts) g.fillRect(at + (x + o) * k, at + (y + o) * k, Math.max(k, 1), Math.max(k, 1));
      }
    }
    for (const [n, { b }] of buttons) setOn(b, app.params.size === n);
    grid.classList.toggle('off', app.params.size === undefined);
  };
  app.on('tool', draw);
  app.on('params', draw);
  app.on('settings', (p) => p && 'theme' in p && draw());
  draw();
  return { id: 'brushsize', title: '브러시 크기', icon: 'size', el: grid };
}
