// 열려 있는 그림 하나: 현재 상태, 작업 내역, 고른 레이어·프레임, 보는 위치

import { Emitter, uid, clamp } from './util.js';
import { celAt, collectCels, findLayer, flattenLayers, isLocked, isShown } from './state.js';

const MAX_STEPS = 300;
const MAX_BYTES = 600 * 1024 * 1024;

const defaultLayer = (state) => flattenLayers(state.layers).find((e) => e.layer.type === 'raster')?.layer.id ?? null;

export class Doc extends Emitter {
  constructor(state, { name = '제목 없음', label = '신규', file = null } = {}) {
    super();
    this.id = uid('D');
    this.name = name;
    this.file = file;
    this.state = state;
    this.preview = null;
    this.layerId = defaultLayer(state);
    this.picked = new Set([this.layerId]);
    this.frame = 0;
    this.range = null;
    this.playing = false;
    this.playFrame = 0;
    this.symmetry = { x: state.w / 2, y: state.h / 2 };
    this.view = { zoom: 0, cx: state.w / 2, cy: state.h / 2, rot: 0, flipX: false, flipY: false };
    this.history = [{ label, state, layerId: this.layerId, frame: 0, bytes: 0, key: null }];
    this.cursor = 0;
    this.saved = state;
    this.lastSelection = null;
  }

  /** 화면에 보일 상태. 그리는 중이면 아직 확정하지 않은 상태다. */
  get shown() {
    return this.preview ?? this.state;
  }

  get w() {
    return this.state.w;
  }

  get h() {
    return this.state.h;
  }

  get modified() {
    return this.state !== this.saved;
  }

  get layer() {
    return findLayer(this.state, this.layerId)?.layer ?? null;
  }

  get cel() {
    return celAt(this.layer, this.frame);
  }

  /** 지금 화면에 나오는 프레임(재생 중이면 재생 위치) */
  get visibleFrame() {
    return this.playing ? this.playFrame : this.frame;
  }

  /** 지금 레이어에 그릴 수 없는 이유. 그릴 수 있으면 null. */
  paintProblem(layer = this.layer) {
    if (!layer) return '레이어를 먼저 골라 주세요.';
    if (layer.type === 'folder') return '폴더에는 그릴 수 없습니다. 폴더 안의 레이어를 골라 주세요.';
    if (layer.type === 'paper') return '용지에는 그릴 수 없습니다. 다른 레이어를 골라 주세요.';
    if (isLocked(this.state, layer.id)) return `‘${layer.name}’ 레이어가 잠겨 있습니다.`;
    if (!isShown(this.state, layer.id)) return `‘${layer.name}’ 레이어가 숨겨져 있어 그릴 수 없습니다.`;
    return null;
  }

  // ── 미리보기(그리는 중) ─────────────────────────────────────

  setPreview(state, region = null) {
    this.preview = state;
    this.emit('pixels', region);
  }

  touch(region) {
    this.emit('pixels', region);
  }

  clearPreview() {
    if (!this.preview) return;
    this.preview = null;
    this.emit('pixels', null);
  }

  // ── 확정과 작업 내역 ────────────────────────────────────────

  /**
   * 새 상태를 확정하고 작업 내역에 남긴다.
   * key가 같은 작업이 잇따르면(슬라이더, 방향키 이동 등) 한 단계로 묶는다.
   */
  commit(label, next, { layerId = this.layerId, frame = this.frame, key = null, picked = null } = {}) {
    this.preview = null;
    if (!next || (next === this.state && layerId === this.layerId)) {
      this.emit('pixels', null);
      return false;
    }
    const prev = this.state;
    const from = { layerId: this.layerId, frame: this.frame };
    const now = Date.now();
    const top = this.history[this.cursor];
    const old = collectCels(prev);
    let bytes = 0;
    for (const cel of collectCels(next)) if (!old.has(cel)) bytes += cel.px.byteLength;

    if (prev.sel && !next.sel) this.lastSelection = prev.sel;
    this.state = next;
    this.layerId = findLayer(next, layerId) ? layerId : defaultLayer(next);
    this.frame = clamp(frame, 0, next.frames.length - 1);
    this.picked = picked ? new Set(picked) : new Set([this.layerId]);
    if (this.range && this.range.to >= next.frames.length) this.range = null;

    const entry = { label, state: next, layerId: this.layerId, frame: this.frame, from, bytes, key, time: now };
    if (key && top.key === key && now - top.time < 1200 && this.cursor === this.history.length - 1 && this.cursor > 0) {
      entry.bytes += top.bytes;
      entry.from = top.from;
      this.history[this.cursor] = entry;
    } else {
      this.history.length = this.cursor + 1;
      this.history.push(entry);
      this.cursor++;
      this.prune();
    }
    this.emit('state', { label });
    return true;
  }

