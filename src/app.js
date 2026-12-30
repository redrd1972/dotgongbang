// 프로그램 전체의 상태: 열린 그림, 고른 도구와 색, 설정.
// 화면(팔레트)은 여기서 나오는 이벤트를 듣고 다시 그린다.
//
// 이벤트: docs(열린 그림) · state(작업 확정) · active(고른 레이어·프레임) · pixels(그리는 중)
//         view(보는 위치) · play(재생) · color · sets · tool · params · settings · session
//         hint(상태 표시줄) · toast(알림) · pointer(커서 위치) · keys(단축키 바뀜)

import { Emitter, clamp, uid } from './core/util.js';
import { pack, packedToHsv, hsvToPacked, toCss } from './core/color.js';
import { DEFAULT_SETS } from './core/palette.js';
import { loadSetting, saveSetting } from './core/store.js';
import { TOOL_GROUPS } from './tools/defs.js';
import { createTools } from './tools/registry.js';


export const DEFAULT_SETTINGS = {
  theme: 'dark',
  density: 40,
  grid: true,
  tileGrid: false,
  tileW: 16,
  tileH: 16,
  gridColor: '#8a93a8',
  tileColor: '#4c9be0',
  checker: 'mid',
  wrap: false,
  symH: false,
  symV: false,
  showSelection: true,
  launcher: true,
  loop: true,
  onion: false,
  onionPrev: 1,
  onionNext: 1,
  onionOpacity: 35,
  onionTint: true,
  onionPrevColor: '#4a7dff',
  onionNextColor: '#2fbf71',
  wheel: 'zoom',
  timelineThumbs: true,
  wheelShape: 'square',
  transformMethod: 'rotsprite',
  text: {},
};

const colorOf = (c) => ({ c, ...packedToHsv(c) });

export class App extends Emitter {
  constructor() {
    super();
    this.settings = { ...DEFAULT_SETTINGS, ...loadSetting('settings', {}) };
    this.docs = [];
    this.doc = null;
    this.view = null;
    this.session = null;
    this.hint = '';
    this.clipboard = null;

    this.colors = { main: colorOf(pack(0x1b, 0x14, 0x20)), sub: colorOf(pack(255, 255, 255)), slot: 'main', last: 'main' };
    this.recent = loadSetting('recent', []);
    const saved = loadSetting('sets', null);
    this.sets = saved?.list?.length ? saved.list : DEFAULT_SETS.map((s) => ({ name: s.name, colors: s.colors.slice() }));
    this.setIndex = clamp(saved?.index ?? 0, 0, this.sets.length - 1);

    this.loadTools();
    this.tools = createTools(this);
  }

  // ── 설정 ────────────────────────────────────────────────────

  updateSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    saveSetting('settings', this.settings);
    this.emit('settings', patch);
  }

  toggleSetting(key) {
    this.updateSettings({ [key]: !this.settings[key] });
  }

  // ── 도구 ────────────────────────────────────────────────────

  loadTools() {
    const saved = loadSetting('tools', {});
    this.groups = TOOL_GROUPS.map((g) => {
      const base = g.subs.map((s) => ({ ...s, defaults: s.params, params: { ...s.params, ...saved.params?.[s.id] } }));
      const custom = (saved.custom ?? [])
        .filter((c) => c.group === g.id && g.subs.some((s) => s.id === c.base))
        .map((c) => {
          const from = g.subs.find((s) => s.id === c.base);
          return { ...from, id: c.id, name: c.name, base: c.base, custom: true, defaults: c.defaults, params: { ...from.params, ...c.params } };
        });
      return { ...g, subs: [...base, ...custom] };
    });
    this.groupId = this.groups.some((g) => g.id === saved.group) ? saved.group : 'pen';
    this.subOf = Object.fromEntries(
      this.groups.map((g) => [g.id, g.subs.some((s) => s.id === saved.subOf?.[g.id]) ? saved.subOf[g.id] : g.subs[0].id]),
    );
  }

  saveTools() {
    const params = {};
    const custom = [];
    for (const g of this.groups) {
      for (const s of g.subs) {
        if (s.custom) custom.push({ id: s.id, base: s.base, group: g.id, name: s.name, params: s.params, defaults: s.defaults });
        else params[s.id] = s.params;
      }
    }
    saveSetting('tools', { group: this.groupId, subOf: this.subOf, params, custom });
  }

  get group() {
    return this.groups.find((g) => g.id === this.groupId);
  }

  get sub() {
    const { group } = this;
    return group.subs.find((s) => s.id === this.subOf[group.id]) ?? group.subs[0];
  }

  get params() {
    return this.sub.params;
  }

  get tool() {
    return this.session ?? this.tools[this.sub.kind];
  }

  selectTool(groupId, subId = null) {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    this.finishSession();
    if (this.tool.busy) this.tool.cancel();
    this.groupId = groupId;
    if (subId) this.subOf[groupId] = subId;
    this.saveTools();
    this.emit('tool');
  }

  /** 같은 단축키를 쓰는 도구가 여럿이면 누를 때마다 돌아가며 고른다. */
  nextTool(list) {
    const at = list.findIndex((g) => g.id === this.groupId);
    this.selectTool(list[(at + 1) % list.length].id);
  }

  setParam(key, value) {
    this.sub.params = { ...this.sub.params, [key]: value };
    this.saveTools();
    this.emit('params', key);
  }

  resetParams() {
    this.sub.params = { ...this.sub.defaults };
    this.saveTools();
    this.emit('params', null);
  }

  duplicateSub() {
    const { sub, group } = this;
    const copy = {
      ...sub,
      id: `custom-${Date.now().toString(36)}${uid()}`,
      base: sub.base ?? sub.id,
      custom: true,
      name: `${sub.name} 복사`,
      params: { ...sub.params },
      defaults: { ...sub.params },
    };
    group.subs.splice(group.subs.indexOf(sub) + 1, 0, copy);
    this.selectTool(group.id, copy.id);
  }

  renameSub(id, name) {
    for (const g of this.groups) for (const s of g.subs) if (s.id === id && name.trim()) s.name = name.trim();
    this.saveTools();
    this.emit('tool');
  }

  deleteSub(id) {
    const { group } = this;
    const sub = group.subs.find((s) => s.id === id);
    if (!sub?.custom) return;
    const at = group.subs.indexOf(sub);
    group.subs.splice(at, 1);
    this.selectTool(group.id, group.subs[Math.max(0, at - 1)].id);
  }

  /** 대칭 자가 켜져 있으면 {h, v, x, y}, 아니면 null */
  symmetryFor(doc) {
    const { symH, symV } = this.settings;
    return symH || symV ? { h: symH, v: symV, x: doc.symmetry.x, y: doc.symmetry.y } : null;
  }

  canPaint() {
    if (!this.doc) return false;
    const problem = this.doc.paintProblem();
    if (problem) this.toast(problem);
    return !problem;
  }

  // ── 색 ──────────────────────────────────────────────────────

  /** 그리는 색. 투명색이면 0이고, 이때 붓은 지우개처럼 동작한다. */
  get paintColor() {
    return this.colors.slot === 'clear' ? 0 : this.colors[this.colors.slot].c;
  }

  get subColor() {
    return this.colors.slot === 'sub' ? this.colors.main.c : this.colors.sub.c;
  }

  get paintCss() {
    const c = this.paintColor;
    return c ? toCss(c) : 'rgba(128,128,128,0.5)';
  }

  /** 지금 고치고 있는 색 칸(투명색일 때는 마지막으로 쓴 칸) */
  get editSlot() {
    return this.colors.slot === 'clear' ? this.colors.last : this.colors.slot;
  }

  setSlot(slot) {
    if (slot !== 'clear') this.colors.last = slot;
    this.colors.slot = slot;
    this.emit('color');
  }

  setColor(c, slot = this.editSlot) {
    const old = this.colors[slot];
    const next = colorOf((c | 0xff000000) >>> 0);
    // 무채색·검정이 되어도 색상환의 위치를 잃지 않게 한다.
    if (next.s === 0) next.h = old.h;
    if (next.v === 0) next.s = old.s;
    this.colors[slot] = next;
    if (this.colors.slot === 'clear') this.colors.slot = slot;
    this.emit('color');
  }

  setHsv(h, s, v, slot = this.editSlot) {
    this.colors[slot] = { c: hsvToPacked(h, s, v), h, s, v };
    if (this.colors.slot === 'clear') this.colors.slot = slot;
    this.emit('color');
  }

  swapColors() {
    const { main, sub } = this.colors;
    this.colors = { ...this.colors, main: sub, sub: main };
    this.emit('color');
  }

  rememberColor() {
    const c = this.paintColor;
    if (!c || this.recent[0] === c) return;
    this.recent = [c, ...this.recent.filter((x) => x !== c)].slice(0, 60);
    saveSetting('recent', this.recent);
    this.emit('recent');
  }

  get set() {
    return this.sets[this.setIndex];
  }

  get setColors() {
    return this.set.colors;
  }

  saveSets() {
    saveSetting('sets', { list: this.sets, index: this.setIndex });
    this.emit('sets');
  }

  updateSet(colors, name = this.set.name) {
    this.sets[this.setIndex] = { name, colors };
    this.saveSets();
  }

  addSet(set) {
    this.sets.push(set);
    this.setIndex = this.sets.length - 1;
    this.saveSets();
  }

  removeSet() {
    if (this.sets.length <= 1) return false;
    this.sets.splice(this.setIndex, 1);
    this.setIndex = Math.max(0, this.setIndex - 1);
    this.saveSets();
    return true;
  }

  // ── 열린 그림 ───────────────────────────────────────────────

  addDoc(doc) {
    // 아무것도 하지 않은 새 그림만 열려 있었다면 그 자리를 대신한다.
    const only = this.docs.length === 1 ? this.docs[0] : null;
    if (only?.untouched && !only.modified && only.history.length === 1) this.docs = [];
    this.docs.push(doc);
    this.activate(doc);
  }

  activate(doc) {
    if (this.doc === doc) return;
    this.finishSession();
    if (this.doc && this.tool.busy) this.tool.cancel();
    this.stop();
    this.unbind?.();
    this.doc = doc;
    if (doc) {
      const offs = ['state', 'active', 'pixels', 'frame'].map((type) => doc.on(type, (payload) => this.emit(type, payload)));
      this.unbind = () => offs.forEach((off) => off());
    } else {
      this.unbind = null;
    }
    this.emit('docs');
  }

  removeDoc(doc) {
    const at = this.docs.indexOf(doc);
    if (at < 0) return;
    this.docs.splice(at, 1);
    if (this.doc === doc) this.activate(this.docs[Math.min(at, this.docs.length - 1)] ?? null);
    else this.emit('docs');
  }

  // ── 확정/취소가 필요한 작업 ─────────────────────────────────

  startSession(session) {
    if (!session) return;
    this.finishSession();
    this.stop();
    this.session = session;
    this.emit('session');
  }

  endSession(session) {
    if (this.session !== session) return;
    this.session = null;
    this.setHint('');
    this.emit('session');
  }

  finishSession() {
    this.session?.commit();
  }

  // ── 재생 ────────────────────────────────────────────────────

  /** 재생할 프레임 범위: 고른 범위 → 현재 프레임이 속한 태그 → 전체 */
  playRange() {
    const { doc } = this;
    const last = doc.state.frames.length - 1;
    if (doc.range && doc.range.to > doc.range.from) return { from: doc.range.from, to: doc.range.to, dir: 'forward' };
    const tag = doc.state.tags.find((t) => doc.frame >= t.from && doc.frame <= t.to);
    return tag ? { from: tag.from, to: tag.to, dir: tag.dir } : { from: 0, to: last, dir: 'forward' };
  }

  play() {
    const { doc } = this;
    if (!doc || doc.playing) return;
    if (doc.state.frames.length < 2) {
      this.toast('재생하려면 프레임이 두 개 이상 필요합니다.');
      return;
    }
    this.finishSession();
    const { from, to, dir } = this.playRange();
    const order = [];
    for (let i = from; i <= to; i++) order.push(i);
    if (dir === 'reverse') order.reverse();
    if (dir === 'pingpong') for (let i = to - 1; i > from; i--) order.push(i);
    let at = Math.max(0, order.indexOf(doc.frame));
    if (!this.settings.loop && at === order.length - 1) at = 0;
    doc.playing = true;
    doc.playFrame = order[at];
    let due = performance.now();
    const tick = () => {
      if (!doc.playing) return;
      due += doc.state.frames[doc.playFrame]?.ms ?? 100;
      this.playTimer = setTimeout(() => {
        at++;
        if (at >= order.length) {
          if (!this.settings.loop) {
            this.stop();
            return;
          }
          at = 0;
        }
        doc.playFrame = Math.min(order[at], doc.state.frames.length - 1);
        this.emit('play');
        // 창이 가려져 타이머가 밀렸으면 따라잡으려 하지 않는다.
        if (performance.now() - due > 500) due = performance.now();
        tick();
      }, Math.max(0, due - performance.now()));
    };
    this.emit('play');
    tick();
  }

  stop() {
    clearTimeout(this.playTimer);
    if (!this.doc?.playing) return;
    this.doc.playing = false;
    this.emit('play');
  }

  togglePlay() {
    if (this.doc?.playing) this.stop();
    else this.play();
  }

  // ── 알림 ────────────────────────────────────────────────────

  toast(message, kind = 'info') {
    this.emit('toast', { message, kind });
  }

  setHint(text) {
    if (this.hint === text) return;
    this.hint = text;
    this.emit('hint', text);
  }
}
