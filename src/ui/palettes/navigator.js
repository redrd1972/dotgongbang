// 내비게이터 팔레트

import { dragHandle, fitCanvas, h, iconButton, needsDoc, numberInput, setOn, slider, whenShown } from '../dom.js';
import { drawChecker, fitBox } from '../thumbs.js';

const MIN = Math.log2(0.0625);
const MAX = Math.log2(128);
/** 확대율 ↔ 슬라이더 위치(0–100) */
export const zoomToPos = (z) => ((Math.log2(z) - MIN) / (MAX - MIN)) * 100;
export const posToZoom = (p) => 2 ** (MIN + (p / 100) * (MAX - MIN));

export function navigatorPalette(app) {
  const { view } = app;
  const canvas = h('canvas', { role: 'img', 'aria-label': '전체 그림' });
  const area = h('div.nav-area', canvas);
  let box = null;

  const draw = () => {
    const w = area.clientWidth;
    const ht = area.clientHeight;
    if (!w || !ht) return;
    const dpr = fitCanvas(canvas, w, ht);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    const { doc } = app;
    if (!doc) return;
    const src = view.source();
    box = fitBox(src.width, src.height, w - 8, ht - 8);
    box.x += 4;
    box.y += 4;
    drawChecker(g, box.x, box.y, box.w, box.h);
    g.imageSmoothingEnabled = box.k < 1;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, box.x, box.y, box.w, box.h);
    const { width, height } = view.size;
    const pts = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => {
      const [dx, dy] = view.toDoc(x, y);
      return [box.x + dx * box.k, box.y + dy * box.k];
    });
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.lineWidth = 2;
    g.strokeStyle = '#e5484d';
    g.stroke();
  };

  const go = (e) => {
    if (!box || !app.doc) return;
    const r = canvas.getBoundingClientRect();
    view.centerOn((e.clientX - r.left - box.x) / box.k, (e.clientY - r.top - box.y) / box.k);
  };
  dragHandle(canvas, { start: go, move: go });
  area.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (app.doc) view.zoomStep(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  const zoom = slider({ label: '확대율', value: 50, min: 0, max: 100, step: 0.5, number: false, onInput: (p) => app.doc && view.setZoom(posToZoom(p)) });
  const percent = numberInput({ value: 100, min: 6, max: 12800, width: 42, label: '확대율(%)', onChange: (v) => app.doc && view.setZoom(v / 100) });
  const rot = slider({ label: '회전', value: 0, min: -180, max: 180, number: false, onInput: (v) => app.doc && view.setRotation(v) });
  const angle = numberInput({ value: 0, min: -180, max: 180, width: 42, label: '회전 각도', onChange: (v) => app.doc && view.setRotation(v) });
  const flipX = iconButton('flip-h', '좌우 반전해서 보기', () => app.doc && view.flipView('x'));
  const flipY = iconButton('flip-v', '상하 반전해서 보기', () => app.doc && view.flipView('y'));

  const sync = () => {
    const v = app.doc?.view;
    if (!v?.zoom) return;
    zoom.set(zoomToPos(v.zoom));
    percent.set(v.zoom * 100);
    rot.set(v.rot);
    angle.set(v.rot);
    setOn(flipX, v.flipX);
    setOn(flipY, v.flipY);
  };

  const redraw = whenShown(area, draw);
  for (const type of ['docs', 'state', 'pixels', 'frame', 'active', 'play', 'view', 'settings']) app.on(type, redraw);
  app.on('view', sync);

  const bars = [
    h('div.nav-row', iconButton('minus', '축소', () => app.doc && view.zoomStep(-1)), zoom.el, iconButton('plus', '확대', () => app.doc && view.zoomStep(1)), percent.el, iconButton('actual', '픽셀 등배 (100%)', () => app.doc && view.setZoom(1)), iconButton('fit', '화면에 맞추기', () => app.doc && view.fit())),
    h('div.nav-row', iconButton('undo', '왼쪽으로 회전', () => app.doc && view.setRotation(app.doc.view.rot - 15)), rot.el, iconButton('redo', '오른쪽으로 회전', () => app.doc && view.setRotation(app.doc.view.rot + 15)), angle.el, flipX, flipY, iconButton('reset', '회전과 반전 되돌리기', () => app.doc && view.resetView())),
  ];
  needsDoc(app, ...bars);
  const el = h('div.column-palette.navigator', area, bars);
  return { id: 'navigator', title: '내비게이터', icon: 'navigator', el };
}
