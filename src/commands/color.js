// 색과 필터: 색조 보정, 컬러 세트와 그림 사이의 작업

import {
  adjustBrightness, adjustHsl, drawOutline, filterCels, gradientMap, hardenAlpha, mapToPalette, posterize, removeNoise, replaceColor,
} from '../core/filters.js';
import { DITHERS } from '../core/pattern.js';
import { luminance } from '../core/color.js';
import { collectColors } from '../core/palette.js';
import { collectCels, mapCels, trimCel } from '../core/state.js';
import { editableTargets } from '../tools/move.js';
import { filterDialog } from '../ui/dialogs/filter.js';

export function colorCommands(app) {
  const filter = (id, label, opts) => ({
    id,
    label: `${label}…`,
    ...opts.command,
    run: () => {
      if (opts.check?.() === false) return;
      filterDialog(app, { title: label, fields: opts.fields(), apply: opts.apply, note: opts.note });
    },
  });
  const slider = (key, label, min, max, value) => ({ key, type: 'slider', label, min, max, value });
  const setNote = () => `현재 컬러 세트 ‘${app.set.name}’의 ${app.setColors.length}색을 사용합니다.`;
  const needSet = () => {
    if (app.setColors.length) return true;
    app.toast('현재 컬러 세트가 비어 있습니다. 색을 먼저 추가해 주세요.');
    return false;
  };

  return [
    filter('adjust-hsl', '색조/채도/명도', {
      command: { key: 'Ctrl+KeyU' },
      fields: () => [slider('hue', '색조', -180, 180, 0), slider('sat', '채도', -100, 100, 0), slider('lum', '명도', -100, 100, 0)],
      apply: (px, w, h, v) => adjustHsl(px, v),
    }),
    filter('adjust-brightness', '밝기/대비', {
      fields: () => [slider('brightness', '밝기', -100, 100, 0), slider('contrast', '대비', -100, 100, 0)],
      apply: (px, w, h, v) => adjustBrightness(px, v),
    }),
    filter('adjust-posterize', '계조화', {
      fields: () => [slider('levels', '단계', 2, 16, 4)],
      apply: (px, w, h, v) => posterize(px, v),
    }),
    filter('adjust-gradient', '그라데이션 맵', {
      check: needSet,
      note: () => `${setNote()} 어두운 색부터 밝은 색 순서로 명암에 입힙니다.`,
      fields: () => [{ key: 'flip', type: 'check', label: '순서 뒤집기', value: false }],
      apply: (px, w, h, v) => {
        const colors = [...app.setColors].sort((a, b) => luminance(a) - luminance(b));
        return gradientMap(px, { colors: v.flip ? colors.reverse() : colors });
      },
    }),
    filter('map-palette', '컬러 세트의 색으로 바꾸기', {
      check: needSet,
      note: setNote,
      fields: () => [
        { key: 'dither', type: 'select', label: '디더링', options: DITHERS, value: 'none' },
        slider('strength', '디더링 세기', 0, 100, 50),
      ],
      apply: (px, w, h, v) => mapToPalette(px, w, { palette: app.setColors, ...v }),
    }),
    filter('filter-outline', '외곽선 그리기', {
      command: { icon: 'outline' },
      note: () => '그리기 색으로 그림의 테두리를 그립니다.',
      fields: () => [
        slider('size', '두께', 1, 8, 1),
        { key: 'round', type: 'check', label: '모서리를 둥글게', value: true },
        { key: 'inside', type: 'check', label: '그림 안쪽에 그리기', value: false },
      ],
      apply: (px, w, h, v) => drawOutline(px, w, h, { color: app.paintColor || app.subColor, ...v }),
    }),
    filter('filter-replace', '색 바꾸기', {
      command: { icon: 'replace' },
      note: () => '서브 컬러로 칠해진 곳을 메인 컬러로 바꿉니다.',
      fields: () => [slider('tolerance', '색 허용 오차', 0, 128, 0)],
      apply: (px, w, h, v) => replaceColor(px, { from: app.colors.sub.c, to: app.colors.main.c, ...v }),
    }),
    filter('filter-harden', '반투명 픽셀 정리', {
      note: () => '붙여 넣은 그림의 번진 가장자리를 또렷한 도트로 만듭니다.',
      fields: () => [slider('threshold', '기준', 1, 255, 128)],
      apply: (px, w, h, v) => hardenAlpha(px, v),
    }),
    {
      id: 'filter-noise', label: '외톨이 픽셀 정리',
      run: () => {
        const { doc } = app;
        const targets = editableTargets(app);
        if (targets) doc.commit('외톨이 픽셀 정리', filterCels(doc.state, new Set(targets.map((l) => l.id)), doc.frame, removeNoise), { picked: doc.picked });
      },
    },
    {
      id: 'recolor', label: '그림 전체에서 서브 컬러를 메인 컬러로',
      run: (from = app.colors.sub.c, index = null) => {
        const { doc } = app;
        const to = app.paintColor;
        if (!to || from === to) return;
        // 이 색이 든 셀만 새로 만든다.
        const next = mapCels(doc.state, (c) => (c.px.includes(from) ? trimCel({ ...c, px: replaceColor(c.px, { from, to }) }) : c), (l) => !l.locked);
        doc.commit('그림 전체 색 바꾸기', next, { picked: doc.picked });
        if (index !== null) app.updateSet(app.setColors.map((c, i) => (i === index ? to : c)));
      },
    },
    {
      id: 'palette-from-image', label: '그림에서 색 가져오기', icon: 'picker',
      run: () => {
        const colors = collectColors([...collectCels(app.doc.state)].map((c) => c.px));
        if (!colors.length) {
          app.toast('그림에 칠해진 색이 없습니다.');
          return;
        }
        app.addSet({ name: `${app.doc.name}의 색`, colors });
        app.layout.show('colorset');
        app.toast(`그림에 쓰인 ${colors.length}색으로 새 컬러 세트를 만들었습니다.`);
      },
    },
  ];
}
