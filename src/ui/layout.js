// 팔레트 도킹. 왼쪽·오른쪽 기둥과 캔버스 아래에 칸(slot)이 있고,
// 칸마다 팔레트가 탭으로 쌓인다. 탭을 끌어 다른 칸으로 옮길 수 있다.
//
// layout = { left:[기둥], right:[기둥], bottom:[칸], bottomH, hidden:[id] }
// 기둥 = { w, slots:[칸], shut }   칸 = { tabs:[id], active, flex }

import { h, iconButton, dragHandle } from './dom.js';
import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { clamp } from '../core/util.js';
import { loadSetting, saveSetting } from '../core/store.js';

const slot = (tabs, flex = 1) => ({ tabs, active: tabs[0], flex });

export const defaultLayout = () => ({
  version: 4,
  left: [
    { w: 40, slots: [slot(['tools'])] },
    {
      w: 212,
      slots: [
        slot(['subtool'], 1.4),
        slot(['toolprop'], 1.8),
        slot(['brushsize'], 0.7),
        slot(['wheel', 'sliders', 'mix'], 1.95),
        slot(['colorset', 'recent'], 1.65),
      ],
    },
  ],
  right: [
    {
      w: 236,
      slots: [slot(['navigator', 'subview', 'preview'], 1.55), slot(['layerprop'], 1.05), slot(['layers', 'history'], 3)],
    },
  ],
  bottom: [slot(['timeline'])],
  bottomH: 210,
  hidden: [],
});

/** 탭이 다 들어가지 않으면 고르지 않은 탭은 아이콘만 남긴다. */
function fitTabs(tabs) {
  tabs.classList.remove('tight');
  tabs.classList.toggle('tight', tabs.scrollWidth > tabs.clientWidth);
}

const isTools = (col) => col.slots.length === 1 && col.slots[0].tabs.length === 1 && col.slots[0].tabs[0] === 'tools';

/** 접은 기둥의 폭과, 캔버스에 남겨 둘 최소한의 폭 */
const SHUT_WIDTH = 30;
const MIN_MIDDLE = 280;

export class Layout {
  /** palettes: { id: {title, icon, el, menu?} } */
  constructor(palettes, center) {
    this.palettes = palettes;
    this.center = center;
    this.state = this.restore();
    this.left = h('div.dock.left');
    this.right = h('div.dock.right');
    this.bottom = h('div.dock.bottom');
    this.middle = h('div.middle', center, this.bottom);
    this.el = h('div.workspace', this.left, this.middle, this.right);
    this.marker = h('div.drop-marker');
    this.listeners = new Set();
    this.tabWatch = new ResizeObserver((entries) => entries.forEach((e) => fitTabs(e.target)));
    /** 창이 좁아서 저절로 접힌 기둥. 배치로 저장하지 않는다. */
    this.squeezed = new Set();
    this.width = 0;
    new ResizeObserver(() => this.measure()).observe(this.el);
    this.render();
  }

  /** 창의 폭이 바뀌었으면 기둥을 접거나 편다. */
  measure() {
    if (this.el.clientWidth === this.width) return;
    this.width = this.el.clientWidth;
    if (this.squeeze()) this.render();
  }

  isShut(col) {
    return Boolean(col.shut) || this.squeezed.has(col);
  }

  /** 캔버스 자리가 남도록 기둥을 접는다. keep은 마지막까지 펴 둔다. 달라진 것이 있으면 true */
  squeeze(keep = null) {
    const { left, right } = this.state;
    const before = this.squeezed;
    this.squeezed = new Set();
    if (!this.width) return false;
    let free = this.width - [...left, ...right].reduce((sum, c) => sum + (c.shut ? SHUT_WIDTH : c.w) + 3, 0);
    const order = [...right, ...left.filter((c) => !isTools(c)).reverse()].filter((c) => !c.shut).sort((a, b) => (a === keep) - (b === keep));
    for (const col of order) {
      if (free >= MIN_MIDDLE) break;
      this.squeezed.add(col);
      free += col.w - SHUT_WIDTH;
    }
    return before.size !== this.squeezed.size || [...before].some((c) => !this.squeezed.has(c));
  }

  open(col) {
    col.shut = false;
    this.squeeze(col);
  }

