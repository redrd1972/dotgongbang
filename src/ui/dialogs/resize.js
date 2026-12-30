// 캔버스 사이즈 변경, 이미지 크기 변경

import { checkbox, h, numberInput, select } from '../dom.js';
import { openDialog, row } from '../dialog.js';

/** {w, h, dx, dy} */
export function canvasSizeDialog(doc) {
  let anchor = [0, 0];
  const width = numberInput({ value: doc.w, min: 1, max: 4096, width: 58, label: '폭', onChange: () => sync() });
  const height = numberInput({ value: doc.h, min: 1, max: 4096, width: 58, label: '높이', onChange: () => sync() });
  const note = h('span.dim');
  const cells = [];
  const pad = h('div.anchor', { role: 'group', 'aria-label': '기준점' });
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      const b = h('button', { type: 'button', 'aria-label': `기준점 ${['위', '가운데', '아래'][y + 1]} ${['왼쪽', '가운데', '오른쪽'][x + 1]}` });
      b.addEventListener('click', () => {
        anchor = [x, y];
        sync();
      });
      cells.push({ b, x, y });
      pad.append(b);
    }
  }
  const sync = () => {
    for (const { b, x, y } of cells) b.classList.toggle('on', x === anchor[0] && y === anchor[1]);
    const dw = width.value - doc.w;
    const dh = height.value - doc.h;
    const sign = (n) => (n > 0 ? `+${n}` : String(n));
    note.textContent = dw || dh ? `가로 ${sign(dw)}px, 세로 ${sign(dh)}px` : '크기가 그대로입니다';
  };
  sync();
  return openDialog({
    title: '캔버스 사이즈 변경',
    width: 380,
    body: [
      row('현재 크기', `${doc.w} × ${doc.h}px`),
      row('새 크기', h('span', '폭'), width.el, h('span', '높이'), height.el, h('span', 'px')),
      row('기준점', pad, note),
      h('p.message.small', '기준점 자리에 그림을 두고 나머지 방향으로 캔버스를 늘리거나 자릅니다. 잘려 나간 그림도 캔버스를 다시 늘리면 나타납니다.'),
    ],
    buttons: [
      {
        label: '확인',
        primary: true,
        run: () => {
          const dw = width.value - doc.w;
          const dh = height.value - doc.h;
          return { w: width.value, h: height.value, dx: Math.floor((dw * (anchor[0] + 1)) / 2), dy: Math.floor((dh * (anchor[1] + 1)) / 2) };
        },
      },
      { label: '취소', value: null },
    ],
  });
}

/** {w, h, smooth} */
export function imageSizeDialog(doc) {
  let lock = true;
  const ratio = doc.w / doc.h;
  const width = numberInput({ value: doc.w, min: 1, max: 4096, width: 58, label: '폭', onChange: (v) => lock && height.set(Math.max(1, Math.round(v / ratio))) });
  const height = numberInput({ value: doc.h, min: 1, max: 4096, width: 58, label: '높이', onChange: (v) => lock && width.set(Math.max(1, Math.round(v * ratio))) });
  const times = [0.25, 0.5, 2, 3, 4, 8].map((k) => {
    const b = h('button.btn.small', { type: 'button' }, `×${k}`);
    b.addEventListener('click', () => {
      width.set(Math.max(1, Math.min(4096, Math.round(doc.w * k))));
      height.set(Math.max(1, Math.min(4096, Math.round(doc.h * k))));
    });
    return b;
  });
  const method = select({
    label: '보간 방법',
    value: 'nearest',
    options: [
      { id: 'nearest', name: '하드 윤곽 (도트 그대로)' },
      { id: 'smooth', name: '도트 다듬기 (Scale2x)' },
    ],
  });
  return openDialog({
    title: '이미지 크기 변경',
    width: 400,
    body: [
      row('현재 크기', `${doc.w} × ${doc.h}px`),
      row('새 크기', h('span', '폭'), width.el, h('span', '높이'), height.el, h('span', 'px')),
      row('배율', times),
      row('', checkbox({ label: '가로세로 비율 고정', value: true, onChange: (v) => (lock = v) }).el),
      row('보간 방법', method.el),
    ],
    buttons: [
      { label: '확인', primary: true, run: () => ({ w: width.value, h: height.value, smooth: method.el.value === 'smooth' }) },
      { label: '취소', value: null },
    ],
  });
}

