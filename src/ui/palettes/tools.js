// 도구 팔레트

import { followKeys, h, iconButton, setOn } from '../dom.js';
import { openMenu } from '../menu.js';
import { colorSlots } from './color-slots.js';

export function toolsPalette(app) {
  const buttons = new Map();
  const list = h('div.tool-list', { role: 'toolbar', 'aria-label': '도구' });
  for (const g of app.groups) {
    const b = followKeys(app, iconButton(g.icon, '', () => app.selectTool(g.id)), () => app.toolTitle(g));
    b.classList.add('tool');
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const subs = app.groups.find((x) => x.id === g.id).subs;
      openMenu(
        subs.map((s) => ({ label: s.name, icon: s.icon, checked: app.groupId === g.id && app.sub === s, run: () => app.selectTool(g.id, s.id) })),
        { x: e.clientX, y: e.clientY },
      );
    });
    buttons.set(g.id, b);
    list.append(b);
  }
  const update = () => buttons.forEach((b, id) => setOn(b, id === app.groupId));
  app.on('tool', update);
  update();
  return { id: 'tools', title: '도구', icon: 'wrench', el: h('div.tools-palette', list, colorSlots(app)) };
}