  restore() {
    const saved = loadSetting('layout', null);
    const base = defaultLayout();
    if (saved?.version !== base.version) return base;
    const seen = new Set(saved.hidden);
    const clean = (slots) =>
      slots
        .map((s) => ({ ...s, tabs: s.tabs.filter((id) => this.palettes[id] && !seen.has(id) && seen.add(id)) }))
        .filter((s) => s.tabs.length)
        .map((s) => ({ ...s, active: s.tabs.includes(s.active) ? s.active : s.tabs[0] }));
    const cols = (list) => list.map((c) => ({ ...c, slots: clean(c.slots) })).filter((c) => c.slots.length);
    const out = { ...saved, left: cols(saved.left), right: cols(saved.right), bottom: clean(saved.bottom) };
    out.hidden = Object.keys(this.palettes).filter((id) => saved.hidden.includes(id) || !seen.has(id));
    return out;
  }

  save() {
    saveSetting('layout', this.state);
    for (const fn of this.listeners) fn();
  }

  reset() {
    this.state = defaultLayout();
    this.squeeze();
    this.render();
    this.save();
  }

  // ── 찾기·켜기·끄기 ──────────────────────────────────────────

  *slots() {
    for (const side of ['left', 'right']) {
      for (const col of this.state[side]) for (const s of col.slots) yield { slot: s, list: col.slots, col, side };
    }
    for (const s of this.state.bottom) yield { slot: s, list: this.state.bottom, side: 'bottom' };
  }

  find(id) {
    for (const at of this.slots()) if (at.slot.tabs.includes(id)) return at;
    return null;
  }

  isVisible(id) {
    const at = this.find(id);
    return Boolean(at && at.slot.active === id && !(at.col && this.isShut(at.col)));
  }

  isOpen(id) {
    return Boolean(this.find(id));
  }

  show(id) {
    const at = this.find(id);
    if (at) {
      at.slot.active = id;
      if (at.col) this.open(at.col);
    } else {
      this.state.hidden = this.state.hidden.filter((x) => x !== id);
      // 기본 배치에서 같은 칸을 쓰던 이웃 옆으로 돌아간다.
      const home = defaultLayout();
      const homeSlots = [...home.left, ...home.right].flatMap((c) => c.slots).concat(home.bottom);
      const mates = homeSlots.find((s) => s.tabs.includes(id))?.tabs ?? [];
      const host = mates.map((m) => this.find(m)).find(Boolean);
      if (host) {
        host.slot.tabs.push(id);
        host.slot.active = id;
      } else if (id === 'timeline') this.state.bottom.push(slot([id]));
      else if (id === 'tools') this.state.left.unshift({ w: 40, slots: [slot([id])] });
      else {
        const side = home.left.some((c) => c.slots.some((s) => s.tabs.includes(id))) ? 'left' : 'right';
        const cols = this.state[side].filter((c) => !c.slots.some((s) => s.tabs.includes('tools')));
        const col = cols[0] ?? { w: 220, slots: [] };
        if (!cols.length) this.state[side].push(col);
        col.slots.push(slot([id]));
      }
    }
    this.render();
    this.save();
  }

  hide(id) {
    if (!this.take(id)) return;
    this.state.hidden.push(id);
    this.render();
    this.save();
  }

  toggle(id) {
    if (this.isVisible(id)) this.hide(id);
    else this.show(id);
  }

  /** 팔레트를 지금 칸에서 뺀다. 빈 칸과 빈 기둥은 사라진다. */
  take(id) {
    const at = this.find(id);
    if (!at) return false;
    at.slot.tabs = at.slot.tabs.filter((t) => t !== id);
    if (at.slot.active === id) at.slot.active = at.slot.tabs[0];
    if (!at.slot.tabs.length) {
      const i = at.list.indexOf(at.slot);
      at.list.splice(i, 1);
      // 비운 자리는 이웃 칸이 차지한다.
      const mate = at.list[i - 1] ?? at.list[i];
      if (mate) mate.flex += at.slot.flex;
    }
    for (const side of ['left', 'right']) this.state[side] = this.state[side].filter((c) => c.slots.length);
    return true;
  }

  // ── 그리기 ──────────────────────────────────────────────────

  render() {
    this.tabWatch.disconnect();
    this.left.replaceChildren();
    this.right.replaceChildren();
    this.bottom.replaceChildren();
    for (const side of ['left', 'right']) {
      this.state[side].forEach((col, i) => {
        const el = this.renderColumn(col, side, i);
        const grip = this.columnGrip(col, side, el);
        if (side === 'left') this.left.append(el, grip);
        else this.right.append(grip, el);
      });
    }
    this.bottom.style.display = this.state.bottom.length ? '' : 'none';
    this.bottom.style.height = `${this.state.bottomH}px`;
    if (this.state.bottom.length) {
      this.bottom.append(this.bottomGrip());
      const line = h('div.bottom-row');
      this.state.bottom.forEach((s) => line.append(this.renderSlot(s, null)));
      this.bottom.append(line);
    }
  }

