// 타임라인 팔레트: 가로는 프레임, 세로는 레이어. 이어진 같은 셀은 한 막대로 보인다.

import { commandButton, fitCanvas, h, iconButton, needsDoc, numberInput, setOn, wheelSideways, whenShown } from '../dom.js';
import { openMenu } from '../menu.js';
import { labelColor } from '../labels.js';
import { drawCel, drawChecker, fitBox } from '../thumbs.js';
import { tagDialog } from '../dialogs/tag.js';
import { flattenLayers, updateLayer } from '../../core/state.js';
import { moveCel, moveFrames, setFps, setFrameDuration } from '../../core/ops.js';
import { loadSetting, saveSetting } from '../../core/store.js';
import { clamp } from '../../core/util.js';

const RULER = 22;
const TAG_H = 18;

export function timelinePalette(app) {
  const o = { cell: 26, row: 24, names: 168, ...loadSetting('timeline', {}) };
  const names = h('canvas.names');
  const grid = h('canvas.grid');
  const spacer = h('div.spacer');
  const scroll = h('div.tl-scroll', { tabIndex: -1 }, grid, spacer);
  const split = h('div.tl-split');
  const body = h('div.tl-body', names, split, scroll);
  let drag = null;
  let hover = null;

  const rows = () => flattenLayers(app.doc.state.layers, true).filter((e) => e.layer.type !== 'paper');
  const head = () => RULER + (app.doc.state.tags.length ? TAG_H * tagLanes().count : 0);

  /** 겹치는 태그는 줄을 나눠 그린다. */
  function tagLanes() {
    const ends = [];
    const lane = new Map();
    for (const t of [...app.doc.state.tags].sort((a, b) => a.from - b.from || b.to - a.to)) {
      let i = ends.findIndex((e) => e < t.from);
      if (i < 0) i = ends.length;
      ends[i] = t.to;
      lane.set(t.id, i);
    }
    return { count: ends.length, lane };
  }

  // ── 그리기 ───────────────────────────────────────────────────

  const css = (name) => getComputedStyle(body).getPropertyValue(name).trim();

  const draw = () => {
    const { doc } = app;
    const ht = body.clientHeight;
    const nameW = Math.min(o.names, body.clientWidth - 80);
    if (!doc) {
      for (const c of [names, grid]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
      spacer.style.width = spacer.style.height = '0';
      count.textContent = '';
      setOn(playButton, false);
      return;
    }
    if (ht < 10 || nameW < 20) return;
    const { state } = doc;
    const list = rows();
    const top = head();
    spacer.style.width = `${state.frames.length * o.cell + 60}px`;
    spacer.style.height = `${top + list.length * o.row + 8}px`;
    const w = scroll.clientWidth;
    const gh = scroll.clientHeight;
    const colors = {
      bg: css('--panel'), head: css('--header'), line: css('--line'), soft: css('--line-soft'), text: css('--text'), dim: css('--text-dim'),
      sel: css('--selection'), accent: css('--accent'), cel: css('--cel'), celLine: css('--cel-line'), alt: css('--raised'),
    };
    drawNames(list, nameW, gh, top, colors);
    drawGrid(list, w, gh, top, colors);
    fps.set(state.fps);
    count.textContent = `${doc.visibleFrame + 1} / ${state.frames.length}`;
    const { from, to } = doc.frameRange;
    ms.set(state.frames[from].ms);
    ms.el.title = from === to ? '현재 프레임의 길이(ms)' : `${from + 1}–${to + 1}번 프레임의 길이(ms)`;
    setOn(playButton, doc.playing);
    setOn(loopButton, app.settings.loop);
    setOn(onionButton, app.settings.onion);
  };

  const context = (canvas, w, ht) => {
    const dpr = fitCanvas(canvas, w, ht);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = '11px "Malgun Gothic", "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    return g;
  };

  const drawNames = (list, w, ht, top, c) => {
    const g = context(names, w, ht);
    const { doc } = app;
    g.fillStyle = c.bg;
    g.fillRect(0, 0, w, ht);
    const y0 = top - scroll.scrollTop;
    list.forEach(({ layer, depth }, i) => {
      const y = y0 + i * o.row;
      if (y + o.row < top || y > ht) return;
      if (doc.layerId === layer.id || doc.picked.has(layer.id)) {
        g.fillStyle = c.sel;
        g.globalAlpha = doc.layerId === layer.id ? 1 : 0.55;
        g.fillRect(0, y, w, o.row);
        g.globalAlpha = 1;
      }
      const label = labelColor(layer.label);
      if (label) {
        g.fillStyle = label;
        g.fillRect(0, y, 4, o.row);
      }
      g.fillStyle = layer.visible ? c.text : c.dim;
      drawEye(g, 15, y + o.row / 2, layer.visible);
      const x = 28 + depth * 12;
      if (layer.type === 'folder') {
        g.beginPath();
        const m = y + o.row / 2;
        if (layer.open) {
          g.moveTo(x, m - 3);
          g.lineTo(x + 8, m - 3);
          g.lineTo(x + 4, m + 3);
        } else {
          g.moveTo(x + 2, m - 4);
          g.lineTo(x + 7, m);
          g.lineTo(x + 2, m + 4);
        }
        g.fill();
      }
      g.save();
      g.beginPath();
      g.rect(0, y, w - 4, o.row);
      g.clip();
      g.globalAlpha = layer.visible ? 1 : 0.6;
      g.fillText(layer.name, x + (layer.type === 'folder' ? 13 : 0), y + o.row / 2 + 0.5);
      g.restore();
      g.fillStyle = c.line;
      g.fillRect(0, y + o.row - 1, w, 1);
    });
    g.fillStyle = c.head;
    g.fillRect(0, 0, w, top);
    g.fillStyle = c.dim;
    g.fillText('프레임', 10, RULER / 2 + 0.5);
    g.fillStyle = c.line;
    g.fillRect(0, top - 1, w, 1);
  };

  const drawEye = (g, x, y, on) => {
    g.save();
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 1.2;
    if (on) {
      g.beginPath();
      g.ellipse(x, y, 5.5, 3.4, 0, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(x, y, 1.7, 0, Math.PI * 2);
      g.fill();
    } else {
      g.beginPath();
      g.moveTo(x - 4, y);
      g.lineTo(x + 4, y);
      g.stroke();
    }
    g.restore();
  };

  const drawGrid = (list, w, ht, top, c) => {
    const g = context(grid, w, ht);
    const { doc } = app;
    const { state } = doc;
    const n = state.frames.length;
    const { cell, row } = o;
    const sx = scroll.scrollLeft;
    const y0 = top - scroll.scrollTop;
    const first = Math.max(0, Math.floor(sx / cell));
    const last = Math.min(n - 1, Math.ceil((sx + w) / cell));
    const cur = doc.visibleFrame;

    g.fillStyle = c.bg;
    g.fillRect(0, 0, w, ht);
    if (doc.range) {
      g.fillStyle = c.sel;
      g.globalAlpha = 0.45;
      g.fillRect(doc.range.from * cell - sx, top, (doc.range.to - doc.range.from + 1) * cell, ht);
      g.globalAlpha = 1;
    }

    list.forEach(({ layer }, i) => {
      const y = y0 + i * row;
      if (y + row < top || y > ht) return;
      if (doc.layerId === layer.id) {
        g.fillStyle = c.sel;
        g.globalAlpha = 0.35;
        g.fillRect(0, y, w, row);
        g.globalAlpha = 1;
      }
      g.fillStyle = c.line;
      g.fillRect(0, y + row - 1, w, 1);
      if (layer.type === 'folder') {
        g.fillStyle = c.soft;
        g.fillRect(-sx, y + row / 2 - 1.5, n * cell, 3);
        return;
      }
      if (layer.fixed) {
        bar(g, c, layer, layer.cels[0], -sx, y, n * cell, true);
        return;
      }
      for (let f = first; f <= last; ) {
        const cel = layer.cels[f];
        let start = f;
        let end = f;
        if (cel) {
          while (start > 0 && layer.cels[start - 1] === cel) start--;
          while (end < n - 1 && layer.cels[end + 1] === cel) end++;
          bar(g, c, layer, cel, start * cell - sx, y, (end - start + 1) * cell, false);
        }
        f = end + 1;
      }
    });

    // 프레임 사이 세로줄
    g.fillStyle = c.soft;
    for (let f = first; f <= last + 1; f++) g.fillRect(Math.round(f * cell - sx) - 1, top, 1, Math.max(0, Math.min(ht, y0 + list.length * row) - top));

    if (drag?.kind === 'cel' && drag.to) {
      g.strokeStyle = c.accent;
      g.lineWidth = 2;
      g.strokeRect(drag.to.frame * cell - sx + 1, y0 + drag.to.row * row + 1, cell - 2, row - 2);
    }

    // 눈금
    g.fillStyle = c.head;
    g.fillRect(0, 0, w, top);
    if (doc.range) {
      g.fillStyle = c.sel;
      g.fillRect(doc.range.from * cell - sx, 0, (doc.range.to - doc.range.from + 1) * cell, RULER);
    }
    const every = cell >= 24 ? 1 : cell >= 14 ? 2 : 5;
    g.textAlign = 'center';
    for (let f = first; f <= last; f++) {
      const x = f * cell - sx;
      if (f === cur) {
        g.fillStyle = '#d9484d';
        g.fillRect(x, 0, cell, RULER);
        g.fillStyle = '#fff';
        g.fillText(String(f + 1), x + cell / 2, RULER / 2 + 0.5);
      } else {
        g.fillStyle = c.line;
        g.fillRect(Math.round(x + cell) - 1, RULER - 7, 1, 7);
        if ((f + 1) % every === 0 || f === 0) {
          g.fillStyle = c.dim;
          g.fillText(String(f + 1), x + cell / 2, RULER / 2 + 0.5);
        }
      }
    }
    const { lane } = tagLanes();
    g.textAlign = 'left';
    for (const t of state.tags) {
      const x = t.from * cell - sx;
      const tw = (t.to - t.from + 1) * cell;
      const y = RULER + lane.get(t.id) * TAG_H;
      g.fillStyle = t.color;
      g.beginPath();
      g.roundRect(x + 1, y + 1, tw - 3, TAG_H - 3, 3);
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = '#fff';
      const mark = t.dir === 'reverse' ? '◀ ' : t.dir === 'pingpong' ? '◆ ' : '';
      g.textBaseline = 'alphabetic';
      g.fillText(mark + t.name, Math.max(x + 6, 4), y + 12.5);
      g.restore();
    }
    g.fillStyle = c.line;
    g.fillRect(0, top - 1, w, 1);

    // 현재 프레임을 가리키는 붉은 선
    const cx = cur * cell - sx;
    g.fillStyle = '#d9484d';
    g.fillRect(Math.round(cx), RULER, 1.5, ht);
    g.fillRect(Math.round(cx + cell) - 1.5, RULER, 1.5, ht);

    if (drag?.kind === 'frames' && drag.dest !== null) {
      g.fillStyle = c.accent;
      g.fillRect(drag.dest * cell - sx - 1.5, 0, 3, ht);
    }
    if (hover && !drag && hover.frame !== null && hover.frame !== cur && hover.area === 'ruler') {
      g.fillStyle = c.text;
      g.globalAlpha = 0.12;
      g.fillRect(hover.frame * cell - sx, 0, cell, RULER);
      g.globalAlpha = 1;
    }
  };

  /** 셀 막대 하나. 첫 칸에 작은 그림을 넣는다. */
  const bar = (g, c, layer, cel, x, y, w, fixed) => {
    const { state } = app.doc;
    const ht = o.row - 4;
    g.beginPath();
    g.roundRect(x + 1.5, y + 1.5, w - 4, ht, 3);
    g.globalAlpha = layer.visible ? 1 : 0.5;
    if (cel?.w || fixed) {
      g.fillStyle = labelColor(layer.label) ?? c.cel;
      g.fill();
    }
    g.lineWidth = 1;
    g.strokeStyle = c.celLine;
    g.stroke();
    if (cel?.w && app.settings.timelineThumbs && o.cell >= 18) {
      const size = Math.min(o.cell - 6, ht - 3);
      // 고정 레이어와 긴 막대는 화면 왼쪽 끝에 그림을 붙여 언제나 보이게 한다.
      const left = clamp(3, x + 3, x + w - size - 4);
      const box = fitBox(state.w, state.h, size, size);
      box.x += left;
      box.y += y + 3;
      drawChecker(g, box.x, box.y, box.w, box.h, 4);
      drawCel(g, cel, state.w, state.h, box);
    }
    g.globalAlpha = 1;
  };

  const redraw = whenShown(body, draw);
  scroll.addEventListener('scroll', () => redraw());

  // ── 조작 ─────────────────────────────────────────────────────

  const locate = (e) => {
    const r = grid.getBoundingClientRect();
    const x = e.clientX - r.left + scroll.scrollLeft;
    const y = e.clientY - r.top;
    const n = app.doc.state.frames.length;
    const f = Math.floor(x / o.cell);
    const frame = clamp(f, 0, n - 1);
    const beyond = f >= n;
    if (y < RULER) return { area: 'ruler', frame, beyond, x };
    if (y < head()) {
      const { lane } = tagLanes();
      const l = Math.floor((y - RULER) / TAG_H);
      const tag = app.doc.state.tags.find((t) => lane.get(t.id) === l && f >= t.from && f <= t.to);
      return { area: 'tags', frame, tag, x };
    }
    const row = Math.floor((y - head() + scroll.scrollTop) / o.row);
    const entry = rows()[row] ?? null;
    return { area: 'cells', frame, beyond, row, layer: entry?.layer ?? null, x };
  };

  const editTag = async (tag) => {
    const { doc } = app;
    const out = await tagDialog(doc, tag);
    if (!out) return;
    const tags = out === 'delete' ? doc.state.tags.filter((t) => t.id !== tag.id) : doc.state.tags.map((t) => (t.id === tag.id ? out : t));
    doc.commit(out === 'delete' ? '태그 삭제' : '태그 편집', { ...doc.state, tags });
  };

  grid.addEventListener('pointerdown', (e) => {
    if (!app.doc || e.button !== 0) return;
    e.preventDefault();
    app.stop();
    app.finishSession();
    const { doc } = app;
    const at = locate(e);
    hover = null;
    grid.setPointerCapture(e.pointerId);
    if (at.area === 'tags') {
      if (at.tag) {
        doc.selectFrame(at.tag.from);
        doc.selectFrame(at.tag.to, { extend: true });
      }
      return;
    }
    if (at.area === 'cells' && at.layer) doc.selectLayer(at.layer.id, { add: e.ctrlKey || e.metaKey });
    if (at.area === 'ruler' && doc.range && at.frame >= doc.range.from && at.frame <= doc.range.to && !e.shiftKey) {
      drag = { kind: 'frames', from: doc.range.from, to: doc.range.to, x: e.clientX, dest: null, frame: at.frame };
      return;
    }
    const cel = at.area === 'cells' && at.layer?.type === 'raster' && !at.layer.fixed ? at.layer.cels[at.frame] : null;
    const inRange = doc.range && at.frame >= doc.range.from && at.frame <= doc.range.to;
    if (!(inRange && !e.shiftKey && cel)) doc.selectFrame(at.frame, { extend: e.shiftKey });
    drag = cel && !e.shiftKey ? { kind: 'cel', layer: at.layer.id, frame: at.frame, x: e.clientX, y: e.clientY, to: null } : { kind: at.area === 'ruler' ? 'scrub' : 'range', start: at.frame };
  });

  grid.addEventListener('pointermove', (e) => {
    if (!app.doc) return;
    const at = locate(e);
    if (!drag) {
      const next = `${at.area}/${at.frame}`;
      if (hover?.key !== next) {
        hover = { ...at, key: next };
        redraw();
      }
      return;
    }
    const edge = grid.getBoundingClientRect();
    if (e.clientX > edge.right - 14) scroll.scrollLeft += o.cell / 2;
    if (e.clientX < edge.left + 14) scroll.scrollLeft -= o.cell / 2;
    const { doc } = app;
    if (drag.kind === 'scrub') doc.selectFrame(at.frame, { extend: e.shiftKey });
    else if (drag.kind === 'range') {
      if (at.frame !== drag.start || doc.range) doc.selectFrame(at.frame, { extend: true });
    } else if (drag.kind === 'cel') {
      if (!drag.to && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.to = at.area === 'cells' && at.layer?.type === 'raster' && !at.layer.fixed ? { row: at.row, layer: at.layer.id, frame: at.frame } : drag.to;
      app.setHint(e.ctrlKey ? '셀 복사' : '셀 이동 (Ctrl: 복사)');
    } else if (drag.kind === 'frames') {
      if (drag.dest === null && Math.abs(e.clientX - drag.x) < 6) return;
      drag.dest = clamp(Math.round(at.x / o.cell), 0, doc.state.frames.length);
    }
    redraw();
  });

  const finish = (e) => {
    const d = drag;
    drag = null;
    if (!d || !app.doc) return;
    app.setHint('');
    const { doc } = app;
    if (e.type === 'pointerup') {
      if (d.kind === 'cel' && d.to) {
        const next = moveCel(doc.state, d.layer, d.frame, d.to.layer, d.to.frame, e.ctrlKey || e.metaKey);
        if (next) doc.commit(e.ctrlKey ? '셀 복사' : '셀 이동', next, { layerId: d.to.layer, frame: d.to.frame });
      }
      if (d.kind === 'frames') {
        if (d.dest === null) doc.selectFrame(d.frame);
        else {
          const moved = moveFrames(doc.state, d.from, d.to, d.dest);
          if (moved) {
            doc.commit('프레임 이동', moved.state, { frame: moved.at });
            doc.selectFrame(moved.at);
            if (d.to > d.from) doc.selectFrame(moved.at + d.to - d.from, { extend: true });
          }
        }
      }
    }
    redraw();
  };
  grid.addEventListener('pointerup', finish);
  grid.addEventListener('pointercancel', finish);
  grid.addEventListener('pointerleave', () => {
    hover = null;
    redraw();
  });
  grid.addEventListener('dblclick', (e) => {
    if (!app.doc) return;
    const at = locate(e);
    if (at.area === 'tags' && at.tag) editTag(at.tag);
    else if (at.area === 'ruler') app.run('frame-duration');
    else if (at.area === 'cells' && at.beyond) app.run('frame-new');
  });

  const frameItems = () => ['frame-new', 'frame-empty', 'frame-link', 'frame-duplicate', 'frame-delete', null, 'frame-duration', 'frame-reverse', 'tag-new'].map((id) => id && app.menuItem(id));
  grid.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const { doc } = app;
    if (!doc) return;
    const at = locate(e);
    const inRange = doc.range && at.frame >= doc.range.from && at.frame <= doc.range.to;
    if (!inRange) doc.selectFrame(at.frame);
    if (at.layer && !doc.picked.has(at.layer.id)) doc.selectLayer(at.layer.id);
    const items =
      at.area === 'tags' && at.tag
        ? [
            { label: '태그 편집…', icon: 'tag', run: () => editTag(at.tag) },
            { label: '태그 삭제', icon: 'trash', run: () => doc.commit('태그 삭제', { ...doc.state, tags: doc.state.tags.filter((t) => t.id !== at.tag.id) }) },
          ]
        : at.area === 'cells'
          ? [...['cel-link', 'cel-unlink', 'cel-clear', 'layer-fixed'].map((id) => app.menuItem(id)), null, ...frameItems()]
          : frameItems();
    openMenu(items, { x: e.clientX, y: e.clientY });
  });

  names.addEventListener('pointerdown', (e) => {
    if (!app.doc || e.button !== 0) return;
    e.preventDefault();
    const { doc } = app;
    const r = names.getBoundingClientRect();
    const y = e.clientY - r.top;
    if (y < head()) return;
    const entry = rows()[Math.floor((y - head() + scroll.scrollTop) / o.row)];
    if (!entry) return;
    const { layer, depth } = entry;
    const x = e.clientX - r.left;
    if (x < 25) doc.commit('레이어 표시/숨기기', updateLayer(doc.state, layer.id, { visible: !layer.visible }), { key: `eye-${layer.id}`, picked: doc.picked });
    else if (layer.type === 'folder' && x < 41 + depth * 12) doc.replace(updateLayer(doc.state, layer.id, { open: !layer.open }));
    else doc.selectLayer(layer.id, { add: e.ctrlKey || e.metaKey, range: e.shiftKey });
  });
  names.addEventListener('dblclick', (e) => {
    if (e.offsetX >= 25 && e.offsetY > head()) app.renameLayer();
  });
  names.addEventListener('wheel', (e) => {
    scroll.scrollTop += e.deltaY;
  }, { passive: true });

  scroll.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setCell(o.cell + (e.deltaY < 0 ? 4 : -4));
  }, { passive: false });
  const setCell = (v) => {
    o.cell = clamp(v, 10, 72);
    // 칸이 넓어지면 그림도 함께 크게 보이도록 줄 높이를 키운다.
    o.row = o.cell <= 26 ? 24 : Math.min(56, o.cell);
    saveSetting('timeline', o);
    redraw();
  };

  split.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    split.setPointerCapture(e.pointerId);
    const x = e.clientX;
    const w = o.names;
    const move = (ev) => {
      o.names = clamp(w + ev.clientX - x, 70, 400);
      redraw();
    };
    const up = () => {
      split.removeEventListener('pointermove', move);
      split.removeEventListener('pointerup', up);
      saveSetting('timeline', o);
    };
    split.addEventListener('pointermove', move);
    split.addEventListener('pointerup', up);
  });

  // ── 위쪽 단추 ────────────────────────────────────────────────

  const button = (id) => commandButton(app, id);
  const playButton = button('play');
  const loopButton = button('loop');
  const onionButton = button('onion');
  const count = h('span.count');
  const fps = numberInput({ value: 12, min: 1, max: 60, width: 30, label: '프레임 레이트', onChange: (v) => app.doc && v !== app.doc.state.fps && app.doc.commit('프레임 레이트 변경', setFps(app.doc.state, v)) });
  const ms = numberInput({
    value: 83, min: 10, max: 60000, step: 10, width: 42, label: '프레임 길이(ms)',
    onChange: (v) => {
      const { doc } = app;
      if (!doc) return;
      const { from, to } = doc.frameRange;
      if (doc.state.frames.slice(from, to + 1).some((f) => f.ms !== v)) doc.commit('프레임 길이 변경', setFrameDuration(doc.state, from, to, v));
    },
  });
  const bar2 = h(
    'div.tl-bar',
    ['frame-new', 'frame-empty', 'frame-link', 'frame-duplicate', 'frame-delete'].map(button),
    h('span.bar'),
    ['frame-first', 'frame-prev'].map(button),
    playButton,
    ['frame-next', 'frame-last'].map(button),
    loopButton,
    h('span.bar'),
    onionButton,
    iconButton('gear', '어니언 스킨 설정', () => app.run('onion-settings')),
    h('span.bar'),
    ['cel-link', 'cel-unlink', 'tag-new'].map(button),
    h('span.space'),
    count,
    h('label.unit', { title: '1초에 보여 줄 프레임 수. 바꾸면 모든 프레임의 길이가 같아집니다.' }, fps.el, 'fps'),
    h('label.unit', ms.el, 'ms'),
    iconButton('zoom-out', '칸 좁게', () => setCell(o.cell - 6)),
    iconButton('zoom-in', '칸 넓게', () => setCell(o.cell + 6)),
  );

  needsDoc(app, bar2);
  wheelSideways(bar2);

  // 재생하거나 프레임을 옮기면 현재 칸이 보이도록 따라간다.
  const follow = () => {
    const { doc } = app;
    if (doc && !drag) {
      const x = doc.visibleFrame * o.cell;
      if (x < scroll.scrollLeft) scroll.scrollLeft = x;
      else if (x + o.cell > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = x + o.cell - scroll.clientWidth + 20;
    }
    redraw();
  };
  for (const type of ['docs', 'state', 'active', 'settings']) app.on(type, redraw);
  for (const type of ['frame', 'play']) app.on(type, follow);

  return {
    id: 'timeline',
    title: '타임라인',
    icon: 'film',
    el: h('div.column-palette.timeline', bar2, body),
    menu: () => [...frameItems(), null, app.menuItem('frame-rate'), app.menuItem('onion-settings')],
  };
}
