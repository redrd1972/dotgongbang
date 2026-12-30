// 신규 대화상자

import { checkbox, h, iconButton, numberInput, select } from '../dom.js';
import { openDialog, row } from '../dialog.js';
import { parseHex, toHex } from '../../core/color.js';
import { loadSetting, saveSetting } from '../../core/store.js';

const PRESETS = [
  { id: '16x16', name: '아이콘 16 × 16' },
  { id: '24x24', name: '작은 캐릭터 24 × 24' },
  { id: '32x32', name: '캐릭터 32 × 32' },
  { id: '48x48', name: '캐릭터 48 × 48' },
  { id: '64x64', name: '캐릭터 64 × 64' },
  { id: '96x96', name: '큰 캐릭터 96 × 96' },
  { id: '128x128', name: '일러스트 128 × 128' },
  { id: '256x256', name: '일러스트 256 × 256' },
  null,
  { id: '160x144', name: '게임보이 화면 160 × 144' },
  { id: '240x160', name: 'GBA 화면 240 × 160' },
  { id: '256x224', name: '패미컴 화면 256 × 224' },
  { id: '320x180', name: '와이드 배경 320 × 180' },
  null,
  { id: 'custom', name: '사용자 지정' },
];

/** {name, w, h, paper, frames, fps} — 취소하면 null */
export function newDialog(count) {
  const last = { w: 64, h: 64, paper: '#ffffff', usePaper: true, animate: false, frames: 4, fps: 12, ...loadSetting('new', {}) };
  const name = h('input.text', { type: 'text', value: `일러스트${count}`, 'aria-label': '파일명' });
  const idOf = () => {
    const id = `${width.value}x${height.value}`;
    return PRESETS.some((p) => p?.id === id) ? id : 'custom';
  };
  const width = numberInput({ value: last.w, min: 1, max: 4096, width: 58, label: '폭', onChange: () => preset.set(idOf()) });
  const height = numberInput({ value: last.h, min: 1, max: 4096, width: 58, label: '높이', onChange: () => preset.set(idOf()) });
  const preset = select({
    label: '프리셋',
    options: PRESETS,
    value: idOf(),
    onChange: (v) => {
      if (v === 'custom') return;
      const [w, ht] = v.split('x').map(Number);
      width.set(w);
      height.set(ht);
    },
  });
  const swap = iconButton('swap', '폭과 높이 바꾸기', () => {
    const w = width.value;
    width.set(height.value);
    height.set(w);
    preset.set(idOf());
  });
  const paperColor = h('input.color', { type: 'color', value: last.paper, 'aria-label': '용지 색' });
  const paper = checkbox({ label: '용지 색', value: last.usePaper, title: '끄면 배경이 투명한 그림이 됩니다', onChange: (v) => (paperColor.disabled = !v) });
  paperColor.disabled = !last.usePaper;
  const frames = numberInput({ value: last.frames, min: 1, max: 500, width: 48, label: '프레임 수' });
  const fps = numberInput({ value: last.fps, min: 1, max: 60, width: 48, label: '프레임 레이트' });
  const anim = row('', h('span', '프레임 수'), frames.el, h('span', '프레임 레이트'), fps.el);
  const animate = checkbox({ label: '움직이는 일러스트 만들기', value: last.animate, onChange: (v) => (anim.style.display = v ? '' : 'none') });
  anim.style.display = last.animate ? '' : 'none';

  return openDialog({
    title: '신규',
    width: 420,
    body: [
      row('파일명', name),
      h('div.split'),
      row('프리셋', preset.el),
      row('캔버스', h('span', '폭'), width.el, h('span', '높이'), height.el, h('span', 'px'), swap),
      row('용지', paper.el, paperColor),
      h('div.split'),
      row('애니메이션', animate.el),
      anim,
    ],
    buttons: [
      {
        label: '확인',
        primary: true,
        run: () => {
          const o = { w: width.value, h: height.value, paper: paperColor.value, usePaper: paper.value, animate: animate.value, frames: frames.value, fps: fps.value };
          saveSetting('new', o);
          return {
            name: name.value.trim() || '제목 없음',
            w: o.w,
            h: o.h,
            paper: o.usePaper ? parseHex(toHex(parseHex(o.paper))) : null,
            frames: o.animate ? o.frames : 1,
            fps: o.fps,
          };
        },
      },
      { label: '취소', value: null },
    ],
  });
}