  renderColumn(col, side, index) {
    const tools = isTools(col);
    const el = h('div.column', { dataset: { side, index } });
    el.classList.toggle('narrow', tools);
    if (this.isShut(col)) {
      el.classList.add('shut');
      el.append(
        this.foldButton(col, side),
        ...col.slots.flatMap((s) => s.tabs).map((id) => {
          const p = this.palettes[id];
          return iconButton(p.icon, p.title, () => this.show(id));
        }),
      );
      return el;
    }
    el.style.width = `${col.w}px`;
    if (!tools) el.append(h('div.column-head', this.foldButton(col, side)));
    col.slots.forEach((s, i) => {
      if (i) el.append(this.slotGrip(col, i));
      el.append(this.renderSlot(s, col));
    });
    return el;
  }

  foldButton(col, side) {
    const closed = this.isShut(col);
    const name = (side === 'left') === closed ? 'chevrons-right' : 'chevrons-left';
    return iconButton(name, closed ? '팔레트 펼치기' : '팔레트 접기', () => {
      if (closed) this.open(col);
      else {
        col.shut = true;
        this.squeeze();
      }
      this.render();
      this.save();
    }, { className: 'icon-btn fold' });
  }

  renderSlot(s, col) {
    const el = h('section.slot');
    el.style.flexGrow = s.flex;
    el.slotRef = s;
    const only = s.tabs.length === 1 && s.tabs[0] === 'tools';
    if (!only) {
      const active = this.palettes[s.active];
      const tabs = h('div.tabs', { role: 'tablist' });
      tabs.append(
        iconButton('menu', '팔레트 메뉴', (e) => this.slotMenu(s, e.currentTarget), { className: 'icon-btn slot-menu' }),
        ...s.tabs.map((id) => this.renderTab(id, s)),
      );
      this.tabWatch.observe(tabs);
      el.append(tabs);
      el.setAttribute('aria-label', active.title);
    } else {
      el.classList.add('bare');
      const grip = h('div.bare-grip', { title: '끌어서 옮기기' });
      this.bindTabDrag(grip, 'tools');
      el.append(grip);
    }
    el.append(h('div.palette', { dataset: { palette: s.active } }, this.palettes[s.active].el));
    return el;
  }

  renderTab(id, s) {
    const p = this.palettes[id];
    const tab = h('button.tab', { type: 'button', role: 'tab', title: p.title, 'aria-selected': s.active === id ? 'true' : 'false' }, icon(p.icon), h('span', p.label ?? p.title));
    p.tab = tab.lastChild;
    tab.classList.toggle('on', s.active === id);
    this.bindTabDrag(tab, id, () => {
      if (s.active === id) return;
      s.active = id;
      this.render();
      this.save();
    });
    return tab;
  }

  setTitle(id, text) {
    const p = this.palettes[id];
    p.label = text;
    if (!p.tab) return;
    p.tab.textContent = text;
    const tabs = p.tab.closest('.tabs');
    if (tabs?.isConnected) fitTabs(tabs);
  }

  slotMenu(s, anchor) {
    const p = this.palettes[s.active];
    const extra = p.menu?.() ?? [];
    openMenu(
      [
        ...extra,
        extra.length ? null : undefined,
        { label: `${p.title} 팔레트 닫기`, icon: 'close', run: () => this.hide(s.active) },
        { label: '팔레트 배치를 처음으로', icon: 'reset', run: () => this.reset() },
      ].filter((x) => x !== undefined),
      { rect: anchor.getBoundingClientRect() },
    );
  }

  // ── 크기 조절 ───────────────────────────────────────────────

  columnGrip(col, side, el) {
    const grip = h('div.grip.v');
    dragHandle(grip, {
      start: (e) => (this.isShut(col) ? false : { x: e.clientX, w: col.w }),
      move: (e, c) => {
        const d = (e.clientX - c.x) * (side === 'left' ? 1 : -1);
        const narrow = el.classList.contains('narrow');
        col.w = clamp(c.w + d, narrow ? 40 : 150, narrow ? 120 : 480);
        el.style.width = `${col.w}px`;
      },
      end: () => this.save(),
    });
    return grip;
  }

  slotGrip(col, i) {
    const grip = h('div.grip.h');
    dragHandle(grip, {
      start: (e) => {
        const a = grip.previousElementSibling;
        const b = grip.nextElementSibling;
        const total = col.slots[i - 1].flex + col.slots[i].flex;
        return { y: e.clientY, a, b, ha: a.offsetHeight, sum: a.offsetHeight + b.offsetHeight, total };
      },
      move: (e, c) => {
        const ha = clamp(c.ha + e.clientY - c.y, 50, c.sum - 50);
        const ka = (ha / c.sum) * c.total;
        col.slots[i - 1].flex = ka;
        col.slots[i].flex = c.total - ka;
        c.a.style.flexGrow = ka;
        c.b.style.flexGrow = c.total - ka;
      },
      end: () => this.save(),
    });
    return grip;
  }

