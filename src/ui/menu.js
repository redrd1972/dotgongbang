// 메뉴 막대, 펼침 메뉴, 오른쪽 클릭 메뉴

import { h } from './dom.js';
import { icon } from './icons.js';

let open = null;

/** 열려 있는 메뉴를 모두 닫는다. */
export function closeMenus() {
  open?.close();
}

/**
 * items: [{label, icon, shortcut, checked, disabled, run, items(하위 메뉴)} | null(구분선)]
 * at: {x, y} 또는 {rect}(그 아래에 붙인다)
 */
export function openMenu(items, at, { onClose, onSide } = {}) {
  closeMenus();
  const layers = [];
  const root = h('div.menu-layer');

  const place = (el, x, y, altX = null) => {
    root.append(el);
    const { offsetWidth: w, offsetHeight: ht } = el;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    el.style.left = `${Math.max(2, x + w > vw - 2 ? (altX ?? vw - 2) - w : x)}px`;
    el.style.top = `${Math.max(2, y + ht > vh - 2 ? vh - 2 - ht : y)}px`;
  };

  const drop = (depth) => {
    while (layers.length > depth) {
      const l = layers.pop();
      l.el.remove();
      l.from?.classList.remove('active');
    }
  };

  const build = (list, depth) => {
    const el = h('div.menu', { role: 'menu' });
    for (const item of list) {
      if (!item) {
        if (el.lastChild && !el.lastChild.classList.contains('sep')) el.append(h('div.sep'));
        continue;
      }
      const row = h(
        'div.item',
        { role: 'menuitem', 'aria-disabled': item.disabled ? 'true' : null },
        h('span.mark', item.checked ? icon('check') : item.icon ? icon(item.icon) : null),
        h('span.text', item.swatch !== undefined && h('span.dot', { style: { background: item.swatch ?? 'transparent' } }), item.label),
        h('span.key', item.items ? icon('right') : (item.shortcut ?? '')),
      );
      row.classList.toggle('disabled', Boolean(item.disabled));
      row.addEventListener('pointerenter', () => {
        drop(depth + 1);
        focus(depth, row);
        if (item.items && !item.disabled) {
          const r = row.getBoundingClientRect();
          const sub = build(item.items, depth + 1);
          place(sub, r.right - 3, r.top - 4, r.left + 3);
          layers.push({ el: sub, from: row, rows: rowsOf(sub), at: -1 });
        }
      });
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.disabled || item.items) return;
        close();
        item.run?.();
      });
      row.item = item;
      el.append(row);
    }
    if (el.lastChild?.classList.contains('sep')) el.lastChild.remove();
    return el;
  };

  const rowsOf = (el) => [...el.querySelectorAll(':scope > .item:not(.disabled)')];

  const focus = (depth, row) => {
    const layer = layers[depth];
    if (!layer) return;
    for (const r of layer.el.children) r.classList.toggle('active', r === row);
    layer.at = layer.rows.indexOf(row);
  };

  const onKey = (e) => {
    const depth = layers.length - 1;
    const layer = layers[depth];
    const go = (n) => {
      if (!layer.rows.length) return;
      layer.at = (layer.at + n + layer.rows.length) % layer.rows.length;
      focus(depth, layer.rows[layer.at]);
    };
    const row = layer.rows[layer.at];
    if (e.key === 'Escape') {
      if (depth > 0) drop(depth);
      else close();
    } else if (e.key === 'ArrowDown') go(1);
    else if (e.key === 'ArrowUp') go(-1);
    else if (e.key === 'ArrowRight') {
      if (row?.item.items) row.dispatchEvent(new PointerEvent('pointerenter'));
      else onSide?.(1);
    } else if (e.key === 'ArrowLeft') {
      if (depth > 0) drop(depth);
      else onSide?.(-1);
    } else if (e.key === 'Enter' || e.key === ' ') row?.click();
    else if (e.key !== 'Tab') {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const close = () => {
    if (open?.close !== close) return;
    open = null;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    onClose?.();
  };

  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) {
      e.preventDefault();
      close();
    }
  });
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (e.target === root) close();
  });

  document.body.append(root);
  const el = build(items, 0);
  layers.push({ el, rows: rowsOf(el), at: -1 });
  if (at.rect) place(el, at.rect.left, at.rect.bottom);
  else place(el, at.x, at.y);
  document.addEventListener('keydown', onKey, true);
  open = { close };
  return { close, el, root };
}

/** 화면 맨 위 메뉴 막대. menus: [{label, items: () => [...]}] */
export function menuBar(menus) {
  const bar = h('nav.menubar', { role: 'menubar', 'aria-label': '메뉴' });
  let current = -1;
  const buttons = menus.map((m, i) => {
    const b = h('button.menu-title', { type: 'button', role: 'menuitem', 'aria-haspopup': 'true' }, m.label);
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      if (current === i) closeMenus();
      else show(i);
    });
    bar.append(b);
    return b;
  });
  const show = (i) => {
    const n = (i + menus.length) % menus.length;
    const menu = openMenu(menus[n].items(), { rect: buttons[n].getBoundingClientRect() }, {
      onClose: () => {
        buttons[n].classList.remove('active');
        if (current === n) current = -1;
      },
      onSide: (d) => show(n + d),
    });
    current = n;
    buttons[n].classList.add('active');
    // 메뉴가 열린 채 다른 메뉴 이름으로 옮겨 가면 바로 그 메뉴를 연다.
    menu.root.addEventListener('pointermove', (e) => {
      const hit = buttons.findIndex((b) => {
        const r = b.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
      });
      if (hit >= 0 && hit !== n) show(hit);
    });
    menu.root.addEventListener('pointerdown', (e) => {
      const r = buttons[n].getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX < r.right && e.clientY < r.bottom) closeMenus();
    });
  };
  return bar;
}
