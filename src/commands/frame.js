// 애니메이션 메뉴: 프레임과 셀, 재생

import { findLayer } from '../core/state.js';
import {
  addTag, clearCels, deleteFrames, duplicateFrames, insertFrame, linkCels, reverseFrames, setFps, setFrameDuration, unlinkCels,
} from '../core/ops.js';
import { h, numberInput } from '../ui/dom.js';
import { openDialog, row } from '../ui/dialog.js';
import { tagDialog } from '../ui/dialogs/tag.js';

export function frameCommands(app) {
  const many = () => app.doc.state.frames.length > 1;
  const range = () => app.doc.frameRange;
  const canEditCels = () => app.doc.layer?.type === 'raster' && !app.doc.layer.fixed;

  const insert = (mode, label) => {
    const { doc } = app;
    const at = doc.frame + 1;
    doc.range = null;
    doc.commit(label, insertFrame(doc.state, at, doc.frame, mode), { frame: at });
  };
  const go = (f) => {
    app.stop();
    app.doc.selectFrame(f);
  };
  const cels = (label, fn) => {
    const { doc } = app;
    const { from, to } = range();
    doc.commit(label, fn(doc.state, doc.layerId, from, to));
  };

  return [
    { id: 'frame-new', label: '새 프레임 (현재 그림 복사)', icon: 'frame-new', key: 'Alt+KeyN', repeat: true, run: () => insert('copy', '새 프레임') },
    { id: 'frame-empty', label: '빈 프레임', icon: 'frame-empty', key: 'Alt+KeyB', repeat: true, run: () => insert('empty', '빈 프레임') },
    { id: 'frame-link', label: '연결된 프레임 (같은 그림 유지)', icon: 'link', key: 'Alt+KeyM', repeat: true, run: () => insert('link', '연결된 프레임') },
    {
      id: 'frame-duplicate', label: '프레임 복제', icon: 'frame-dup', key: 'Alt+KeyD',
      run: () => {
        const { doc } = app;
        const { from, to } = range();
        doc.range = null;
        doc.commit('프레임 복제', duplicateFrames(doc.state, from, to), { frame: to + 1 });
      },
    },
    {
      id: 'frame-delete', label: '프레임 삭제', icon: 'trash', key: 'Alt+KeyC', enabled: many,
      run: () => {
        const { doc } = app;
        const { from, to } = range();
        const next = deleteFrames(doc.state, from, to);
        if (!next) {
          app.toast('프레임이 하나는 남아 있어야 합니다.');
          return;
        }
        doc.range = null;
        doc.commit('프레임 삭제', next, { frame: Math.min(from, next.frames.length - 1) });
      },
    },
    {
      id: 'frame-reverse', label: '프레임 순서 뒤집기', enabled: many,
      run: () => {
        const { doc } = app;
        const all = !doc.range;
        const { from, to } = all ? { from: 0, to: doc.state.frames.length - 1 } : range();
        doc.commit('프레임 순서 뒤집기', reverseFrames(doc.state, from, to));
      },
    },
    {
      id: 'frame-duration', label: '프레임 길이…', icon: 'clock',
      run: async () => {
        const { doc } = app;
        const { from, to } = range();
        const all = doc.state.frames.length - 1;
        const ms = numberInput({ value: doc.state.frames[from].ms, min: 10, max: 60000, step: 10, width: 64, label: '길이(ms)' });
        const which = from === to ? `${from + 1}번 프레임` : `${from + 1}–${to + 1}번 프레임`;
        const result = await openDialog({
          title: '프레임 길이',
          width: 320,
          body: [row('바꿀 대상', which), row('길이', ms.el, h('span', 'ms (1000 = 1초)'))],
          buttons: [
            { label: '확인', value: 'range', primary: true },
            { label: '모든 프레임에 적용', value: 'all' },
            { label: '취소', value: null },
          ],
        });
        if (result === 'range') doc.commit('프레임 길이 변경', setFrameDuration(doc.state, from, to, ms.value));
        if (result === 'all') doc.commit('프레임 길이 변경', setFrameDuration(doc.state, 0, all, ms.value));
      },
    },
    {
      id: 'frame-rate', label: '프레임 레이트 변경…', icon: 'clock',
      run: async () => {
        const { doc } = app;
        const fps = numberInput({ value: doc.state.fps, min: 1, max: 60, width: 52, label: '프레임 레이트' });
        const ok = await openDialog({
          title: '프레임 레이트 변경',
          width: 340,
          body: [row('1초에', fps.el, h('span', '장')), h('p.message.small', '모든 프레임의 길이가 이 속도에 맞춰 같아집니다.')],
        });
        if (ok) doc.commit('프레임 레이트 변경', setFps(doc.state, fps.value));
      },
    },
    { id: 'cel-link', label: '고른 프레임의 셀 연결', icon: 'link', enabled: () => canEditCels() && app.doc.range, run: () => cels('셀 연결', linkCels) },
    { id: 'cel-unlink', label: '셀 연결 해제', icon: 'unlink', enabled: canEditCels, run: () => cels('셀 연결 해제', unlinkCels) },
    { id: 'cel-clear', label: '셀 비우기', icon: 'clear', enabled: () => app.doc.layer?.type === 'raster', run: () => cels('셀 비우기', clearCels) },
    {
      id: 'tag-new', label: '태그 추가…', icon: 'tag',
      run: async () => {
        const { doc } = app;
        const { from, to } = range();
        const made = addTag(doc.state, from, to, `동작 ${doc.state.tags.length + 1}`);
        const tag = await tagDialog(doc, made.state.tags[made.state.tags.length - 1], true);
        if (tag) doc.commit('태그 추가', { ...doc.state, tags: [...doc.state.tags, tag] });
      },
    },
    { id: 'play', label: '재생 / 정지', icon: 'play', key: 'Enter', checked: () => Boolean(app.doc?.playing), run: () => app.togglePlay() },
    { id: 'frame-first', label: '처음 프레임으로', icon: 'first', key: 'Shift+Comma', run: () => go(0) },
    { id: 'frame-prev', label: '이전 프레임으로', icon: 'prev', key: 'Comma', repeat: true, run: () => { const { doc } = app; go(doc.frame === 0 ? doc.state.frames.length - 1 : doc.frame - 1); } },
    { id: 'frame-next', label: '다음 프레임으로', icon: 'next', key: 'Period', repeat: true, run: () => { const { doc } = app; go(doc.frame === doc.state.frames.length - 1 ? 0 : doc.frame + 1); } },
    { id: 'frame-last', label: '마지막 프레임으로', icon: 'last', key: 'Shift+Period', run: () => go(app.doc.state.frames.length - 1) },
    { id: 'loop', label: '반복 재생', icon: 'loop', global: true, checked: () => app.settings.loop, run: () => app.toggleSetting('loop') },
    { id: 'onion', label: '어니언 스킨 표시', icon: 'onion', key: 'KeyO', global: true, session: 'keep', checked: () => app.settings.onion, run: () => app.toggleSetting('onion') },
  ];
}

export const layerOf = (app, id) => findLayer(app.doc.state, id)?.layer ?? null;
