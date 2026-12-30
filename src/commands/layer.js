// 레이어 메뉴

import { createPaper, flattenLayers, mapLayers } from '../core/state.js';
import {
  addFolder, addRasterLayer, deleteLayers, duplicateLayers, flattenImage, groupLayers, mergeDown, mergeVisible, nudgeLayer,
  rasterizeLayer, setLayerFixed, ungroupFolder,
} from '../core/ops.js';
import { findLayer, insertLayers } from '../core/state.js';

export function layerCommands(app) {
  const layer = () => app.doc.layer;
  const isPaper = () => layer()?.type === 'paper';
  const isRaster = () => layer()?.type === 'raster';

  const apply = (label, result, opts = {}) => {
    if (!result) return false;
    app.doc.commit(label, result.state, { layerId: result.id ?? app.doc.layerId, ...opts });
    return true;
  };

  /** 고른 레이어의 켜고 끄는 속성 */
  const toggle = (id, label, icon, prop, extra = {}) => ({
    id,
    label,
    icon,
    ...extra,
    enabled: () => !isPaper() || prop === 'locked',
    checked: () => Boolean(app.doc?.layer?.[prop]),
    run: () => {
      const { doc } = app;
      const on = !layer()[prop];
      const next = mapLayers(doc.state, (l) => (doc.picked.has(l.id) && (l.type !== 'paper' || prop === 'locked') ? { ...l, [prop]: on } : l));
      doc.commit(on ? label : `${label} 해제`, next, { picked: doc.picked });
    },
  });

  /** 화면 순서에서 dir만큼 떨어진 레이어를 고른다(-1 위, +1 아래). */
  const go = (dir) => {
    const { doc } = app;
    const flat = flattenLayers(doc.state.layers, true);
    const i = flat.findIndex((e) => e.layer.id === doc.layerId);
    const next = flat[i + dir];
    if (next) doc.selectLayer(next.layer.id);
  };

  const merge = () => {
    const { doc } = app;
    // 여러 장을 골랐으면 위에서부터 차례로 합쳐 한 장으로 만든다.
    if (doc.picked.size > 1) {
      app.run('layer-merge-selected');
      return;
    }
    if (!apply('아래 레이어와 결합', mergeDown(doc.state, doc.layerId))) app.toast('아래에 합칠 레이어가 없습니다.');
  };

  return [
    { id: 'layer-new', label: '신규 래스터 레이어', icon: 'layer-new', key: 'Ctrl+Shift+KeyN', run: () => apply('신규 레이어', addRasterLayer(app.doc.state, app.doc.layerId)) },
    { id: 'layer-folder', label: '신규 레이어 폴더', icon: 'folder-new', run: () => apply('신규 레이어 폴더', addFolder(app.doc.state, app.doc.layerId)) },
    {
      id: 'layer-paper', label: '용지 추가', icon: 'paper', enabled: () => !app.doc.state.layers.some((l) => l.type === 'paper'),
      run: () => app.doc.commit('용지 추가', insertLayers(app.doc.state, null, 0, [createPaper()])),
    },
    { id: 'layer-duplicate', label: '레이어 복제', icon: 'duplicate', key: 'Ctrl+KeyJ', enabled: () => !isPaper(), run: () => apply('레이어 복제', duplicateLayers(app.doc.state, app.doc.picked)) },
    {
      id: 'layer-delete', label: '레이어 삭제', icon: 'trash',
      run: () => {
        if (!apply('레이어 삭제', deleteLayers(app.doc.state, app.doc.picked))) app.toast('그릴 수 있는 레이어가 한 장은 있어야 합니다.');
      },
    },
    { id: 'layer-rename', label: '레이어 이름 변경', key: 'F2', run: () => app.renameLayer() },
    { id: 'layer-group', label: '폴더를 작성하고 레이어 삽입', icon: 'folder', key: 'Ctrl+KeyG', enabled: () => !isPaper(), run: () => apply('폴더에 레이어 삽입', groupLayers(app.doc.state, app.doc.picked)) },
    { id: 'layer-ungroup', label: '레이어 폴더 해제', key: 'Ctrl+Shift+KeyG', enabled: () => layer()?.type === 'folder', run: () => apply('레이어 폴더 해제', ungroupFolder(app.doc.state, app.doc.layerId)) },
    toggle('layer-clip', '아래 레이어에서 클리핑', 'clip', 'clip', { key: 'Ctrl+Alt+KeyG' }),
    toggle('layer-reference', '참조 레이어로 설정', 'reference', 'reference'),
    toggle('layer-draft', '밑그림 레이어로 설정', 'draft', 'draft'),
    toggle('layer-lock', '레이어 잠금', 'lock', 'locked'),
    { ...toggle('layer-lock-alpha', '투명 픽셀 잠금', 'lock-alpha', 'lockAlpha', { key: 'Shift+Slash' }), enabled: isRaster },
    {
      id: 'layer-fixed', label: '모든 프레임에 고정', icon: 'pin', enabled: isRaster, checked: () => Boolean(app.doc?.layer?.fixed),
      run: () => {
        const { doc } = app;
        const on = !layer().fixed;
        doc.commit(on ? '모든 프레임에 고정' : '프레임별로 그리기', setLayerFixed(doc.state, doc.layerId, on, doc.frame));
      },
    },
    {
      id: 'layer-transfer', label: '아래 레이어에 전사', icon: 'transfer', enabled: isRaster,
      run: () => {
        const { doc } = app;
        const upper = layer();
        const merged = mergeDown(doc.state, upper.id);
        if (!merged) {
          app.toast('아래에 옮겨 그릴 레이어가 없습니다.');
          return;
        }
        // 그림은 아래로 내려보내고, 빈 레이어는 그대로 남긴다.
        const at = findLayer(merged.state, merged.id);
        const empty = { ...upper, cels: upper.cels.map(() => null) };
        doc.commit('아래 레이어에 전사', insertLayers(merged.state, at.parent?.id ?? null, at.index + 1, [empty]));
      },
    },
    { id: 'layer-merge-down', label: '아래 레이어와 결합', icon: 'merge-down', key: 'Ctrl+KeyE', enabled: () => !isPaper(), run: merge },
    {
      id: 'layer-merge-selected', label: '선택 중인 레이어 결합', key: 'Shift+Alt+KeyE', enabled: () => app.doc.picked.size > 1,
      run: () => {
        const { doc } = app;
        const grouped = groupLayers(doc.state, doc.picked);
        if (!grouped) return;
        const done = rasterizeLayer(grouped.state, grouped.id);
        const name = flattenLayers(doc.state.layers).filter((e) => doc.picked.has(e.layer.id) && e.layer.type !== 'paper').pop()?.layer.name;
        const state = mapLayers(done.state, (l) => (l.id === done.id ? { ...l, name: name ?? l.name } : l));
        doc.commit('레이어 결합', state, { layerId: done.id });
      },
    },
    { id: 'layer-merge-visible', label: '표시 레이어 결합', key: 'Ctrl+Shift+KeyE', run: () => apply('표시 레이어 결합', mergeVisible(app.doc.state)) },
    {
      id: 'layer-stamp', label: '표시 레이어 복사본 결합',
      run: () => {
        const { doc } = app;
        const merged = mergeVisible(doc.state);
        if (!merged) return;
        const copy = findLayer(merged.state, merged.id).layer;
        const state = insertLayers(doc.state, null, doc.state.layers.length, [{ ...copy, name: '결합한 그림' }]);
        doc.commit('표시 레이어 복사본 결합', state, { layerId: copy.id });
      },
    },
    { id: 'layer-flatten', label: '화상 통합', run: () => apply('화상 통합', flattenImage(app.doc.state)) },
    { id: 'layer-rasterize', label: '래스터화 (효과와 폴더 굽기)', enabled: () => !isPaper(), run: () => apply('래스터화', rasterizeLayer(app.doc.state, app.doc.layerId)) },
    { id: 'layer-above', label: '위 레이어 고르기', key: 'Alt+BracketRight', repeat: true, run: () => go(-1) },
    { id: 'layer-below', label: '아래 레이어 고르기', key: 'Alt+BracketLeft', repeat: true, run: () => go(1) },
    { id: 'layer-up', label: '레이어를 위로', icon: 'up', key: 'Ctrl+Alt+BracketRight', enabled: () => !isPaper(), run: () => app.doc.commit('레이어 순서 변경', nudgeLayer(app.doc.state, app.doc.layerId, 1)) },
    { id: 'layer-down', label: '레이어를 아래로', icon: 'down', key: 'Ctrl+Alt+BracketLeft', enabled: () => !isPaper(), run: () => app.doc.commit('레이어 순서 변경', nudgeLayer(app.doc.state, app.doc.layerId, -1)) },
  ];
}