  prune() {
    let total = 0;
    for (const e of this.history) total += e.bytes;
    while (this.history.length > 2 && (this.history.length > MAX_STEPS + 1 || total > MAX_BYTES)) {
      total -= this.history.shift().bytes;
      this.cursor--;
    }
  }

  get canUndo() {
    return this.cursor > 0;
  }

  get canRedo() {
    return this.cursor < this.history.length - 1;
  }

  goTo(index) {
    const target = clamp(index, 0, this.history.length - 1);
    if (target === this.cursor && !this.preview) return null;
    // 되돌릴 때는 그 작업을 시작한 곳으로, 다시 할 때는 그 작업이 끝난 곳으로 간다.
    const undone = target < this.cursor ? this.history[target + 1] : null;
    this.cursor = target;
    this.preview = null;
    const entry = this.history[target];
    this.state = entry.state;
    const place = undone ? undone.from : entry;
    this.layerId = findLayer(this.state, place.layerId) ? place.layerId : defaultLayer(this.state);
    this.frame = clamp(place.frame, 0, this.state.frames.length - 1);
    this.picked = new Set([this.layerId]);
    this.range = null;
    this.emit('state', { label: entry.label });
    return undone?.label ?? entry.label;
  }

  undo() {
    return this.canUndo ? this.goTo(this.cursor - 1) : null;
  }

  redo() {
    return this.canRedo ? this.goTo(this.cursor + 1) : null;
  }

  /** 작업 내역에 남기지 않고 지금 단계만 바꾼다(폴더 접기처럼 그림과 상관없는 것). */
  replace(next) {
    if (next === this.state) return;
    if (this.saved === this.state) this.saved = next;
    this.state = next;
    this.history[this.cursor] = { ...this.history[this.cursor], state: next };
    this.emit('state', { label: null });
  }

  markSaved() {
    this.saved = this.state;
    this.emit('state', { label: null });
  }

  // ── 고르기 ──────────────────────────────────────────────────

  selectLayer(id, { add = false, range = false } = {}) {
    if (!findLayer(this.state, id)) return;
    if (range) {
      const flat = flattenLayers(this.state.layers, true).map((e) => e.layer.id);
      const a = flat.indexOf(this.layerId);
      const b = flat.indexOf(id);
      this.picked = new Set(flat.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (add) {
      if (this.picked.has(id) && this.picked.size > 1) {
        this.picked.delete(id);
        if (this.layerId === id) this.layerId = [...this.picked].pop();
        this.emit('active');
        return;
      }
      this.picked.add(id);
      this.layerId = id;
    } else {
      this.picked = new Set([id]);
      this.layerId = id;
    }
    if (range) this.picked.add(this.layerId);
    this.emit('active');
  }

  selectFrame(index, { extend = false } = {}) {
    const f = clamp(index, 0, this.state.frames.length - 1);
    if (extend) {
      const anchor = this.range?.anchor ?? this.frame;
      this.range = { from: Math.min(anchor, f), to: Math.max(anchor, f), anchor };
    } else {
      this.range = null;
    }
    const moved = f !== this.frame;
    this.frame = f;
    this.emit('active');
    if (moved) this.emit('frame');
  }

  /** 프레임 작업이 적용될 범위: 여러 개를 골랐으면 그 범위, 아니면 현재 프레임 */
  get frameRange() {
    return this.range ? { from: this.range.from, to: this.range.to } : { from: this.frame, to: this.frame };
  }
}
