// 메뉴 막대의 구성

import { menuBar } from './menu.js';

/** 문자열은 명령 이름, null은 구분선, [이름, 목록]은 하위 메뉴, 함수는 그때그때 만드는 항목이다. */
const MENUS = [
  ['파일', [
    'file-new', 'file-open', 'file-recover', null, 'file-close', 'file-save', 'file-save-as', null,
    ['가져오기', ['import-image', 'import-sheet', null, 'font-add']],
    ['내보내기', ['export-png', 'export-gif', 'export-apng', 'export-sheet', 'export-frames']],
    null, 'settings', 'shortcut-settings',
  ]],
  ['편집', [
    'undo', 'redo', null, 'cut', 'copy', 'copy-merged', 'paste', 'paste-into', 'clear', 'clear-outside', null, 'fill', null,
    ['색조 보정', ['adjust-hsl', 'adjust-brightness', 'adjust-posterize', 'invert-colors', 'adjust-gradient', 'map-palette']],
    ['변형', ['transform', null, 'flip-layer-h', 'flip-layer-v']],
    null, 'image-size', 'canvas-size', 'crop-selection', 'crop-content',
    ['캔버스 회전/반전', ['canvas-rotate-r', 'canvas-rotate-l', 'canvas-rotate-180', null, 'canvas-flip-h', 'canvas-flip-v']],
  ]],
  ['애니메이션', [
    'frame-new', 'frame-empty', 'frame-link', 'frame-duplicate', 'frame-delete', 'frame-reverse', null,
    'frame-duration', 'frame-rate', 'tag-new', null,
    ['셀', ['cel-link', 'cel-unlink', 'cel-clear', null, 'layer-fixed']],
    null, 'play', 'loop', 'frame-first', 'frame-prev', 'frame-next', 'frame-last', null, 'onion', 'onion-settings',
  ]],
  ['레이어', [
    'layer-new', 'layer-folder', 'layer-paper', 'layer-duplicate', 'layer-delete', 'layer-rename', null,
    ['레이어 설정', ['layer-clip', 'layer-reference', 'layer-draft', 'layer-lock', 'layer-lock-alpha', 'layer-fixed']],
    'layer-group', 'layer-ungroup', null,
    'layer-rasterize', 'layer-transfer', 'layer-merge-down', 'layer-merge-selected', 'layer-merge-visible', 'layer-stamp', 'layer-flatten', null,
    ['레이어 순서', ['layer-up', 'layer-down', null, 'layer-above', 'layer-below']],
  ]],
  ['선택 범위', [
    'select-all', 'deselect', 'reselect', 'select-invert', null, 'select-grow', 'select-shrink', 'select-border', null,
    'select-layer-alpha', 'select-color', null, 'show-selection', 'show-launcher',
  ]],
  ['표시', [
    ['회전/반전', ['rotate-left', 'rotate-right', 'view-flip-h', 'view-flip-v', null, 'view-reset']],
    'zoom-in', 'zoom-out', 'zoom-100', 'zoom-fit', null,
    'grid', 'tile-grid', 'grid-settings', null, 'wrap', 'sym-h', 'sym-v', 'sym-center', null, 'palettes', 'theme',
  ]],
  ['필터', ['filter-outline', 'filter-replace', 'filter-noise', 'filter-harden', null, 'recolor', 'map-palette', 'palette-from-image']],
  ['창', [(app) => paletteItems(app), null, 'palettes', 'layout-reset']],
  ['도움말', ['shortcuts', 'shortcut-settings', 'sample', null, 'about']],
];

function paletteItems(app) {
  const { layout } = app;
  return Object.values(layout.palettes).map((p) => ({ label: p.title, checked: layout.isVisible(p.id), run: () => layout.toggle(p.id) }));
}

function expand(app, list) {
  return list.flatMap((item) => {
    if (item === null) return [null];
    if (typeof item === 'function') return item(app);
    if (Array.isArray(item)) return [{ label: item[0], items: expand(app, item[1]) }];
    return [app.menuItem(item)];
  });
}

export const appMenu = (app) => menuBar(MENUS.map(([label, list]) => ({ label, items: () => expand(app, list) })));
