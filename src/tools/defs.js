// 도구와 보조 도구 목록, 도구 속성의 항목 정의

import { BRUSH_SHAPES } from './brush.js';
import { DITHERS, PATTERNS } from '../core/pattern.js';

const pairs = (list) => list.map(([id, name]) => ({ id, name }));

/** 도구 속성 팔레트에 나오는 항목. type에 따라 그리는 방법이 달라진다. */
export const PARAMS = {
  size: { label: '브러시 크기', type: 'slider', min: 1, max: 200, curve: 2.4 },
  opacity: { label: '불투명도', type: 'slider', min: 1, max: 100 },
  shape: { label: '브러시 모양', type: 'icons', options: BRUSH_SHAPES.map((s) => ({ ...s, icon: `shape-${s.id}` })) },
  pattern: { label: '무늬', type: 'pattern', options: PATTERNS },
  perfect: { label: '픽셀 퍼펙트', type: 'check', hint: '1px 선이 꺾이는 곳의 뭉친 픽셀을 없앱니다' },
  stabilize: { label: '손떨림 보정', type: 'slider', min: 0, max: 20 },
  ink: {
    label: '그리는 방법',
    type: 'select',
    options: pairs([
      ['normal', '표준'],
      ['behind', '그림 뒤에 그리기'],
      ['replace', '보조색 픽셀만 바꾸기'],
    ]),
  },
  pressure: { label: '필압으로 크기 조절', type: 'check' },
  density: { label: '입자 밀도', type: 'slider', min: 1, max: 100 },
  tolerance: { label: '색 허용 오차', type: 'slider', min: 0, max: 128 },
  diagonal: { label: '대각선으로 이어진 곳도 포함', type: 'check' },
  grow: { label: '영역 확장', type: 'slider', min: 0, max: 8 },
  ref: {
    label: '참조',
    type: 'select',
    options: pairs([
      ['layer', '편집 레이어'],
      ['all', '보이는 모든 레이어'],
      ['reference', '참조 레이어로 지정한 것'],
    ]),
  },
  op: {
    label: '작성 방법',
    type: 'icons',
    options: [
      { id: 'new', name: '신규 선택', icon: 'sel-new' },
      { id: 'add', name: '추가 선택 (Shift)', icon: 'sel-add' },
      { id: 'sub', name: '부분 해제 (Alt)', icon: 'sel-sub' },
      { id: 'and', name: '겹친 곳만 선택', icon: 'sel-and' },
    ],
  },
  paint: {
    label: '선 · 채색',
    type: 'icons',
    options: [
      { id: 'line', name: '선만', icon: 'paint-line' },
      { id: 'fill', name: '채색만', icon: 'paint-fill' },
      { id: 'both', name: '선(그리기 색)과 채색(보조색)', icon: 'paint-both' },
    ],
  },
  radius: { label: '모서리 둥글기', type: 'slider', min: 0, max: 32 },
  even: { label: '계단 간격 고르게', type: 'check', hint: '2:1, 3:1 같은 깔끔한 도트 직선을 그립니다' },
  closed: { label: '선 닫기', type: 'check' },
  form: { label: '모양', type: 'select', options: pairs([['linear', '선형'], ['radial', '원형']]) },
  dither: { label: '디더링', type: 'select', options: DITHERS },
  steps: { label: '색 단계', type: 'slider', min: 2, max: 16 },
  area: { label: '칠할 범위', type: 'select', options: pairs([['all', '레이어 전체'], ['same', '이어진 같은 색']]) },
  to: { label: '끝 색', type: 'select', options: pairs([['sub', '보조색'], ['clear', '투명']]) },
  shadeBy: { label: '색 고르기', type: 'select', options: pairs([['auto', '명도·색상 계산'], ['set', '컬러 세트의 옆 칸']]) },
  amount: { label: '명도 변화', type: 'slider', min: 1, max: 50 },
  hue: { label: '색상 이동', type: 'slider', min: 0, max: 60 },
  allFrames: { label: '모든 프레임 함께 이동', type: 'check' },
};

