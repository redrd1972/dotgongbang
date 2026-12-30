// 태그(프레임 구간 이름표) 편집

import { h, numberInput, select } from '../dom.js';
import { openDialog, row } from '../dialog.js';
import { TAG_COLORS } from '../../core/ops.js';

/** 고친 태그를 돌려준다. 취소하면 null, 삭제를 누르면 'delete'. */
export async function tagDialog(doc, tag, isNew = false) {
  const last = doc.state.frames.length;
  const name = h('input.text', { type: 'text', value: tag.name, 'aria-label': '이름' });
  const from = numberInput({ value: tag.from + 1, min: 1, max: last, width: 48, label: '시작 프레임' });
  const to = numberInput({ value: tag.to + 1, min: 1, max: last, width: 48, label: '끝 프레임' });
  let color = tag.color;
  const dots = TAG_COLORS.map((c) => {
    const b = h('button.color-dot', { type: 'button', style: { background: c }, 'aria-label': c, className: c === color ? 'color-dot on' : 'color-dot' });
    b.addEventListener('click', () => {
      color = c;
      dots.forEach((d) => d.classList.toggle('on', d === b));
    });
    return b;
  });
  const dir = select({
    label: '재생 방향',
    value: tag.dir,
    options: [
      { id: 'forward', name: '앞으로' },
      { id: 'reverse', name: '거꾸로' },
      { id: 'pingpong', name: '왕복' },
    ],
  });
  return openDialog({
    title: isNew ? '태그 추가' : '태그 편집',
    width: 360,
    body: [row('이름', name), row('구간', from.el, h('span', '–'), to.el, h('span', '번 프레임')), row('재생 방향', dir.el), row('색', dots)],
    buttons: [
      {
        label: '확인',
        primary: true,
        run: () => {
          const a = Math.min(from.value, to.value) - 1;
          const b = Math.max(from.value, to.value) - 1;
          return { ...tag, name: name.value.trim() || tag.name, from: a, to: b, color, dir: dir.el.value };
        },
      },
      ...(isNew ? [] : [{ label: '태그 삭제', value: 'delete' }]),
      { label: '취소', value: null },
    ],
  });
}
