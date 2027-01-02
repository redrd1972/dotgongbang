// 시작점: 명령·팔레트·화면을 조립한다.

import { App } from './app.js';
import { APP_NAME } from './name.js';
import { Doc } from './core/document.js';
import { createState } from './core/state.js';
import { clamp, lerp } from './core/util.js';
import { bindKeys, installCommands } from './commands/registry.js';
import { arrowKey, editCommands } from './commands/edit.js';
import { colorCommands } from './commands/color.js';
import { fileCommands } from './commands/file.js';
import { frameCommands } from './commands/frame.js';
import { layerCommands } from './commands/layer.js';
import { selectCommands } from './commands/select.js';
import { viewCommands } from './commands/view.js';
import { Autosave } from './io/autosave.js';
import { Fonts } from './io/fonts.js';
import { prepareSaving } from './io/platform.js';
import { CanvasView } from './ui/canvas-view.js';
import { commandBar, docTabs, launcher, statusBar, welcome } from './ui/chrome.js';
import { mountToasts } from './ui/dialog.js';
import { h } from './ui/dom.js';
import { Layout } from './ui/layout.js';
import { appMenu } from './ui/menus.js';
import { brushsizePalette } from './ui/palettes/brushsize.js';
import { colorsetPalette, recentPalette } from './ui/palettes/colorset.js';
import { historyPalette } from './ui/palettes/history.js';
import { layerpropPalette } from './ui/palettes/layerprop.js';
import { layersPalette } from './ui/palettes/layers.js';
import { mixPalette } from './ui/palettes/mix.js';
import { navigatorPalette } from './ui/palettes/navigator.js';
import { previewPalette } from './ui/palettes/preview.js';
import { slidersPalette } from './ui/palettes/sliders.js';
import { subtoolPalette } from './ui/palettes/subtool.js';
import { subviewPalette } from './ui/palettes/subview.js';
import { timelinePalette } from './ui/palettes/timeline.js';
import { toolpropPalette } from './ui/palettes/toolprop.js';
import { toolsPalette } from './ui/palettes/tools.js';
import { wheelPalette } from './ui/palettes/wheel.js';

const app = new App();

// ── 화면 색 ──────────────────────────────────────────────────────