const BRUSH = { size: 1, opacity: 100, shape: 'round', pattern: 'solid', perfect: false, stabilize: 0, ink: 'normal', pressure: false };
const BRUSH_SHOW = ['size', 'opacity', 'shape', 'pattern', 'ink', 'perfect', 'stabilize', 'pressure'];
const ERASE_SHOW = ['size', 'opacity', 'shape', 'pattern', 'perfect', 'stabilize', 'pressure'];
const FILL = { tolerance: 0, diagonal: false, ref: 'layer', grow: 0, opacity: 100, pattern: 'solid' };
const FIGURE = { size: 1, opacity: 100, shape: 'round', pattern: 'solid' };
const SELECT_PEN = { size: 5, shape: 'round' };

export const TOOL_GROUPS = [
  {
    id: 'zoom', name: '확대/축소', key: 'Slash', icon: 'zoom',
    subs: [
      { id: 'zoom-in', name: '확대', kind: 'zoom', icon: 'zoom-in', params: {}, dir: 1, show: [], note: '클릭하면 한 단계씩, 좌우로 끌면 부드럽게 바뀝니다. Alt를 누르면 반대로 움직입니다.' },
      { id: 'zoom-out', name: '축소', kind: 'zoom', icon: 'zoom-out', params: {}, dir: -1, show: [], note: '클릭하면 한 단계씩 축소합니다. Alt를 누르면 확대합니다.' },
    ],
  },
  {
    id: 'hand', name: '이동', key: 'KeyH', icon: 'hand',
    subs: [
      { id: 'hand-pan', name: '손바닥', kind: 'hand', icon: 'hand', params: {}, show: [], note: '끌어서 보는 위치를 옮깁니다. 어느 도구에서든 Space를 누르면 잠시 이 도구가 됩니다.' },
      { id: 'hand-rotate', name: '회전', kind: 'rotate', icon: 'rotate', params: {}, show: [], note: '끌어서 캔버스를 돌려 봅니다. 그림은 바뀌지 않습니다. Shift를 누르면 15°씩 돌아갑니다.' },
    ],
  },
  {
    id: 'move', name: '레이어 이동', key: 'KeyK', icon: 'move',
    subs: [
      { id: 'move-layer', name: '레이어 이동', kind: 'move', icon: 'move', params: { allFrames: false }, show: ['allFrames'], note: '선택 범위가 있으면 그 안의 그림만 옮깁니다. 방향키로 1px씩, Shift+방향키로 8px씩 움직입니다.' },
      { id: 'move-pick', name: '클릭한 레이어 이동', kind: 'move', icon: 'move-pick', params: { allFrames: false }, pick: true, show: ['allFrames'], note: '클릭한 자리의 그림이 있는 레이어를 찾아 옮깁니다.' },
    ],
  },
  {
    id: 'select', name: '선택 범위', key: 'KeyM', icon: 'select-rect',
    subs: [
      { id: 'select-rect', name: '직사각형 선택', kind: 'select', form: 'rect', icon: 'select-rect', params: { op: 'new' }, show: ['op'], note: 'Shift 추가, Alt 부분 해제. 끄는 중에 Shift를 누르면 정사각형이 됩니다.' },
      { id: 'select-ellipse', name: '타원 선택', kind: 'select', form: 'ellipse', icon: 'select-ellipse', params: { op: 'new' }, show: ['op'], note: '끄는 중에 Shift를 누르면 정원이 됩니다.' },
      { id: 'select-lasso', name: '올가미 선택', kind: 'select', form: 'lasso', icon: 'select-lasso', params: { op: 'new' }, show: ['op'], note: '손으로 그은 선 안쪽을 고릅니다.' },
      { id: 'select-poly', name: '꺾은선 선택', kind: 'select', form: 'poly', icon: 'select-poly', params: { op: 'new' }, show: ['op'], note: '클릭해서 꼭짓점을 찍고, 더블클릭하거나 Enter로 닫습니다.' },
      { id: 'select-pen', name: '선택 펜', kind: 'select', form: 'pen', icon: 'select-pen', params: { ...SELECT_PEN }, show: ['size', 'shape'], note: '칠한 곳이 선택 범위에 더해집니다.' },
      { id: 'select-eraser', name: '선택 지우기', kind: 'select', form: 'eraser', icon: 'select-eraser', params: { ...SELECT_PEN }, show: ['size', 'shape'], note: '칠한 곳이 선택 범위에서 빠집니다.' },
    ],
  },
  {
    id: 'wand', name: '자동 선택', key: 'KeyW', icon: 'wand',
    subs: [
      { id: 'wand-layer', name: '편집 레이어만 참조 선택', kind: 'wand', icon: 'wand', params: { op: 'new', tolerance: 0, diagonal: false, ref: 'layer' }, contiguous: true, show: ['op', 'tolerance', 'diagonal', 'ref'] },
      { id: 'wand-all', name: '다른 레이어를 참조 선택', kind: 'wand', icon: 'wand-all', params: { op: 'new', tolerance: 0, diagonal: false, ref: 'all' }, contiguous: true, show: ['op', 'tolerance', 'diagonal', 'ref'] },
      { id: 'wand-color', name: '같은 색 모두 선택', kind: 'wand', icon: 'wand-color', params: { op: 'new', tolerance: 0, ref: 'layer' }, contiguous: false, show: ['op', 'tolerance', 'ref'] },
    ],
  },
  {
    id: 'picker', name: '스포이트', key: 'KeyI', icon: 'picker',
    subs: [
      { id: 'picker-screen', name: '표시색 취득', kind: 'picker', icon: 'picker', from: 'all', params: {}, show: [], note: '화면에 보이는 색을 가져옵니다. 그리는 중에는 Alt나 오른쪽 클릭으로 바로 쓸 수 있습니다.' },
      { id: 'picker-layer', name: '레이어에서 색 취득', kind: 'picker', icon: 'picker-layer', from: 'layer', params: {}, show: [], note: '편집 중인 레이어의 원래 색을 가져옵니다.' },
    ],
  },
  {
    id: 'pen', name: '펜', key: 'KeyP', icon: 'pen',
    subs: [
      { id: 'pen-dot', name: '도트 펜', kind: 'brush', icon: 'pen', params: { ...BRUSH }, show: BRUSH_SHOW },
      { id: 'pen-perfect', name: '픽셀 퍼펙트 펜', kind: 'brush', icon: 'pen-perfect', params: { ...BRUSH, perfect: true, stabilize: 3 }, show: BRUSH_SHOW },
      { id: 'pen-round', name: '둥근 펜', kind: 'brush', icon: 'pen-round', params: { ...BRUSH, size: 4 }, show: BRUSH_SHOW },
      { id: 'pen-square', name: '사각 펜', kind: 'brush', icon: 'pen-square', params: { ...BRUSH, size: 3, shape: 'square' }, show: BRUSH_SHOW },
      { id: 'pen-calli', name: '캘리 펜', kind: 'brush', icon: 'pen-calli', params: { ...BRUSH, size: 4, shape: 'slash', stabilize: 3 }, show: BRUSH_SHOW },
    ],
  },
  {
    id: 'brush', name: '붓 · 무늬', key: 'KeyB', icon: 'brush',
    subs: [
      { id: 'brush-check', name: '체크 디더', kind: 'brush', icon: 'dither', params: { ...BRUSH, size: 6, pattern: 'd50' }, show: BRUSH_SHOW },
      { id: 'brush-light', name: '옅은 디더', kind: 'brush', icon: 'dither', params: { ...BRUSH, size: 8, pattern: 'd25' }, show: BRUSH_SHOW },
      { id: 'brush-line', name: '가로줄 톤', kind: 'brush', icon: 'dither', params: { ...BRUSH, size: 8, shape: 'square', pattern: 'hline' }, show: BRUSH_SHOW },
      { id: 'brush-hatch', name: '빗금 톤', kind: 'brush', icon: 'dither', params: { ...BRUSH, size: 8, shape: 'square', pattern: 'diag' }, show: BRUSH_SHOW },
      { id: 'brush-spray', name: '스프레이', kind: 'brush', icon: 'spray', spray: true, params: { size: 14, opacity: 100, density: 35, ink: 'normal' }, show: ['size', 'density', 'opacity', 'ink'] },
    ],
  },
  {
    id: 'eraser', name: '지우개', key: 'KeyE', icon: 'eraser',
    subs: [
      { id: 'eraser-dot', name: '도트 지우개', kind: 'brush', icon: 'eraser', erase: true, params: { ...BRUSH, size: 1 }, show: ERASE_SHOW },
      { id: 'eraser-round', name: '큰 지우개', kind: 'brush', icon: 'eraser', erase: true, params: { ...BRUSH, size: 10 }, show: ERASE_SHOW },
      { id: 'eraser-dither', name: '디더 지우개', kind: 'brush', icon: 'dither', erase: true, params: { ...BRUSH, size: 6, pattern: 'd50' }, show: ERASE_SHOW },
    ],
  },
  {
    id: 'shade', name: '명암 · 색 바꾸기', key: 'KeyJ', icon: 'shade',
    subs: [
      { id: 'shade-light', name: '밝게 (하이라이트)', kind: 'brush', icon: 'shade-light', shade: 1, params: { ...BRUSH, size: 3, shadeBy: 'auto', amount: 14, hue: 12 }, show: ['size', 'shape', 'pattern', 'shadeBy', 'amount', 'hue'], note: '이미 그린 픽셀을 한 단계 밝게 합니다. 한 획 안에서는 한 번만 적용됩니다.' },
      { id: 'shade-dark', name: '어둡게 (그림자)', kind: 'brush', icon: 'shade-dark', shade: -1, params: { ...BRUSH, size: 3, shadeBy: 'auto', amount: 14, hue: 12 }, show: ['size', 'shape', 'pattern', 'shadeBy', 'amount', 'hue'], note: '이미 그린 픽셀을 한 단계 어둡게 합니다.' },
      { id: 'shade-replace', name: '색 바꾸기 붓', kind: 'brush', icon: 'replace', params: { ...BRUSH, size: 5, ink: 'replace' }, show: ['size', 'shape', 'pattern'], note: '보조색으로 칠해진 픽셀만 그리기 색으로 바꿉니다.' },
    ],
  },
  {
    id: 'fill', name: '채우기', key: 'KeyG', icon: 'fill',
    subs: [
      { id: 'fill-layer', name: '편집 레이어만 참조', kind: 'fill', icon: 'fill', params: { ...FILL }, contiguous: true, show: ['tolerance', 'diagonal', 'ref', 'grow', 'opacity', 'pattern'] },
      { id: 'fill-all', name: '다른 레이어를 참조', kind: 'fill', icon: 'fill-all', params: { ...FILL, ref: 'all' }, contiguous: true, show: ['tolerance', 'diagonal', 'ref', 'grow', 'opacity', 'pattern'], note: '선화 레이어의 선을 경계로 삼아 아래 레이어를 칠할 때 씁니다.' },
      { id: 'fill-enclose', name: '둘러싸고 칠하기', kind: 'enclose', icon: 'fill-enclose', params: { ref: 'all', opacity: 100, pattern: 'solid' }, show: ['ref', 'opacity', 'pattern'], note: '둘러싼 범위 안에서 선으로 막힌 빈 곳만 채웁니다.' },
      { id: 'fill-same', name: '같은 색 모두 바꾸기', kind: 'fill', icon: 'replace', params: { ...FILL }, contiguous: false, show: ['tolerance', 'opacity', 'pattern'], note: '클릭한 색과 같은 픽셀을 레이어 전체에서 바꿉니다.' },
      { id: 'fill-pattern', name: '무늬 채우기', kind: 'fill', icon: 'dither', params: { ...FILL, pattern: 'd50' }, contiguous: true, show: ['pattern', 'tolerance', 'diagonal', 'ref', 'opacity'] },
    ],
  },
  {
    id: 'gradient', name: '그라데이션', key: 'KeyG', icon: 'gradient',
    subs: [
      { id: 'grad-two', name: '그리기 색 → 보조색', kind: 'gradient', icon: 'gradient', params: { form: 'linear', dither: 'bayer4', steps: 2, area: 'all', to: 'sub' }, show: ['form', 'dither', 'steps', 'area', 'to'], note: '끌어서 방향과 길이를 정합니다. Shift를 누르면 45°씩 맞춰집니다.' },
      { id: 'grad-clear', name: '그리기 색 → 투명', kind: 'gradient', icon: 'gradient-clear', params: { form: 'linear', dither: 'bayer4', steps: 2, area: 'all', to: 'clear' }, show: ['form', 'dither', 'steps', 'area', 'to'] },
      { id: 'grad-steps', name: '단계 색(띠)', kind: 'gradient', icon: 'gradient-steps', params: { form: 'linear', dither: 'none', steps: 5, area: 'all', to: 'sub' }, show: ['form', 'dither', 'steps', 'area', 'to'] },
      { id: 'grad-radial', name: '원형', kind: 'gradient', icon: 'gradient-radial', params: { form: 'radial', dither: 'bayer4', steps: 3, area: 'all', to: 'sub' }, show: ['form', 'dither', 'steps', 'area', 'to'] },
    ],
  },
  {
    id: 'figure', name: '도형', key: 'KeyU', icon: 'figure',
    subs: [
      { id: 'fig-line', name: '직선', kind: 'figure', form: 'line', icon: 'fig-line', params: { ...FIGURE, even: true }, show: ['size', 'opacity', 'shape', 'pattern', 'even'], note: 'Shift를 누르면 0° · 26.6°(2:1) · 45° 같은 도트 각도에 맞춰집니다.' },
      { id: 'fig-curve', name: '곡선', kind: 'figure', form: 'curve', icon: 'fig-curve', params: { ...FIGURE, perfect: true }, show: ['size', 'opacity', 'shape', 'pattern', 'perfect'], note: '직선을 끌어 그은 다음, 마우스를 움직여 휘고 클릭해서 확정합니다.' },
      { id: 'fig-rect', name: '직사각형', kind: 'figure', form: 'rect', icon: 'fig-rect', params: { ...FIGURE, shape: 'square', paint: 'line', radius: 0 }, show: ['paint', 'size', 'radius', 'opacity', 'pattern'], note: 'Shift 정사각형, Alt 가운데에서부터.' },
      { id: 'fig-ellipse', name: '타원', kind: 'figure', form: 'ellipse', icon: 'fig-ellipse', params: { ...FIGURE, paint: 'line' }, show: ['paint', 'size', 'opacity', 'pattern'], note: 'Shift 정원, Alt 가운데에서부터.' },
      { id: 'fig-poly', name: '꺾은선 · 다각형', kind: 'figure', form: 'poly', icon: 'fig-poly', params: { ...FIGURE, closed: true, paint: 'line', perfect: false }, show: ['closed', 'paint', 'size', 'opacity', 'shape', 'pattern'], note: '클릭해서 점을 찍고, 더블클릭하거나 Enter로 끝냅니다. Backspace는 마지막 점을 지웁니다.' },
    ],
  },
  {
    id: 'text', name: '텍스트', key: 'KeyT', icon: 'text',
    subs: [
      { id: 'text-dot', name: '도트 텍스트', kind: 'text', icon: 'text', params: {}, show: [], note: '캔버스를 클릭한 다음 글자를 입력하세요. 가장자리가 번지지 않는 도트 글자가 됩니다. 글꼴 파일(.ttf)을 창에 끌어다 놓으면 그 글꼴로 쓸 수 있습니다.' },
    ],
  },
];

export const findSub = (id) => {
  for (const group of TOOL_GROUPS) for (const sub of group.subs) if (sub.id === id) return { group, sub };
  return null;
};
