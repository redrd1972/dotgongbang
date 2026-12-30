// 미리보기 팔레트: 그리는 동안에도 애니메이션을 따로 재생한다.

import { fitCanvas, h, iconButton, select, setOn, whenShown } from '../dom.js';
import { drawChecker } from '../thumbs.js';
import { loadSetting, saveSetting } from '../../core/store.js';

export function previewPalette(app) {
  const o = { zoom: 'fit', tile: false, play: true, ...loadSetting('preview', {}) };
  const canvas = h('canvas', { role: 'img', 'aria-label': '애니메이션 미리보기' });
  const area = h('div.nav-area', canvas);
  let frame = 0;
  let step = 1;
  let timer = 0;

  const range = () => app.playRange();

  const draw = () => {
    const { doc } = app;
    const w = area.clientWidth;
    const ht = area.clientHeight;
    if (!w || !ht) return;
    const dpr = fitCanvas(canvas, w, ht);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    if (!doc) return;
    const { state } = doc;
    const live = o.play && state.frames.length > 1;
    const f = live ? Math.min(frame, state.frames.length - 1) : doc.visibleFrame;
    const src = f === doc.frame && !doc.playing ? app.view.source() : app.view.cache.get(state, f);
    const n = o.tile ? 3 : 1;
    const fit = Math.min((w - 8) / (state.w * n), (ht - 8) / (state.h * n));
    const k = o.zoom === 'fit' ? (fit >= 1 ? Math.floor(fit) : fit) : Number(o.zoom) / dpr;
    const dw = state.w * k;
    const dh = state.h * k;
    const x = Math.round((w - dw * n) / 2);
    const y = Math.round((ht - dh * n) / 2);
    drawChecker(g, x, y, dw * n, dh * n);
    g.imageSmoothingEnabled = k * dpr < 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) g.drawImage(src, x + i * dw, y + j * dh, dw, dh);
  };
  const redraw = whenShown(area, draw);

  const tick = () => {
    clearTimeout(timer);
    const { doc } = app;
    // 보이지 않을 때는 멈춰 있다가, 다시 보이면 이어서 돈다.
    if (!o.play || !doc || doc.state.frames.length < 2 || !area.isConnected) {
      timer = setTimeout(tick, 400);
      return;
    }
    const { from, to, dir } = range();
    if (frame < from || frame > to) {
      frame = dir === 'reverse' ? to : from;
      step = 1;
    } else if (dir === 'pingpong') {
      if (frame + step > to || frame + step < from) step = -step;
      frame = Math.min(to, Math.max(from, frame + step));
    } else if (dir === 'reverse') frame = frame <= from ? to : frame - 1;
    else frame = frame >= to ? from : frame + 1;
    draw();
    timer = setTimeout(tick, doc.state.frames[frame]?.ms ?? 100);
  };

  const save = () => {
    saveSetting('preview', o);
    setOn(playButton, o.play);
    setOn(tileButton, o.tile);
    redraw();
    tick();
  };
  const playButton = iconButton('play', '미리보기 재생', () => {
    o.play = !o.play;
    save();
  });
  const tileButton = iconButton('tile', '이어 붙여 보기 (타일 확인)', () => {
    o.tile = !o.tile;
    save();
  });
  const zoom = select({
    label: '미리보기 배율',
    value: o.zoom,
    options: [{ id: 'fit', name: '맞춤' }, ...[1, 2, 3, 4, 6, 8].map((n) => ({ id: String(n), name: `${n}배` }))],
    onChange: (v) => {
      o.zoom = v;
      save();
    },
  });

  for (const type of ['docs', 'state', 'pixels', 'frame', 'play']) app.on(type, redraw);
  setTimeout(save, 0);
  return {
    id: 'preview',
    title: '미리보기',
    icon: 'film',
    el: h('div.column-palette', area, h('div.nav-row', playButton, tileButton, h('span.space'), zoom.el)),
  };
}