  bottomGrip() {
    const grip = h('div.grip.h.top');
    dragHandle(grip, {
      start: (e) => ({ y: e.clientY, h: this.state.bottomH }),
      move: (e, c) => {
        this.state.bottomH = clamp(c.h - (e.clientY - c.y), 90, Math.max(120, this.middle.offsetHeight - 160));
        this.bottom.style.height = `${this.state.bottomH}px`;
      },
      end: () => this.save(),
    });
    return grip;
  }

  // ── 탭 끌어 옮기기 ──────────────────────────────────────────

  bindTabDrag(el, id, onClick) {
    dragHandle(el, {
      start: (e) => ({ x: e.clientX, y: e.clientY, on: false }),
      move: (e, c) => {
        if (!c.on && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 6) return;
        if (!c.on) {
          c.on = true;
          c.ghost = h('div.tab-ghost', icon(this.palettes[id].icon), this.palettes[id].title);
          document.body.append(c.ghost, this.marker);
        }
        c.ghost.style.left = `${e.clientX + 10}px`;
        c.ghost.style.top = `${e.clientY + 8}px`;
        c.target = this.dropTarget(e.clientX, e.clientY, id);
        this.showMarker(c.target);
      },
      end: (e, c) => {
        c.ghost?.remove();
        this.marker.remove();
        if (!c.on) {
          if (e.type === 'pointerup') onClick?.();
          return;
        }
        if (c.target && e.type === 'pointerup') this.drop(id, c.target);
      },
    });
  }

  /** 끌어 놓을 자리: 탭 줄이면 탭으로, 칸의 위·아래 절반이면 새 칸, 캔버스 옆이면 새 기둥 */
  dropTarget(x, y, id) {
    for (const el of this.el.querySelectorAll('.slot')) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) continue;
      const s = el.slotRef;
      if (s.tabs.length === 1 && s.tabs[0] === id) return null;
      const bare = el.classList.contains('bare');
      if (!bare && y < r.top + 24) return { kind: 'tab', slot: s, rect: { left: r.left, top: r.top, width: r.width, height: 24 } };
      const horizontal = Boolean(el.closest('.bottom-row'));
      if (horizontal) {
        const before = x < r.left + r.width / 2;
        return { kind: 'beside', slot: s, before, rect: { left: before ? r.left : r.left + r.width / 2, top: r.top, width: r.width / 2, height: r.height } };
      }
      const before = y < r.top + r.height / 2;
      return { kind: 'beside', slot: s, before, rect: { left: r.left, top: before ? r.top : r.top + r.height / 2, width: r.width, height: r.height / 2 } };
    }
    const m = this.middle.getBoundingClientRect();
    if (y > m.top && y < m.bottom) {
      if (x >= m.left && x < m.left + 50) return { kind: 'column', side: 'left', rect: { left: m.left, top: m.top, width: 12, height: m.height } };
      if (x < m.right && x > m.right - 50) return { kind: 'column', side: 'right', rect: { left: m.right - 12, top: m.top, width: 12, height: m.height } };
      if (y > m.bottom - 50) return { kind: 'bottom', rect: { left: m.left, top: m.bottom - 12, width: m.width, height: 12 } };
    }
    return null;
  }

  showMarker(target) {
    this.marker.style.display = target ? 'block' : 'none';
    if (!target) return;
    const { left, top, width, height } = target.rect;
    Object.assign(this.marker.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }

  drop(id, target) {
    const width = this.find(id)?.col?.w ?? 220;
    this.take(id);
    const list = target.slot ? [...this.slots()].find((s) => s.slot === target.slot)?.list : null;
    if (target.kind === 'tab') {
      target.slot.tabs.push(id);
      target.slot.active = id;
    } else if (target.kind === 'beside' && list) {
      const half = target.slot.flex / 2;
      target.slot.flex = half;
      list.splice(list.indexOf(target.slot) + (target.before ? 0 : 1), 0, { ...slot([id]), flex: half });
    } else if (target.kind === 'column') {
      const col = { w: id === 'tools' ? 40 : Math.max(180, width), slots: [slot([id])] };
      if (target.side === 'left') this.state.left.push(col);
      else this.state.right.unshift(col);
    } else {
      this.state.bottom.push(slot([id]));
    }
    this.squeeze(this.find(id)?.col);
    this.render();
    this.save();
  }
}
