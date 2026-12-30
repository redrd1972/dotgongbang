// 레이어 이동: 레이어 전체 또는 선택 범위 안의 그림을 옮긴다

import { celAt, celPixel, findLayer, flattenLayers, isLocked, isShown, mapCels, updateLayer, withCel } from '../core/state.js';
import { cutCel, rasterTargets, rollCel, shiftCel, stackCels } from '../core/ops.js';
import { shiftSelection } from '../core/selection.js';

/** 그 자리에 그림이 있는 맨 위 레이어 */
export function layerAt(doc, x, y) {
  for (const { layer } of flattenLayers(doc.state.layers)) {
    if (layer.type !== 'raster' || !isShown(doc.state, layer.id)) continue;
    if (celPixel(celAt(layer, doc.frame), x, y) >>> 24) return layer.id;
  }
  return null;
}

/** 고른 레이어 가운데 고칠 수 있는 것들. 하나도 없으면 까닭을 알리고 null. */
export function editableTargets(app) {
  const { doc } = app;
  const { state } = doc;
  const all = rasterTargets(state, doc.picked);
  const ok = all.filter((l) => !isLocked(state, l.id) && isShown(state, l.id));
  if (ok.length) return ok;
  app.toast(all.length ? doc.paintProblem(all[0]) : (doc.paintProblem() ?? '옮길 그림이 없습니다.'));
  return null;
}

/** (dx, dy) → 옮긴 뒤의 상태. 옮길 것이 없으면 null. */
export function planMove(app, allFrames) {
  const { doc } = app;
  const { state, frame } = doc;
  const targets = editableTargets(app);
  if (!targets) return null;
  const { sel } = state;

  if (sel) {
    const parts = targets.map((l) => ({ id: l.id, ...cutCel(celAt(l, frame), sel) })).filter((p) => p.float);
    return (dx, dy) => {
      let next = state;
      for (const p of parts) {
        const cel = stackCels(p.rest, shiftCel(p.float, dx, dy));
        next = updateLayer(next, p.id, (l) => withCel(l, frame, cel));
      }
      return { ...next, sel: shiftSelection(sel, dx, dy) };
    };
  }

  const ids = new Set(targets.map((l) => l.id));
  const shift = (cel, dx, dy) =>
    app.settings.wrap ? rollCel(cel, state.w, state.h, dx, dy) : shiftCel(cel, dx, dy);
  if (allFrames) return (dx, dy) => mapCels(state, (c) => shift(c, dx, dy), (l) => ids.has(l.id));
  const parts = targets.map((l) => ({ id: l.id, cel: celAt(l, frame) })).filter((p) => p.cel?.w);
  if (!parts.length) {
    app.toast('이 프레임에는 옮길 그림이 없습니다.');
    return null;
  }
  return (dx, dy) => {
    let next = state;
    for (const p of parts) next = updateLayer(next, p.id, (l) => withCel(l, frame, shift(p.cel, dx, dy)));
    return next;
  };
}

export class MoveTool {
  constructor(app) {
    this.app = app;
    this.plan = null;
  }

  get busy() {
    return Boolean(this.plan);
  }

  get allFrames() {
    // 다른 도구에서 Ctrl로 잠시 불러왔을 때는 현재 프레임만 옮긴다.
    return this.app.sub.kind === 'move' && this.app.params.allFrames;
  }

  down(e) {
    const { doc } = this.app;
    if (this.app.sub.pick) {
      const id = layerAt(doc, Math.floor(e.x), Math.floor(e.y));
      if (id && id !== doc.layerId) doc.selectLayer(id);
    }
    this.plan = planMove(this.app, this.allFrames);
    this.start = [Math.floor(e.x), Math.floor(e.y)];
    this.d = [0, 0];
  }

  move(e) {
    if (!this.plan) return;
    let dx = Math.floor(e.x) - this.start[0];
    let dy = Math.floor(e.y) - this.start[1];
    if (e.shift) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    if (dx === this.d[0] && dy === this.d[1]) return;
    this.d = [dx, dy];
    this.app.doc.setPreview(this.plan(dx, dy));
    this.app.setHint(`이동 ${dx}, ${dy}`);
  }

  up() {
    if (!this.plan) return;
    const [dx, dy] = this.d;
    const { plan } = this;
    this.plan = null;
    this.app.setHint('');
    const { doc } = this.app;
    if (dx || dy) doc.commit('레이어 이동', plan(dx, dy), { picked: doc.picked });
    else doc.clearPreview();
  }

  cancel() {
    this.plan = null;
    this.app.setHint('');
    this.app.doc?.clearPreview();
  }

  cursor() {
    return 'move';
  }
}

/** 방향키로 조금씩 옮기기. 잇따라 누르면 작업 내역 한 단계로 묶인다. */
export function nudge(app, dx, dy) {
  const plan = planMove(app, app.sub.kind === 'move' && app.params.allFrames);
  if (!plan) return;
  const { doc } = app;
  doc.commit('레이어 이동', plan(dx, dy), { key: `nudge-${doc.layerId}-${doc.frame}`, picked: doc.picked });
}

export const layerName = (doc, id) => findLayer(doc.state, id)?.layer.name ?? '';
