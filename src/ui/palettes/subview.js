// 서브 뷰 팔레트: 참고 그림을 띄워 두고 색을 뽑아 쓴다.

import { fitCanvas, h, iconButton, setOn, whenShown } from '../dom.js';
import { fitBox } from '../thumbs.js';
import { pack } from '../../core/color.js';
import { clamp } from '../../core/util.js';

export function subviewPalette(app) {
  const canvas = h('canvas', { role: 'img', 'aria-label': '참고 그림' });
  const empty = h('p.empty', '참고할 그림을 열거나 여기로 끌어다 놓으세요. 그림을 클릭하면 색을 가져옵니다.');
  const area = h('div.nav-area.subview', canvas, empty);
  const images = [];
  let at = -1;
  let zoom = 1;
  let pan = [0, 0];
  let picking = true;
  let box = null;

  const draw = () => {
    const w = area.clientWidth;
    const ht = area.clientHeight;
    if (!w || !ht) return;
    const dpr = fitCanvas(canvas, w, ht);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    const img = images[at];
    empty.style.display = img ? 'none' : '';
    if (!img) return;
    const f = fitBox(img.width, img.height, w, ht);
    const k = f.k * zoom;
    box = { x: w / 2 - (img.width * k) / 2 + pan[0], y: ht / 2 - (img.height * k) / 2 + pan[1], k };
    g.imageSmoothingEnabled = k * dpr < 1;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, box.x, box.y, img.width * k, img.height * k);
  };
  const redraw = whenShown(area, draw);

  const add = async (blob) => {
    try {
      const bmp = await createImageBitmap(blob);
      const c = h('canvas', { width: bmp.width, height: bmp.height });
      c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
      images.push(c);
      at = images.length - 1;
      zoom = 1;
      pan = [0, 0];
      redraw();
    } catch {
      app.toast('열 수 없는 그림 파일입니다.', 'error');
    }
  };

  const pick = (e) => {
    const img = images[at];
    if (!img || !box) return;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - box.x) / box.k);
    const y = Math.floor((e.clientY - r.top - box.y) / box.k);
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const [cr, cg, cb, ca] = img.getContext('2d').getImageData(x, y, 1, 1).data;
    if (ca) app.setColor(pack(cr, cg, cb));
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (!images[at]) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const panning = !picking || e.button !== 0;
    let last = [e.clientX, e.clientY];
    if (!panning) pick(e);
    const move = (ev) => {
      if (panning) {
        pan = [pan[0] + ev.clientX - last[0], pan[1] + ev.clientY - last[1]];
        last = [ev.clientX, ev.clientY];
        redraw();
      } else pick(ev);
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  area.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!images[at] || !box) return;
    const r = canvas.getBoundingClientRect();
    const next = clamp(zoom * (e.deltaY < 0 ? 1.25 : 0.8), 0.2, 40);
    const mx = e.clientX - r.left - area.clientWidth / 2 - pan[0];
    const my = e.clientY - r.top - area.clientHeight / 2 - pan[1];
    pan = [pan[0] + mx * (1 - next / zoom), pan[1] + my * (1 - next / zoom)];
    zoom = next;
    redraw();
  }, { passive: false });
  area.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  area.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    for (const f of e.dataTransfer.files) if (f.type.startsWith('image/')) add(f);
  });

  const go = (d) => {
    if (!images.length) return;
    at = (at + d + images.length) % images.length;
    zoom = 1;
    pan = [0, 0];
    redraw();
  };
  const pickButton = iconButton('picker', '클릭해서 색 가져오기 (끄면 끌어서 이동)', () => {
    picking = !picking;
    setOn(pickButton, picking);
    canvas.style.cursor = picking ? 'crosshair' : 'grab';
  });
  setOn(pickButton, true);
  canvas.style.cursor = 'crosshair';

  const bar = h(
    'div.nav-row',
    iconButton('open', '참고 그림 열기', async () => {
      for (const f of (await app.run('pick-images')) ?? []) await add(f);
    }),
    iconButton('image', '지금 그림을 참고 그림으로 등록', () => {
      if (!app.doc) return;
      const src = app.view.source();
      const c = h('canvas', { width: src.width, height: src.height });
      c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0);
      images.push(c);
      at = images.length - 1;
      redraw();
    }),
    pickButton,
    h('span.space'),
    iconButton('left', '이전 그림', () => go(-1)),
    iconButton('right', '다음 그림', () => go(1)),
    iconButton('fit', '칸에 맞추기', () => go(0)),
    iconButton('trash', '이 참고 그림 닫기', () => {
      if (at < 0) return;
      images.splice(at, 1);
      at = Math.min(at, images.length - 1);
      redraw();
    }),
  );
  return { id: 'subview', title: '서브 뷰', icon: 'subview', el: h('div.column-palette', area, bar), add };
}