function applyTheme() {
  const { theme, density } = app.settings;
  const dark = theme !== 'light';
  const t = clamp(density, 0, 100) / 100;
  const p = Math.round(dark ? lerp(92, 40, t) : lerp(246, 192, t));
  const gray = (v) => {
    const n = clamp(Math.round(v), 0, 255);
    return `rgb(${n} ${n} ${n})`;
  };
  const vars = dark
    ? { '--panel': gray(p), '--header': gray(p - 11), '--raised': gray(p + 13), '--input': gray(p - 16), '--line': gray(p - 27), '--line-soft': gray(p + 12), '--canvas-bg': gray(p - 19) }
    : { '--panel': gray(p), '--header': gray(p - 20), '--raised': gray(p + 14), '--input': gray(p + 22), '--line': gray(p - 58), '--line-soft': gray(p - 26), '--canvas-bg': gray(p - 66) };
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
applyTheme();
app.on('settings', applyTheme);

// ── 명령 ─────────────────────────────────────────────────────────

installCommands(app, [
  { name: '파일', list: fileCommands(app) },
  { name: '편집', list: editCommands(app) },
  { name: '애니메이션', list: frameCommands(app) },
  { name: '레이어', list: layerCommands(app) },
  { name: '선택 범위', list: selectCommands(app) },
  { name: '표시', list: viewCommands(app) },
  { name: '색과 필터', list: colorCommands(app) },
  {
    name: '그리기',
    list: [
      { id: 'swap-colors', label: '메인 · 서브 컬러 바꾸기', key: 'KeyX', global: true, session: 'keep', run: () => app.swapColors() },
      { id: 'clear-color', label: '투명색으로 바꾸기', key: 'KeyC', global: true, session: 'keep', run: () => app.setSlot(app.colors.slot === 'clear' ? app.colors.last : 'clear') },
      { id: 'size-up', label: '브러시 크기 키우기', key: 'BracketRight', repeat: true, global: true, session: 'keep', run: () => stepSize(1) },
      { id: 'size-down', label: '브러시 크기 줄이기', key: 'BracketLeft', repeat: true, global: true, session: 'keep', run: () => stepSize(-1) },
      ...[['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]].flatMap(([name, dx, dy]) => {
        const code = `Arrow${name[0].toUpperCase()}${name.slice(1)}`;
        const ko = { left: '왼쪽', right: '오른쪽', up: '위', down: '아래' }[name];
        return [
          { id: `arrow-${name}`, label: `${ko}으로`.replace('위으로', '위로').replace('아래으로', '아래로'), key: code, repeat: true, hidden: true, run: () => arrowKey(app, dx, dy, false) },
          { id: `arrow-${name}-far`, label: `${ko} 8px`, key: `Shift+${code}`, repeat: true, hidden: true, run: () => arrowKey(app, dx, dy, true) },
        ];
      }),
    ],
  },
]);

function stepSize(dir) {
  const { size } = app.params;
  if (size === undefined) return;
  const by = size < 10 || (size === 10 && dir < 0) ? 1 : size < 30 || (size === 30 && dir < 0) ? 2 : 5;
  app.setParam('size', clamp(size + dir * by, 1, 200));
}

// ── 화면 ─────────────────────────────────────────────────────────

app.fonts = new Fonts(app);
const view = new CanvasView(app);
const viewport = h('div.stage', view.el, launcher(app), welcome(app));
const palettes = Object.fromEntries(
  [
    toolsPalette, subtoolPalette, toolpropPalette, brushsizePalette, wheelPalette, slidersPalette, mixPalette, colorsetPalette, recentPalette,
    navigatorPalette, subviewPalette, previewPalette, layerpropPalette, layersPalette, historyPalette, timelinePalette,
  ].map((make) => {
    const p = make(app);
    return [p.id, p];
  }),
);
const center = h('main.center', docTabs(app), viewport, statusBar(app));
app.layout = new Layout(palettes, center);

const root = document.getElementById('app');
root.append(h('header.top', appMenu(app), commandBar(app)), app.layout.el);
app.layout.measure();
mountToasts(app, viewport);
bindKeys(app);
if (window.self !== window.top) {
  // 다른 페이지 안에서 열리면(웹 버전), 기본 동작을 막아 둔 캔버스나 단추를 눌러서는 자판 초점이 넘어오지 않는다.
  // 그러면 Ctrl+S 같은 키를 브라우저가 가져가므로 직접 가져온다. 펜은 뗄 때에야 허락되는 일이 있어 두 번 본다.
  for (const type of ['pointerdown', 'pointerup']) window.addEventListener(type, () => document.hasFocus() || window.focus(), true);
}
prepareSaving();

// 보조 도구와 도구 속성의 탭 이름은 배치가 만들어진 뒤에 채운다.
app.emit('tool');

const title = () => {
  const { doc } = app;
  document.title = doc ? `${doc.modified ? '*' : ''}${doc.name} (${doc.w} × ${doc.h}px) - ${APP_NAME}` : APP_NAME;
  root.classList.toggle('no-doc', !doc);
};
app.on('docs', title);
app.on('state', title);

window.addEventListener('beforeunload', (e) => {
  if (app.docs.some((d) => d.modified)) e.preventDefault();
});

// ── 첫 그림 ──────────────────────────────────────────────────────

app.autosave = new Autosave(app);
const first = new Doc(createState({ w: 64, h: 64 }), { name: '일러스트1' });
first.untouched = true;
app.addDoc(first);
app.run('file-recover', true);

// 개발할 때 콘솔에서 살펴볼 수 있게 한다.
window.dotgongbang = app;
