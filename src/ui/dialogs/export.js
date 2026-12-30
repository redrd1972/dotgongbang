// 내보내기와 스프라이트 시트 가져오기

import { checkbox, h, numberInput, select } from '../dom.js';
import { openDialog, row } from '../dialog.js';
import { loadSetting, saveSetting } from '../../core/store.js';
import { pixelsToCanvas } from '../dom.js';

export const FORMATS = {
  png: { name: '화상 (PNG)', ext: '.png', many: false },
  gif: { name: '애니메이션 GIF', ext: '.gif', many: true },
  apng: { name: '애니메이션 PNG (APNG)', ext: '.png', many: true },
  sheet: { name: '스프라이트 시트', ext: '.png', many: true },
  frames: { name: '연번 화상 (ZIP)', ext: '.zip', many: true },
};

const MAX_SIDE = 16384;

/** 고른 설정을 돌려준다. {format, scale, paper, from, to, loop, layout, columns, border, gap, json} */
export function exportDialog(doc, format) {
  const { state } = doc;
  const saved = { scale: 1, loop: true, layout: 'grid', columns: 0, border: 0, gap: 0, json: true, ...loadSetting('export', {}) };
  const paperLayer = state.layers.find((l) => l.type === 'paper');
  const last = state.frames.length - 1;
  let kind = format;

  const size = h('span');
  const body = h('div.stack');
  const formatPick = select({ label: '형식', value: kind, options: Object.entries(FORMATS).map(([id, f]) => ({ id, name: f.name })), onChange: (v) => { kind = v; sync(); } });
  const scale = numberInput({ value: saved.scale, min: 1, max: 64, width: 44, label: '배율', onChange: () => sync() });
  const quick = [1, 2, 4, 8, 10].map((k) => {
    const b = h('button.btn.small', { type: 'button' }, `${k}배`);
    b.addEventListener('click', () => {
      scale.set(k);
      sync();
    });
    return b;
  });
  const paper = checkbox({ label: '용지 포함', value: Boolean(paperLayer?.visible), title: '끄면 배경이 투명해집니다' });
  const ranges = [
    { id: 'all', name: `모든 프레임 (${last + 1}장)` },
    { id: 'current', name: `현재 프레임 (${doc.frame + 1}번)` },
    ...(doc.range ? [{ id: 'range', name: `고른 프레임 (${doc.range.from + 1}–${doc.range.to + 1}번)` }] : []),
    ...state.tags.map((t) => ({ id: `tag:${t.id}`, name: `태그: ${t.name} (${t.from + 1}–${t.to + 1}번)` })),
  ];
  const range = select({ label: '범위', value: doc.range ? 'range' : 'all', options: ranges, onChange: () => sync() });
  const loop = checkbox({ label: '계속 반복', value: saved.loop });
  const layout = select({
    label: '배치',
    value: saved.layout,
    options: [
      { id: 'grid', name: '격자' },
      { id: 'row', name: '가로 한 줄' },
      { id: 'column', name: '세로 한 줄' },
    ],
    onChange: () => sync(),
  });
  const columns = numberInput({ value: saved.columns || Math.ceil(Math.sqrt(last + 1)), min: 1, max: 256, width: 44, label: '한 줄에', onChange: () => sync() });
  const border = numberInput({ value: saved.border, min: 0, max: 64, width: 40, label: '바깥 여백', onChange: () => sync() });
  const gap = numberInput({ value: saved.gap, min: 0, max: 64, width: 40, label: '간격', onChange: () => sync() });
  const json = checkbox({ label: '좌표 파일(JSON)도 함께 저장', value: saved.json, title: '게임 엔진에서 읽을 수 있는 프레임 위치와 태그 정보입니다. 두 파일을 ZIP으로 묶어 저장합니다.' });

  const span = () => {
    if (!FORMATS[kind].many || range.el.value === 'current') return [doc.frame, doc.frame];
    if (range.el.value === 'range') return [doc.range.from, doc.range.to];
    const tag = state.tags.find((t) => range.el.value === `tag:${t.id}`);
    return tag ? [tag.from, tag.to] : [0, last];
  };
  const cols = (n) => (layout.el.value === 'row' ? n : layout.el.value === 'column' ? 1 : Math.min(n, columns.value));
  const outSize = () => {
    const [a, b] = span();
    const n = b - a + 1;
    const k = scale.value;
    if (kind !== 'sheet') return [state.w * k, state.h * k];
    const c = cols(n);
    const r = Math.ceil(n / c);
    return [(border.value * 2 + c * state.w + (c - 1) * gap.value) * k, (border.value * 2 + r * state.h + (r - 1) * gap.value) * k];
  };
  const rows = {
    range: row('범위', range.el),
    loop: row('반복', loop.el),
    layout: row('배치', layout.el),
    columns: row('한 줄에', columns.el, h('span', '장')),
    space: row('여백', h('span', '바깥'), border.el, h('span', '사이'), gap.el, h('span', 'px')),
    json: row('', json.el),
  };
  body.append(row('형식', formatPick.el), row('배율', scale.el, h('span', '배'), quick), rows.range, rows.loop, rows.layout, rows.columns, rows.space, rows.json, row('배경', paper.el), row('저장 크기', size));

  const sync = () => {
    const show = (el, on) => (el.style.display = on ? '' : 'none');
    show(rows.range, FORMATS[kind].many && last > 0);
    show(rows.loop, kind === 'gif' || kind === 'apng');
    for (const k of ['layout', 'space', 'json']) show(rows[k], kind === 'sheet');
    show(rows.columns, kind === 'sheet' && layout.el.value === 'grid');
    const [w, ht] = outSize();
    const [a, b] = span();
    size.textContent = `${w} × ${ht}px${FORMATS[kind].many && kind !== 'sheet' ? `, ${b - a + 1}장` : ''}`;
    size.classList.toggle('bad', Math.max(w, ht) > MAX_SIDE);
  };
  sync();

  return openDialog({
    title: '내보내기',
    width: 420,
    body,
    buttons: [
      {
        label: '내보내기',
        primary: true,
        run: () => {
          const [w, ht] = outSize();
          if (Math.max(w, ht) > MAX_SIDE) return false;
          const [from, to] = span();
          const o = { scale: scale.value, loop: loop.value, layout: layout.el.value, columns: columns.value, border: border.value, gap: gap.value, json: json.value };
          saveSetting('export', o);
          return { ...o, format: kind, paper: paper.value, from, to, columns: cols(to - from + 1) };
        },
      },
      { label: '취소', value: null },
    ],
  });
}

