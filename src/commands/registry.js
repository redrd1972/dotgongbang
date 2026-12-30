// 명령 목록. 메뉴·단추·단축키가 모두 같은 명령을 부른다.
//
// 명령 = { id, label, icon, key, run, enabled?, checked?, session? }
// key는 처음 단축키이고(적는 법은 keymap.js), 사용자가 바꾸면 keys·shortcut·title이 따라 바뀐다.
// native는 브라우저가 직접 처리해야 하는 키, note는 단축키 설정에 보이는 설명이다.
// session: 'keep'이면 변형·텍스트 같은 진행 중인 작업을 끝내지 않고 실행한다.

import { loadSetting, saveSetting } from '../core/store.js';
import { Keymap, eventKey, keyLabel, toolKeyId } from './keymap.js';
import { dialogOpen } from '../ui/dialog.js';

export function installCommands(app, groups) {
  const map = new Map();
  const entries = app.groups.map((g) => ({ id: toolKeyId(g.id), keys: [g.key], shared: true }));
  for (const cmd of groups.flatMap((g) => g.list)) {
    if (map.has(cmd.id)) throw new Error(`명령 이름이 겹칩니다: ${cmd.id}`);
    const own = cmd.enabled;
    const name = cmd.label.replace(/…$/, '');
    entries.push({ id: cmd.id, keys: cmd.key ? [cmd.key].flat() : [] });
    map.set(cmd.id, {
      ...cmd,
      name,
      enabled: () => (cmd.global || app.doc ? (own ? Boolean(own()) : true) : false),
      get keys() {
        return app.keymap.keysOf(cmd.id);
      },
      get shortcut() {
        return this.keys.length ? keyLabel(this.keys[0]) : '';
      },
      get title() {
        return name + (this.shortcut && ` (${this.shortcut})`);
      },
    });
  }
  const plain = new Keymap(entries);
  for (const { id, keys } of entries) if (plain.keysOf(id).length !== keys.length) throw new Error(`처음 단축키가 겹칩니다: ${id}`);
  app.keymap = new Keymap(entries, loadSetting('keys', {}));
  app.changeKeys = (change) => {
    change(app.keymap);
    saveSetting('keys', app.keymap.custom);
    app.emit('keys');
  };
  app.toolTitle = (g) => {
    const [key] = app.keymap.keysOf(toolKeyId(g.id));
    return key ? `${g.name} (${keyLabel(key)})` : g.name;
  };

  const command = (id) => {
    const cmd = map.get(id);
    if (!cmd) throw new Error(`없는 명령입니다: ${id}`);
    return cmd;
  };

  app.commandGroups = groups.map((g) => ({ name: g.name, list: g.list.map((c) => map.get(c.id)) }));
  app.command = command;
  app.run = (id, ...args) => {
    const cmd = command(id);
    if (!cmd.enabled()) return undefined;
    if (cmd.session !== 'keep') {
      app.finishSession();
      const tool = app.doc && app.tools[app.sub.kind];
      if (tool?.busy) tool.cancel?.();
    }
    return cmd.run(...args);
  };
  app.menuItem = (id, label) => {
    const cmd = command(id);
    return {
      label: label ?? cmd.label,
      icon: cmd.icon,
      shortcut: cmd.shortcut,
      checked: cmd.checked?.() ?? false,
      disabled: !cmd.enabled(),
      run: () => app.run(id),
    };
  };
  app.commandForKey = (e) => app.keymap.ownersOf(eventKey(e)).find((id) => map.has(id)) ?? null;
}

const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select, [contenteditable=true]';

/** 자판 입력을 명령과 도구에 나눠 준다. */
export function bindKeys(app) {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || dialogOpen()) return;
    const target = e.target instanceof Element ? e.target : document.body;
    const typing = target.matches(TYPING);
    const id = app.commandForKey(e);
    if (typing) {
      // 글자를 치는 중에는 저장처럼 브라우저 기본 동작이 끼어드는 것만 가로챈다.
      if (id && (e.ctrlKey || e.metaKey) && app.command(id).whileTyping) {
        e.preventDefault();
        app.run(id);
      }
      return;
    }
    // Alt만 누르면 브라우저 메뉴로 초점이 넘어가므로 막는다.
    if (e.key === 'Alt') e.preventDefault();

    // 키보드로 옮겨 온 단추에서는 Space·Enter가 그 단추를 누르게 둔다.
    const onControl = target !== document.body && target.matches('button, input, [role=slider]') && target.matches(':focus-visible');
    if (onControl && ['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && app.doc) app.view.holdSpace(true);
      return;
    }
    if (app.doc) {
      const { tool } = app;
      if (e.code === 'Escape') {
        if (app.session) app.session.cancel();
        else if (tool.busy) tool.cancel();
        else if (app.doc.playing) app.stop();
        else return;
        e.preventDefault();
        app.view.redrawOverlay();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && tool.key?.(e)) {
        e.preventDefault();
        app.view.redrawOverlay();
        return;
      }
      if (app.session && (e.code === 'Enter' || e.code === 'NumpadEnter')) {
        e.preventDefault();
        app.session.commit();
        return;
      }
    }
    if (id) {
      // 붙여넣기는 브라우저의 paste 이벤트로 처리해야 다른 프로그램의 그림도 받을 수 있다.
      if (app.command(id).native === eventKey(e)) return;
      e.preventDefault();
      if (!e.repeat || app.command(id).repeat) app.run(id);
      return;
    }
    const owners = app.keymap.ownersOf(eventKey(e));
    const tools = app.groups.filter((g) => owners.includes(toolKeyId(g.id)));
    if (tools.length) {
      e.preventDefault();
      if (!e.repeat) app.nextTool(tools);
    } else if (eventKey(e) === 'Ctrl+KeyV') {
      // 붙여넣기를 다른 키로 옮겼으면 브라우저도 붙여 넣지 않게 한다.
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') app.view.holdSpace(false);
    if (e.key === 'Alt' && !(e.target instanceof Element && e.target.matches(TYPING))) e.preventDefault();
  });
}
