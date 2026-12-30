// 컬러 세트와 컬러 히스토리 팔레트

import { h, iconButton, select } from '../dom.js';
import { openMenu } from '../menu.js';
import { confirmDialog, promptDialog } from '../dialog.js';
import { swatchGrid } from '../swatches.js';
import { DEFAULT_SETS, sortColors } from '../../core/palette.js';
import { toHex } from '../../core/color.js';

export function colorsetPalette(app) {
  const picker = select({
    label: '컬러 세트',
    options: [],
    onChange: (v) => {
      app.setIndex = Number(v);
      app.saveSets();
    },
  });

  const remove = (i) => app.updateSet(app.setColors.filter((_, j) => j !== i));
  const replace = (i) => {
    if (app.paintColor) app.updateSet(app.setColors.map((c, j) => (j === i ? app.paintColor : c)));
  };
  const add = () => {
    const c = app.paintColor;
    if (!c) return;
    if (app.setColors.includes(c)) app.toast('이 색은 이미 컬러 세트에 있습니다.');
    else app.updateSet([...app.setColors, c]);
  };

  const grid = swatchGrid(app, {
    label: '컬러 세트',
    onReplace: replace,
    onMove: (from, to) => {
      const list = app.setColors.slice();
      const [c] = list.splice(from, 1);
      list.splice(to > from ? to - 1 : to, 0, c);
      app.updateSet(list);
    },
    onMenu: (i, e) => {
      const c = app.setColors[i];
      const own = i < 0
        ? []
        : [
            { label: `${toHex(c)} 고르기`, run: () => app.setColor(c) },
            { label: '지금 색으로 이 칸 바꾸기 (Alt+클릭)', icon: 'replace', disabled: !app.paintColor, run: () => replace(i) },
            { label: '그림 속 이 색을 지금 색으로 바꾸기', disabled: !app.doc || !app.paintColor, run: () => app.run('recolor', c, i) },
            { label: '이 색으로 칠해진 곳 선택', disabled: !app.doc, run: () => app.run('select-color', c) },
            { label: '색 삭제', icon: 'trash', run: () => remove(i) },
            null,
          ];
      openMenu([...own, ...menu()], { x: e.clientX, y: e.clientY });
    },
  });

  const menu = () => [
    { label: '지금 색 추가', icon: 'plus', run: add },
    { label: '그림에서 색 가져오기', icon: 'picker', disabled: !app.doc, run: () => app.run('palette-from-image') },
    { label: '색상 순으로 정렬', icon: 'sort', run: () => app.updateSet(sortColors(app.setColors)) },
    { label: '같은 색 합치기', run: () => app.updateSet([...new Set(app.setColors)]) },
    null,
    { label: '새 컬러 세트…', run: async () => {
      const name = await promptDialog('새 컬러 세트', '이름', `컬러 세트 ${app.sets.length + 1}`);
      if (name?.trim()) app.addSet({ name: name.trim(), colors: [] });
    } },
    { label: '컬러 세트 복제', icon: 'duplicate', run: () => app.addSet({ name: `${app.set.name} 복사`, colors: app.setColors.slice() }) },
    { label: '이름 바꾸기…', run: async () => {
      const name = await promptDialog('컬러 세트 이름', '이름', app.set.name);
      if (name?.trim()) app.updateSet(app.setColors, name.trim());
    } },
    { label: '컬러 세트 삭제', icon: 'trash', disabled: app.sets.length < 2, run: async () => {
      if (await confirmDialog('컬러 세트 삭제', `‘${app.set.name}’ 컬러 세트를 지울까요? 이 작업은 되돌릴 수 없습니다.`, { ok: '삭제' })) app.removeSet();
    } },
    null,
    { label: '컬러 세트 가져오기…', icon: 'import', run: () => app.run('palette-import') },
    { label: '컬러 세트 내보내기 (.gpl)…', icon: 'export', run: () => app.run('palette-export') },
    { label: '기본 컬러 세트 다시 넣기', icon: 'reset', run: () => {
      const names = new Set(app.sets.map((s) => s.name));
      for (const s of DEFAULT_SETS) if (!names.has(s.name)) app.sets.push({ name: s.name, colors: s.colors.slice() });
      app.saveSets();
    } },
  ];

  const update = () => {
    picker.build(app.sets.map((s, i) => ({ id: String(i), name: `${s.name} (${s.colors.length})` })));
    picker.set(String(app.setIndex));
    grid.set(app.setColors);
  };
  app.on('sets', update);
  update();

  const bar = h(
    'div.palette-bar',
    iconButton('plus', '지금 색 추가', add),
    iconButton('picker', '그림에서 색 가져오기', () => app.run('palette-from-image')),
    iconButton('sort', '색상 순으로 정렬', () => app.updateSet(sortColors(app.setColors))),
    h('span.space'),
    iconButton('trash', '지금 색을 컬러 세트에서 삭제', () => {
      const i = app.setColors.indexOf(app.paintColor);
      if (i < 0) app.toast('지금 색이 이 컬러 세트에 없습니다.');
      else remove(i);
    }),
  );
  return { id: 'colorset', title: '컬러 세트', icon: 'palette', el: h('div.column-palette', h('div.palette-top', picker.el), grid.el, bar), menu };
}

export function recentPalette(app) {
  const grid = swatchGrid(app, { label: '컬러 히스토리' });
  const empty = h('div.empty', '그림을 그리면 쓴 색이 여기에 차례로 쌓입니다.');
  const update = () => {
    grid.set(app.recent);
    empty.style.display = app.recent.length ? 'none' : '';
  };
  app.on('recent', update);
  update();
  return { id: 'recent', title: '컬러 히스토리', icon: 'clock', el: h('div.column-palette.hosts-empty', grid.el, empty) };
}
