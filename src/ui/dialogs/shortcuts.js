// 단축키 설정. 칸을 누르고 원하는 키를 누르면 바로 바뀐다.

import { fill, h, iconButton } from '../dom.js';
import { confirmDialog, openDialog } from '../dialog.js';
import { canBind, eventKey, heldLabel, keyLabel, toolKeyId } from '../../commands/keymap.js';

export function shortcutSettingsDialog(app) {
  const { keymap } = app;
  const groups = [
    { name: '도구', list: app.groups.map((g) => ({ id: toolKeyId(g.id), name: g.name })) },
    ...app.commandGroups,
  ].map((g) => ({ name: g.name, list: g.list.map(({ id, name, note }) => ({ id, name, note, group: g.name })) }));
  const items = new Map(groups.flatMap((g) => g.list).map((item) => [item.id, item]));
  const fullName = (id) => `${items.get(id).group} › ${items.get(id).name}`;

  /** 지금 키를 기다리는 칸 { id, key: 바꿀 키(없으면 추가), el } */
  let waiting = null;
  const search = h('input.text', { type: 'text', placeholder: '이름이나 키로 찾기 (예: 반전, Ctrl+Z)', 'aria-label': '단축키 찾기', spellcheck: false });
  const list = h('div.shortcut-list.scroll');
  const status = h('p.message.small', { role: 'status' });
  const say = (text = '키가 적힌 칸을 누르고 새 키를 누르면 바뀝니다. +는 키를 하나 더 붙입니다.', bad = false) => {
    status.textContent = text;
    status.classList.toggle('bad', bad);
  };

  /** 다시 그린 뒤에도 자판으로 이어서 쓸 수 있게 하던 칸에 초점을 돌려놓는다. */
  const stop = () => {
    const { id } = waiting ?? {};
    waiting = null;
    render();
    if (id) list.querySelector(`[data-id="${id}"] button`)?.focus();
  };
  const wait = (id, key) => {
    waiting = { id, key };
    render();
    waiting.el?.focus();
    say(`‘${fullName(id)}’에 쓸 키를 누르세요. Esc를 누르면 그만둡니다.`);
  };
  const change = (id, keys, text) => {
    app.changeKeys((map) => map.set(id, keys));
    waiting = { id };
    stop();
    say(text);
  };

  async function assign(key) {
    const { id, key: old } = waiting;
    if (key === old) {
      stop();
      say();
      return;
    }
    const losers = keymap.conflicts(id, key);
    if (losers.length) {
      stop();
      const ok = await confirmDialog('단축키 옮기기', `${keyLabel(key)} 키는 ‘${losers.map(fullName).join('’, ‘')}’에서 쓰고 있습니다. ‘${fullName(id)}’에서 쓰도록 옮길까요?`, { ok: '옮기기' });
      if (!ok) {
        say();
        return;
      }
    }
    const now = keymap.keysOf(id);
    const next = old ? now.map((k) => (k === old ? key : k)) : [...now, key];
    const partners = keymap.ownersOf(key).filter((o) => o !== id && !losers.includes(o));
    change(id, next, partners.length ? `${keyLabel(key)} 키를 누를 때마다 ‘${[...partners, id].map((o) => items.get(o).name).join('’, ‘')}’ 도구가 번갈아 골라집니다.` : `이제 ${keyLabel(key)} 키로 ‘${fullName(id)}’을(를) 쓸 수 있습니다.`);
  }

  // 프로그램의 다른 단축키보다 먼저 받는다.
  const onKey = (e) => {
    if (!waiting) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') {
      stop();
      say();
      return;
    }
    const held = heldLabel(e);
    const key = eventKey(e);
    if (held !== null) waiting.el.textContent = `${held}…`;
    else if (canBind(key)) assign(key);
    else say(`${keyLabel(key)} 키는 단축키로 쓸 수 없습니다. 다른 키를 누르세요.`, true);
  };

  const onKeyUp = () => {
    if (waiting?.el) waiting.el.textContent = '키 입력…';
  };

  const chip = (id, key) => {
    const on = waiting?.id === id && waiting.key === key;
    const b = h('button.key-chip', { type: 'button', className: on ? 'key-chip on' : 'key-chip', title: '누르고 새 키를 누르면 바뀝니다', 'aria-label': `${items.get(id).name} ${key ? keyLabel(key) : '새 키'}` }, on ? '키 입력…' : keyLabel(key));
    b.addEventListener('click', () => (on ? (stop(), say()) : wait(id, key)));
    if (on) waiting.el = b;
    if (on || !key) return b;
    return h('span.key-set', b, iconButton('close', `${keyLabel(key)} 지우기`, () => change(id, keymap.keysOf(id).filter((k) => k !== key), `‘${fullName(id)}’에서 ${keyLabel(key)} 키를 뺐습니다.`)));
  };

  const line = ({ id, name, note }) => {
    const keys = keymap.keysOf(id);
    const adding = waiting?.id === id && !waiting.key;
    const custom = keymap.isCustom(id);
    return h(
      'div.shortcut',
      { dataset: { id }, className: custom ? 'shortcut custom' : 'shortcut' },
      h('span.name', name, note && h('span.dim', note)),
      h(
        'span.keys-of',
        keys.map((k) => chip(id, k)),
        adding ? chip(id, undefined) : iconButton('plus', '키 추가', () => wait(id, undefined)),
        custom && iconButton('reset', '처음 단축키로', () => {
          app.changeKeys((map) => map.reset(id));
          stop();
          const lost = keymap.entries.get(id).keys.filter((k) => !keymap.keysOf(id).includes(k));
          say(lost.length ? `${lost.map(keyLabel).join(', ')} 키는 ‘${fullName(keymap.ownersOf(lost[0])[0])}’에서 쓰고 있어 되돌리지 못했습니다.` : `‘${fullName(id)}’을(를) 처음 단축키로 되돌렸습니다.`, lost.length > 0);
        }),
      ),
    );
  };

  function render() {
    const q = search.value.trim().toLowerCase();
    const hit = ({ id, name, group }) => !q || `${group} ${name}`.toLowerCase().includes(q) || keymap.keysOf(id).some((k) => keyLabel(k).toLowerCase() === q);
    const top = list.scrollTop;
    const parts = groups.map((g) => [g.name, g.list.filter(hit)]).filter(([, found]) => found.length);
    fill(list, parts.length ? parts.map(([name, found]) => h('section', h('h3', name), found.map(line))) : h('p.dim', '찾는 단축키가 없습니다.'));
    list.scrollTop = top;
  }
  search.addEventListener('input', () => {
    waiting = null;
    list.scrollTop = 0;
    render();
    say();
  });
  search.addEventListener('focus', () => {
    if (!waiting) return;
    waiting = null;
    render();
    say();
  });

  say();
  render();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKeyUp, true);
  return openDialog({
    title: '단축키 설정',
    width: 560,
    buttons: [
      {
        label: '모두 처음으로',
        run: async () => {
          if (await confirmDialog('모두 처음으로', '바꾼 단축키를 모두 처음 상태로 되돌릴까요?', { ok: '되돌리기' })) {
            app.changeKeys((map) => map.resetAll());
            stop();
            say('모든 단축키를 처음 상태로 되돌렸습니다.');
          }
          return false;
        },
      },
      { label: '닫기', value: true, primary: true },
    ],
    body: [search, list, status],
  }).finally(() => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKeyUp, true);
  });
}