/** 시트를 자를 칸을 미리 보여 주며 묻는다. {w, h, x, y, gap, ms} */
export function sheetDialog(img) {
  // 세로 길이만 한 정사각형 칸이 가로로 딱 떨어지면 그것을 먼저 권한다.
  const guess = img.w % img.h === 0 ? img.h : [64, 48, 32, 24, 16].find((n) => img.w % n === 0 && img.h % n === 0) ?? Math.min(img.w, img.h, 32);
  const view = h('canvas.sheet-view');
  const num = (label, value, min, max) => numberInput({ value, min, max, width: 46, label, onChange: () => draw() });
  const w = num('칸 폭', guess, 1, img.w);
  const ht = num('칸 높이', Math.min(guess, img.h), 1, img.h);
  const x = num('시작 X', 0, 0, img.w - 1);
  const y = num('시작 Y', 0, 0, img.h - 1);
  const gap = num('간격', 0, 0, 64);
  const ms = num('프레임 길이', 100, 10, 10000);
  const info = h('span');
  const src = pixelsToCanvas(img.px, img.w, img.h);
  const draw = () => {
    const k = Math.min(380 / img.w, 240 / img.h, 8);
    view.width = Math.round(img.w * k);
    view.height = Math.round(img.h * k);
    const g = view.getContext('2d');
    g.imageSmoothingEnabled = k < 1;
    g.drawImage(src, 0, 0, view.width, view.height);
    g.strokeStyle = '#e5484d';
    let n = 0;
    for (let sy = y.value; sy + ht.value <= img.h; sy += ht.value + gap.value) {
      for (let sx = x.value; sx + w.value <= img.w; sx += w.value + gap.value) {
        n++;
        if (n < 2000) g.strokeRect(Math.round(sx * k) + 0.5, Math.round(sy * k) + 0.5, Math.round(w.value * k) - 1, Math.round(ht.value * k) - 1);
      }
    }
    info.textContent = `${n}칸으로 나뉩니다 (끝의 빈 칸은 빼고 가져옵니다)`;
  };
  draw();
  return openDialog({
    title: '스프라이트 시트 가져오기',
    width: 430,
    body: [
      h('div.sheet-box', view),
      row('칸 크기', w.el, h('span', '×'), ht.el, h('span', 'px')),
      row('시작 위치', h('span', 'X'), x.el, h('span', 'Y'), y.el, h('span', '간격'), gap.el),
      row('프레임 길이', ms.el, h('span', 'ms')),
      row('결과', info),
    ],
    buttons: [
      { label: '가져오기', primary: true, run: () => ({ w: w.value, h: ht.value, x: x.value, y: y.value, gap: gap.value, ms: ms.value }) },
      { label: '취소', value: null },
    ],
  });
}
