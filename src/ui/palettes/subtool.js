// 보조 도구 팔레트

import { fill, h, iconButton } from '../dom.js';
import { icon } from '../icons.js';
import { openMenu } from '../menu.js';
import { promptDialog } from '../dialog.js';
import { drawStrokePreview, hasStroke } from '../stroke-preview.js';

export const inkColor = () => getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#e4e4e4';

export function subtoolPalette(app) {
  const list = h('div.subtools.scroll', { role: 'listbox', 'aria-label': '보조 도구' });
  const previews = new Map();

  const rename = async (sub) => {
    const name = await promptDialog('보조 도구 이름', '이름', sub.name);
    if (name) app.renameSub(sub.id, name);
  };

  const menu = () => {
    const { sub } = app;
    return [
      { label: '보조 도구 복제', icon: 'duplicate', run: () => app.duplicateSub() },
      { label: '이름 바꾸기…', disabled: !sub.custom, run: () => rename(sub) },
      { label: '처음 설정으로 되돌리기', icon: 'reset', run: () => app.resetParams() },
      null,
      { label: '보조 도구 삭제', icon: 'trash', disabled: !sub.custom, run: () => app.deleteSub(sub.id) },
    ];
  };

  const paint = (sub) => {
    const canvas = previews.get(sub.id);
    if (canvas) drawStrokePreview(canvas, sub, sub.params, 46, 11, inkColor());
  };

  const build = () => {
    previews.clear();
    fill(
      list,
      app.group.subs.map((sub) => {
        const on = sub === app.sub;
        const canvas = hasStroke(sub) ? h('canvas.stroke') : null;
        if (canvas) previews.set(sub.id, canvas);
        const row = h(
          'div.subtool',
          { role: 'option', 'aria-selected': on ? 'true' : 'false', className: on ? 'subtool on' : 'subtool', title: sub.note ?? sub.name },
          icon(sub.icon),
          h('span.name', sub.name),
          canvas,
        );
        row.addEventListener('click', () => app.sub !== sub && app.selectTool(app.groupId, sub.id));
        row.addEventListener('dblclick', () => sub.custom && rename(sub));
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (app.sub !== sub) app.selectTool(app.groupId, sub.id);
          openMenu(menu(), { x: e.clientX, y: e.clientY });
        });
        return row;
      }),
    );
    app.group.subs.forEach(paint);
    app.layout?.setTitle('subtool', `보조 도구 [${app.group.name}]`);
  };

  app.on('tool', build);
  app.on('params', () => paint(app.sub));
  app.on('settings', (p) => p && 'theme' in p && app.group.subs.forEach(paint));
  build();

  const bar = h(
    'div.palette-bar',
    iconButton('duplicate', '보조 도구 복제', () => app.duplicateSub()),
    iconButton('reset', '처음 설정으로 되돌리기', () => app.resetParams()),
    h('span.space'),
    iconButton('trash', '보조 도구 삭제 (직접 만든 것만)', () => {
      if (app.sub.custom) app.deleteSub(app.sub.id);
      else app.toast('기본 보조 도구는 지울 수 없습니다. 복제해서 만든 것만 지울 수 있어요.');
    }),
  );
  return { id: 'subtool', title: '보조 도구', icon: 'pen', el: h('div.column-palette', list, bar), menu };
}
