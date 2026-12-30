// 선택 범위 메뉴

import { borderSelection, combineSelection, growSelection, invertSelection, selectAll, selectionFromPixels, shrinkSelection } from '../core/selection.js';
import { celAt, celPixels, findLayer } from '../core/state.js';
import { renderFrame } from '../core/compositor.js';
import { h, numberInput } from '../ui/dom.js';
import { openDialog, row } from '../ui/dialog.js';

export function selectCommands(app) {
  const has = () => app.doc.state.sel;
  const set = (label, sel) => {
    const { doc } = app;
    if (!sel && !doc.state.sel) return;
    doc.commit(label, { ...doc.state, sel }, { picked: doc.picked });
  };

  const resize = (id, label, fn) => ({
    id,
    label: `${label}…`,
    enabled: has,
    run: async () => {
      const { doc } = app;
      const n = numberInput({ value: 1, min: 1, max: 64, width: 48, label: '픽셀 수' });
      const ok = await openDialog({ title: label, width: 280, body: row('크기', n.el, h('span', 'px')) });
      if (ok) set(label, fn(doc.state.sel, n.value));
    },
  });

  return [
    { id: 'select-all', label: '전체 선택', key: 'Ctrl+KeyA', run: () => set('전체 선택', selectAll(app.doc.w, app.doc.h)) },
    { id: 'deselect', label: '선택 해제', icon: 'deselect', key: 'Ctrl+KeyD', enabled: has, run: () => set('선택 해제', null) },
    { id: 'reselect', label: '재선택', key: 'Ctrl+Shift+KeyD', enabled: () => app.doc.lastSelection && !has(), run: () => {
      const { lastSelection: s, w, h: ht } = app.doc;
      if (s.w === w && s.h === ht) set('재선택', s);
      else app.toast('캔버스 크기가 달라져 이전 선택 범위를 쓸 수 없습니다.');
    } },
    { id: 'select-invert', label: '선택 범위 반전', icon: 'invert', key: 'Ctrl+Shift+KeyI', run: () => set('선택 범위 반전', invertSelection(app.doc.state.sel, app.doc.w, app.doc.h)) },
    resize('select-grow', '선택 범위 확장', growSelection),
    resize('select-shrink', '선택 범위 축소', shrinkSelection),
    resize('select-border', '선택 범위 테두리만 남기기', borderSelection),
    { id: 'grow-1', label: '선택 범위 1px 확장', icon: 'plus', enabled: has, run: () => set('선택 범위 확장', growSelection(app.doc.state.sel, 1)) },
    { id: 'shrink-1', label: '선택 범위 1px 축소', icon: 'minus', enabled: has, run: () => set('선택 범위 축소', shrinkSelection(app.doc.state.sel, 1)) },
    {
      id: 'select-layer-alpha', label: '레이어의 그림 모양대로 선택',
      run: (id) => {
        const { doc } = app;
        const layer = findLayer(doc.state, id ?? doc.layerId)?.layer;
        const px = layer?.type === 'raster'
          ? celPixels(celAt(layer, doc.frame), doc.w, doc.h)
          : renderFrame({ ...doc.state, layers: layer?.children ?? [] }, doc.frame, { skipPaper: true });
        const sel = selectionFromPixels(px, doc.w, doc.h);
        if (sel) set('그림 모양대로 선택', sel);
        else app.toast('이 레이어의 현재 프레임에는 그림이 없습니다.');
      },
    },
    {
      id: 'select-color', label: '지금 색으로 칠해진 곳 선택',
      run: (color = app.paintColor) => {
        const { doc } = app;
        const px = renderFrame(doc.state, doc.frame, { skipPaper: true });
        const mask = new Uint8Array(px.length);
        for (let i = 0; i < px.length; i++) if (px[i] === color) mask[i] = 1;
        const sel = combineSelection(null, mask, doc.w, doc.h);
        if (sel) set('색으로 선택', sel);
        else app.toast('이 색으로 칠해진 곳이 없습니다.');
      },
    },
    { id: 'show-selection', label: '선택 범위 경계선 표시', icon: 'show-sel', global: true, session: 'keep', key: 'Ctrl+KeyH', checked: () => app.settings.showSelection, run: () => app.toggleSetting('showSelection') },
    { id: 'show-launcher', label: '선택 범위 런처 표시', global: true, session: 'keep', checked: () => app.settings.launcher, run: () => app.toggleSetting('launcher') },
  ];
}
