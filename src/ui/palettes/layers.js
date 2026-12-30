// 레이어 팔레트

import { commandButton, fitCanvas, h, iconButton, needsDoc, select, setOn, slider, whenShown } from '../dom.js';
import { icon } from '../icons.js';
import { openMenu } from '../menu.js';
import { LABELS, labelColor } from '../labels.js';
import { drawCel, drawChecker, fitBox } from '../thumbs.js';
import { BLEND_MODES, PASS_THROUGH, blendName } from '../../core/blend.js';
import { celAt, findLayer, flattenLayers, mapLayers, updateLayer } from '../../core/state.js';
import { moveLayers } from '../../core/ops.js';
import { toCss } from '../../core/color.js';

const THUMB = 32;

export function layersPalette(app) {
  const list = h('div.layer-list.scroll', { role: 'listbox', 'aria-label': '레이어 목록', 'aria-multiselectable': 'true' });
  const mark = h('div.layer-mark');
  const rows = new Map();

  // ── 위쪽: 합성 모드, 불투명도, 상태 단추 ─────────────────────

  /** 고른 레이어 모두에 적용한다. */
  const patchPicked = (label, patch, key) => {
    const { doc } = app;
    const next = mapLayers(doc.state, (l) => (doc.picked.has(l.id) && l.type !== 'paper' ? { ...l, ...patch } : l));
    doc.commit(label, next, { key, picked: doc.picked });
  };

  const folderModes = [PASS_THROUGH, ...BLEND_MODES];
  let modes = BLEND_MODES;
  const blend = select({ label: '합성 모드', options: BLEND_MODES, value: 'normal', onChange: (v) => patchPicked('합성 모드 변경', { blend: v }) });
  const opacity = slider({
    label: '불투명도', value: 100, min: 0, max: 100, numWidth: 30, title: '레이어 불투명도',
    onInput: (v) => {
      const { doc } = app;
      if (doc.layer.type === 'paper') doc.commit('불투명도 변경', updateLayer(doc.state, doc.layerId, { opacity: v }), { key: 'opacity' });
      else patchPicked('불투명도 변경', { opacity: v }, `opacity-${[...doc.picked].join()}`);
    },
  });

  const toggles = [
    ['clip', 'layer-clip'],
    ['reference', 'layer-reference'],
    ['draft', 'layer-draft'],
    ['lock', 'layer-lock'],
    ['lock-alpha', 'layer-lock-alpha'],
  ].map(([name, id]) => {
    const cmd = app.command(id);
    return { b: commandButton(app, id, name), cmd };
  });
  const labelButton = h('button.label-button', { type: 'button', title: '레이어의 팔레트 컬러 변경', 'aria-label': '팔레트 컬러' }, h('span.dot'), icon('down'));
  labelButton.addEventListener('pointerdown', (e) => e.preventDefault());
  labelButton.addEventListener('click', () => openMenu(labelItems(), { rect: labelButton.getBoundingClientRect() }));
  const labelItems = () =>
    LABELS.map((l) => ({ label: l.name, checked: app.doc?.layer?.label === l.id, swatch: l.color, run: () => patchPicked('팔레트 컬러 변경', { label: l.id }) }));

  // ── 줄 ───────────────────────────────────────────────────────

  const contextItems = () => [
    app.menuItem('layer-rename'),
    app.menuItem('layer-duplicate'),
    app.menuItem('layer-delete'),
    null,
    app.menuItem('layer-new'),
    app.menuItem('layer-folder'),
    app.menuItem('layer-group'),
    app.menuItem('layer-ungroup'),
    null,
    app.menuItem('layer-merge-down'),
    app.menuItem('layer-merge-visible'),
    app.menuItem('layer-rasterize'),
    null,
    app.menuItem('layer-clip'),
    app.menuItem('layer-reference'),
    app.menuItem('layer-draft'),
    app.menuItem('layer-lock'),
    app.menuItem('layer-lock-alpha'),
    app.menuItem('layer-fixed'),
    null,
    app.menuItem('select-layer-alpha'),
    { label: '팔레트 컬러', items: labelItems() },
  ];

  const makeRow = (id) => {
    const eye = iconButton('eye', '표시/숨기기 (Alt+클릭: 이 레이어만 보기)', (e) => toggleEye(id, e.altKey));
    eye.classList.add('eye');
    const pen = h('span.pen');
    const arrow = iconButton('right', '폴더 열기/닫기', () => {
      const { doc } = app;
      // 접고 펴는 일은 작업 내역에 남기지 않는다.
      doc.replace(updateLayer(doc.state, id, (l) => ({ ...l, open: !l.open })));
    });
    arrow.classList.add('arrow');
    const thumb = h('canvas.thumb');
    const folderIcon = h('span.folder');
    const mode = h('span.mode');
    const name = h('span.name');
    const badges = h('span.badges');
    const body = h('div.layer-body', arrow, folderIcon, thumb, h('div.info', mode, name), badges);
    const el = h('div.layer', { role: 'option', dataset: { id } }, eye, pen, body);
    const row = { el, name, last: '' };

    row.update = ({ layer, depth }) => {
      const { doc } = app;
      const cel = celAt(layer, doc.visibleFrame);
      const active = doc.layerId === id;
      const picked = doc.picked.has(id);
      const key = [
        layer.name, layer.visible, layer.locked, layer.lockAlpha, layer.clip, layer.reference, layer.draft, layer.opacity, layer.blend, layer.label,
        layer.fixed, layer.open, layer.color, layer.outline?.on, layer.tint?.on, depth, cel?.uid, active, picked, doc.state.w, doc.state.h,
      ].join('/');
      if (key === row.last) return;
      row.last = key;
      el.className = 'layer';
      el.classList.toggle('on', active);
      el.classList.toggle('picked', picked);
      el.classList.toggle('off', !layer.visible);
      el.classList.toggle('clip', Boolean(layer.clip));
      el.classList.toggle('is-folder', layer.type === 'folder');
      el.setAttribute('aria-selected', picked ? 'true' : 'false');
      el.style.setProperty('--depth', depth);
      el.style.setProperty('--label', labelColor(layer.label) ?? 'transparent');
      eye.replaceChildren(icon(layer.visible ? 'eye' : 'eye-off'));
      pen.replaceChildren(...(active ? [icon('pen')] : picked ? [icon('check')] : []));
      arrow.style.display = layer.type === 'folder' ? '' : 'none';
      if (layer.type === 'folder') {
        arrow.replaceChildren(icon(layer.open ? 'down' : 'right'));
        folderIcon.replaceChildren(icon(layer.open ? 'folder-open' : 'folder'));
      }
      folderIcon.style.display = layer.type === 'folder' ? '' : 'none';
      thumb.style.display = layer.type === 'folder' ? 'none' : '';
      mode.textContent = layer.type === 'paper' ? '' : `${layer.opacity} % ${blendName(layer.blend)}`;
      if (!name.querySelector('input')) name.textContent = layer.name;
      badges.replaceChildren(
        ...[
          layer.fixed && ['pin', '모든 프레임에 고정'],
          (layer.outline?.on || layer.tint?.on) && ['outline', '효과 사용 중'],
          layer.reference && ['reference', '참조 레이어'],
          layer.draft && ['draft', '밑그림 레이어'],
          layer.lockAlpha && ['lock-alpha', '투명 픽셀 잠금'],
          layer.locked && ['lock', '레이어 잠금'],
        ]
          .filter(Boolean)
          .map(([n, title]) => h('span', { title }, icon(n))),
      );
      if (layer.type !== 'folder') drawThumb(layer, cel);
    };

    const drawThumb = (layer, cel) => {
      const { w, h: ht } = app.doc.state;
      const dpr = fitCanvas(thumb, THUMB, THUMB);
      const g = thumb.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, THUMB, THUMB);
      const box = fitBox(w, ht, THUMB, THUMB);
      if (layer.type === 'paper') {
        g.fillStyle = toCss(layer.color);
        g.fillRect(box.x, box.y, box.w, box.h);
        return;
      }
      drawChecker(g, box.x, box.y, box.w, box.h, 4);
      drawCel(g, cel, w, ht, box);
    };

    name.addEventListener('dblclick', () => rename(id));
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!app.doc.picked.has(id)) app.doc.selectLayer(id);
      openMenu(contextItems(), { x: e.clientX, y: e.clientY });
    });
    thumb.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey) app.run('select-layer-alpha', id);
    });
    rows.set(id, row);
    return row;
  };

  let solo = null;
  const toggleEye = (id, only) => {
    const { doc } = app;
    if (!only) {
      doc.commit('레이어 표시/숨기기', updateLayer(doc.state, id, (l) => ({ ...l, visible: !l.visible })), { key: `eye-${id}`, picked: doc.picked });
      return;
    }
    // Alt+클릭: 이 레이어(와 그 폴더)만 남긴다. 한 번 더 누르면 되돌린다.
    if (solo?.after === doc.state) {
      doc.commit('이전 표시 상태로', solo.before, { picked: doc.picked });
      solo = null;
      return;
    }
    const before = doc.state;
    const keep = (layers) =>
      layers.map((l) => {
        const inside = l.children && flattenLayers(l.children).some((e) => e.layer.id === id);
        const visible = l.id === id || inside;
        return { ...l, visible, ...(inside ? { children: keep(l.children) } : {}) };
      });
    doc.commit('이 레이어만 보기', { ...before, layers: keep(before.layers) }, { picked: doc.picked });
    solo = { before, after: doc.state };
  };

  const rename = (id) => {
    const row = rows.get(id);
    if (!row) return;
    const { doc } = app;
    const old = row.name.textContent;
    const input = h('input.text', { type: 'text', value: old, spellcheck: false });
    row.name.replaceChildren(input);
    let done = false;
    const end = (save) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      row.name.textContent = old;
      row.last = '';
      if (save && text && text !== old && findLayer(doc.state, id)) doc.commit('레이어 이름 변경', updateLayer(doc.state, id, { name: text }), { picked: doc.picked });
      // 목록을 고쳐 그리다가 입력 칸이 사라져서 불릴 수도 있으므로 여기서 바로 그리지 않는다.
      redraw();
    };
    input.addEventListener('blur', () => end(true));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') end(true);
      if (e.key === 'Escape') end(false);
    });
    input.focus();
    input.select();
  };

  // ── 고르기와 끌어 옮기기 ─────────────────────────────────────

  /** 끌어 놓을 자리를 (폴더, 순서)로 바꾼다. */
  const dropAt = (y) => {
    const flat = flattenLayers(app.doc.state.layers, true);
    for (const entry of flat) {
      const r = rows.get(entry.layer.id)?.el.getBoundingClientRect();
      if (!r || y >= r.bottom) continue;
      const { layer, parent, index } = entry;
      const t = (y - r.top) / r.height;
      if (layer.type === 'folder' && t > 0.3 && (t < 0.7 || layer.open)) {
        return { parentId: layer.id, index: layer.children.length, into: rows.get(layer.id).el };
      }
      const above = t < 0.5;
      return { parentId: parent?.id ?? null, index: index + (above ? 1 : 0), line: above ? r.top : r.bottom, depth: entry.depth };
    }
    const last = rows.get(flat[flat.length - 1].layer.id).el.getBoundingClientRect();
    return { parentId: null, index: 0, line: last.bottom, depth: 0 };
  };

  list.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.layer');
    if (!el || e.button !== 0 || e.target.closest('button, input')) return;
    const { id } = el.dataset;
    const { doc } = app;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.target.closest('.thumb')) return;
    const wasPicked = doc.picked.has(id);
    if (ctrl || e.shiftKey) doc.selectLayer(id, { add: ctrl, range: e.shiftKey });
    else if (!wasPicked) doc.selectLayer(id);
    const start = { x: e.clientX, y: e.clientY };
    let target = null;
    let dragging = false;
    const move = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
      dragging = true;
      const box = list.getBoundingClientRect();
      if (ev.clientY < box.top + 16) list.scrollTop -= 8;
      if (ev.clientY > box.bottom - 16) list.scrollTop += 8;
      target = dropAt(ev.clientY);
      for (const r of rows.values()) r.el.classList.toggle('drop-into', r.el === target.into);
      if (target.into) mark.remove();
      else {
        list.append(mark);
        mark.style.top = `${target.line - box.top + list.scrollTop - 1}px`;
        mark.style.left = `${46 + target.depth * 12}px`;
      }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      mark.remove();
      for (const r of rows.values()) r.el.classList.remove('drop-into');
      if (!dragging) {
        if (wasPicked && !ctrl && !e.shiftKey) doc.selectLayer(id);
        return;
      }
      if (!target || ev.type === 'pointercancel') return;
      const next = moveLayers(doc.state, doc.picked, target.parentId, target.index);
      if (next) doc.commit('레이어 순서 변경', next, { picked: doc.picked });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });

  // ── 갱신 ─────────────────────────────────────────────────────

  const draw = () => {
    const { doc } = app;
    if (!doc) {
      list.replaceChildren();
      rows.clear();
      return;
    }
    const { layer } = doc;
    const isPaper = layer?.type === 'paper';
    const want = layer?.type === 'folder' ? folderModes : BLEND_MODES;
    if (want !== modes) blend.build((modes = want));
    blend.set(layer?.blend ?? 'normal');
    blend.el.disabled = isPaper;
    opacity.set(layer?.opacity ?? 100);
    for (const { b, cmd } of toggles) {
      setOn(b, cmd.checked?.());
      b.disabled = !cmd.enabled();
    }
    labelButton.style.setProperty('--label', labelColor(layer?.label) ?? 'transparent');

    const flat = flattenLayers(doc.state.layers, true);
    const keep = new Set(flat.map((e) => e.layer.id));
    for (const [id, row] of rows) {
      if (keep.has(id)) continue;
      row.el.remove();
      rows.delete(id);
    }
    let prev = null;
    for (const entry of flat) {
      const row = rows.get(entry.layer.id) ?? makeRow(entry.layer.id);
      row.update(entry);
      const next = prev ? prev.nextSibling : list.firstChild;
      if (next !== row.el) list.insertBefore(row.el, next);
      prev = row.el;
    }
    if (app.scrollToLayer !== doc.layerId) {
      app.scrollToLayer = doc.layerId;
      rows.get(doc.layerId)?.el.scrollIntoView({ block: 'nearest' });
    }
  };

  const bars = [
    h('div.layer-top', blend.el, opacity.el),
    h('div.layer-tools', toggles.map((t) => t.b), h('span.space'), labelButton),
    h('div.layer-tools', ['layer-new', 'layer-folder', 'layer-duplicate', 'layer-transfer', 'layer-merge-down'].map((id) => commandButton(app, id)), h('span.space'), commandButton(app, 'layer-delete')),
  ];
  needsDoc(app, ...bars);
  const el = h('div.column-palette.layers', bars, list);
  const redraw = whenShown(el, draw);
  for (const type of ['docs', 'state', 'active', 'frame', 'play']) app.on(type, redraw);
  app.renameLayer = (id = app.doc?.layerId) => {
    app.layout.show('layers');
    draw();
    rename(id);
  };
  return { id: 'layers', title: '레이어', icon: 'layers', el, menu: contextItems };
}
