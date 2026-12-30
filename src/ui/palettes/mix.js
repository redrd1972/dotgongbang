// 중간색 팔레트: 네 모서리 색 사이의 색과, 명암 단계(램프)를 고른다.

import { h, iconButton, slider } from '../dom.js';
import { mixColor, pack, shadeColor, toCss, toHex } from '../../core/color.js';
import { loadSetting, saveSetting } from '../../core/store.js';

const CORNERS = [pack(0xf9, 0xc7, 0x84), pack(0xa9, 0x3b, 0x3f), pack(0x97, 0xe0, 0xe8), pack(0x18, 0x24, 0x4f)];

/** 색 하나로 어두운 → 밝은 명암 단계를 만든다. 어두울수록 파랑, 밝을수록 노랑 쪽으로 기운다. */
export function makeRamp(color, steps = 7, hue = 10) {
  const mid = (steps - 1) / 2;
  return Array.from({ length: steps }, (_, i) => (i === mid ? color : shadeColor(color, (i - mid) * 0.13, Math.abs(i - mid) * hue)));
}

export function mixPalette(app) {
  const state = { corners: CORNERS, n: 7, ...loadSetting('mix', {}) };
  const grid = h('div.mix-grid', { role: 'group', 'aria-label': '중간색' });
  const ramp = h('div.ramp', { role: 'group', 'aria-label': '명암 단계' });
  const corners = [0, 1, 2, 3].map((i) => {
    const b = h('button', { type: 'button', className: `corner c${i}`, title: '클릭하면 지금 색을 이 모서리에 넣습니다' });
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (!app.paintColor) return;
      state.corners = state.corners.map((c, j) => (j === i ? app.paintColor : c));
      save();
    });
    return b;
  });

  const cell = (c) => {
    const b = h('button.cell', { type: 'button', title: toHex(c), style: { background: toCss(c) } });
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => app.setColor(c));
    return b;
  };

  const build = () => {
    const { n, corners: k } = state;
    grid.style.setProperty('--n', n);
    const cells = [];
    for (let y = 0; y < n; y++) {
      const left = mixColor(k[0], k[2], y / (n - 1));
      const right = mixColor(k[1], k[3], y / (n - 1));
      for (let x = 0; x < n; x++) cells.push(cell(mixColor(left, right, x / (n - 1))));
    }
    grid.replaceChildren(...cells);
    corners.forEach((b, i) => (b.style.background = toCss(k[i])));
  };
  const save = () => {
    saveSetting('mix', state);
    build();
  };

  const updateRamp = () => {
    const c = app.colors[app.editSlot].c;
    ramp.replaceChildren(...makeRamp(c).map(cell));
  };

  const steps = slider({
    label: '단계', value: state.n, min: 3, max: 16, numWidth: 26,
    onInput: (n) => {
      state.n = n;
      save();
    },
  });
  const el = h(
    'div.column-palette.mix',
    h('div.mix-box', corners, grid),
    steps.el,
    h(
      'div.ramp-row',
      h('span.label', '명암'),
      ramp,
      iconButton('plus', '이 명암 단계를 컬러 세트에 추가', () => {
        const have = new Set(app.setColors);
        const add = makeRamp(app.colors[app.editSlot].c).filter((c) => !have.has(c));
        app.updateSet([...app.setColors, ...add]);
        app.toast(`‘${app.set.name}’에 ${add.length}색을 추가했습니다.`);
      }),
    ),
  );
  app.on('color', updateRamp);
  build();
  updateRamp();
  return { id: 'mix', title: '중간색', icon: 'mix', el };
}
