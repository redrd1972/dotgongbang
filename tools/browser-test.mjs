// 브라우저 점검을 한 번에: 묶은 파일을 화면 없는 엣지나 크롬으로 열어 tests/ui-smoke.js를 돌린다.
//   npm run test:browser            (엣지, 없으면 크롬)
//   npm run test:browser -- chrome
//   npm run test:browser -- chrome 단축키   (한 부분만: 전체, 복구, 펜 입력, 단축키, 컬러 서클, 글꼴, 웹 버전)

import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openBrowser, until } from './headless.mjs';
import { makeFont } from '../tests/make-font.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const built = spawnSync(process.execPath, ['tools/build.mjs', '--test'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (built.status) {
  console.error(built.stderr);
  process.exit(1);
}

const shards = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
const [, , which, only] = process.argv;
const browser = await openBrowser(which);
let failed = false;
try {
  const page = join(browser.folder, 'test.html');
  writeFileSync(page, built.stdout);
  const { newContext } = browser;
  const open = async (context, size) => {
    const tab = await browser.open(pathToFileURL(page).href, context, size);
    await until('프로그램', () => tab.evaluate('Boolean(window.dotgongbang && window.smoke)'));
    // 창 크기에 맞춰 화면이 자리를 잡을 때까지
    await tab.evaluate('new Promise((r) => { setTimeout(r, 500); requestAnimationFrame(() => requestAnimationFrame(r)); }).then(() => 1)');
    return tab;
  };
  const start = Date.now();

  /** 저장하지 않은 채 창이 닫혀도 다음에 열 때 되살릴 수 있는지 */
  const recovery = async () => {
    const context = await newContext();
    const first = await open(context);
    const drawn = await first.evaluate(`(async () => {
      const app = dotgongbang;
      app.run('sample');
      // 쉬지 않고 고쳐도 몇 초 안에는 자동 저장되어야 한다.
      for (let i = 0; i < 20 && !app.autosave.kept.size; i++) {
        app.run('invert-colors');
        await new Promise((r) => setTimeout(r, 500));
      }
      return { kept: app.autosave.kept.size, frames: app.doc.state.frames.length, layers: app.doc.state.layers.length };
    })()`);
    // 열려 있는 동안에는 다른 창이 복구하겠다고 나서지 않아야 한다.
    const other = await open(context);
    const early = await other.evaluate('dotgongbang.autosave.leftovers().then((l) => l.length)');
    await other.close();
    await first.close();
    const second = await open(context);
    const text = await until('복구 창', () => second.evaluate("document.querySelector('.dialog')?.textContent"), 12000).catch(() => '');
    const back = await second.evaluate(`(async () => {
      document.querySelector('.dialog .btn.primary')?.click();
      for (let i = 0; i < 50 && dotgongbang.doc.state.frames.length < 2; i++) await new Promise((r) => setTimeout(r, 50));
      const { doc } = dotgongbang;
      return { frames: doc.state.frames.length, layers: doc.state.layers.length, modified: doc.modified };
    })()`);
    await second.close();
    const bad = [];
    if (!drawn.kept) bad.push('자동 저장: 쉬지 않고 그리면 저장되지 않는다');
    if (early) bad.push('복구: 아직 열려 있는 창의 그림을 복구 목록에 보인다');
    if (!text.includes('통통 슬라임')) bad.push('복구: 다시 열었을 때 복구 창이 나오지 않는다');
    if (back.frames !== drawn.frames || back.layers !== drawn.layers || !back.modified) bad.push(`복구: 되살린 그림이 다르다 ${JSON.stringify(back)}`);
    return { ran: 0, strokes: 0, problems: bad };
  };

  /** 펜 필압과 손가락 입력: 브라우저가 만든 진짜 포인터 이벤트로 확인한다. */
  const input = async () => {
    const tab = await open(await newContext());
    const see = (expression) => tab.evaluate(`(() => { const app = dotgongbang; return (${expression}); })()`);
    await tab.evaluate("window.pressed = []; dotgongbang.on('pressed', (on) => pressed.push(on)); dotgongbang.selectTool('pen', 'pen-round'); dotgongbang.setParam('size', 12); dotgongbang.setParam('pressure', true); 1");
    const [cx, cy, zoom] = await tab.evaluate("(() => { dotgongbang.view.resize(); const r = document.querySelector('.stage canvas').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, dotgongbang.doc.view.zoom]; })()");
    const at = (x, y) => ({ x: cx + (x - 32) * zoom, y: cy + (y - 32) * zoom });
    const pen = (type, x, force) => tab.send('Input.dispatchMouseEvent', { type, ...at(x, 20), button: 'left', buttons: force ? 1 : 0, clickCount: 1, pointerType: 'pen', force });
    const bad = [];

    await pen('mousePressed', 8, 0.1);
    for (let i = 1; i <= 24; i++) await pen('mouseMoved', 8 + i * 2, 0.1 + (i / 24) * 0.9);
    await pen('mouseReleased', 56, 0);
    const widths = await see('((c) => [10, 32, 54].map((x) => { let n = 0; for (let y = 0; y < c.h; y++) if (c.px[y * c.w + x - c.x] >>> 24) n++; return n; }))(app.doc.cel)');
    if (!(widths[0] < widths[1] && widths[1] < widths[2])) bad.push(`필압: 세게 눌러도 굵어지지 않는다 ${widths}`);

    const touch = (type, ...points) => tab.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x: cx + x, y: cy + y, id })) });
    const steps = await see('app.doc.history.length');
    await touch('touchStart', [-40, 0]);
    await touch('touchMove', [-44, 3]);
    await touch('touchStart', [-44, 3], [40, 0]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [-44 - i * 6, 3], [40 + i * 6, 0]);
    await touch('touchEnd');
    if ((await see('app.doc.view.zoom')) < zoom * 1.5) bad.push('두 손가락: 벌려도 확대되지 않는다');
    if ((await see('app.doc.history.length')) !== steps) bad.push('두 손가락: 확대하는 동안 그림이 그려진다');
    if ((await see('pressed.at(-1)')) !== false) bad.push('두 손가락: 누르는 중 상태가 남는다');
    await touch('touchStart', [-60, 40]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [-60 + i * 12, 40]);
    await touch('touchEnd');
    if ((await see('app.doc.history.length')) !== steps + 1) bad.push('한 손가락: 그려지지 않는다');
    return { ran: 0, strokes: 0, problems: bad };
  };

  // Shift+Alt를 누르고 펜으로 끌기, 좌우 반전 키, 단축키 바꾸기
  const keys = async () => {
    const context = await newContext();
    const tab = await open(context);
    const see = (expression) => tab.evaluate(`(() => { const app = dotgongbang; return (${expression}); })()`);
    const bad = [];
    const expect = async (what, expression, want) => {
      const got = JSON.stringify(await see(expression));
      if (got !== JSON.stringify(want)) bad.push(`${what}: ${got} (기대한 값 ${JSON.stringify(want)})`);
    };
    const press = async (code, modifiers = 0, key = code.replace('Key', '').toLowerCase()) => {
      for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, code, key, modifiers, windowsVirtualKeyCode: key === 'Process' ? 229 : key.length === 1 ? key.toUpperCase().charCodeAt(0) : 27 });
    };
    const [ALT, CTRL, SHIFT] = [1, 2, 8];
    const [cx, cy] = await see("(() => { app.view.resize(); const r = document.querySelector('.stage canvas').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
    const drag = async (from, to, pointerType, modifiers) => {
      const send = (type, y, buttons) => tab.send('Input.dispatchMouseEvent', { type, x: cx + 10, y: cy + y, button: 'left', buttons, clickCount: 1, pointerType, force: buttons ? 0.6 : 0, modifiers });
      await send('mousePressed', from, 1);
      for (let i = 1; i <= 5; i++) await send('mouseMoved', from + ((to - from) * i) / 5, 1);
      await send('mouseReleased', to, 0);
    };
    const under = `app.view.toDoc(...((r) => [${cx + 10} - r.x, ${cy} - r.y])(document.querySelector('.stage canvas').getBoundingClientRect()))`;

    // 어떤 도구를 골랐든 확대/축소만 되고, 그림과 색은 그대로여야 한다.
    await tab.evaluate('window.first = dotgongbang.doc.state; window.color = JSON.stringify(dotgongbang.colors); 1');
    for (const group of await see('app.groups.map((g) => g.id)')) {
      await tab.evaluate(`dotgongbang.selectTool('${group}'); dotgongbang.view.setZoom(8); 1`);
      const spot = await see(under);
      await drag(0, -100, 'pen', ALT | SHIFT);
      await expect(`${group}: 펜을 100px 위로 끌면 두 배`, 'Math.round(app.doc.view.zoom * 100) / 100', 16);
      // 화면이 픽셀에 맞춰지는 만큼(1px)만 봐준다.
      const now = await see(under);
      if (Math.max(...now.map((v, i) => Math.abs(v - spot[i]))) > 1 / 8 + 0.001) bad.push(`${group}: 펜을 댄 자리가 밀린다 ${spot} → ${now}`);
      await drag(0, 200, group === 'pen' ? 'mouse' : 'pen', ALT | SHIFT);
      await expect(`${group}: 200px 아래로 끌면 4분의 1`, 'Math.round(app.doc.view.zoom * 100) / 100', 4);
      await expect(`${group}: 그림·색·선택 범위는 그대로`, 'app.doc.state === first && JSON.stringify(app.colors) === color && !app.view.active && !app.tool.busy', true);
    }

    // 축소하느라 펜이 캔버스 아래로 나갔을 때 옆 단추가 눌려도 메뉴가 뜨면 안 된다.
    await tab.evaluate("window.menus = []; addEventListener('contextmenu', (e) => setTimeout(() => menus.push([e.defaultPrevented, document.querySelectorAll('.menu').length]), 0), true); 1");
    const places = await see("['.status', '.tl-scroll .grid', '.layers .layer', '.tool-list button', '.menubar, [role=menubar]', '.stage canvas'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, r.x + Math.min(r.width / 2, 40), r.y + r.height / 2]; })");
    const mouse = (type, x, y, button, buttons, modifiers = 0, pointerType = 'pen') => tab.send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1, pointerType, force: buttons ? 0.6 : 0, modifiers });
    for (const [name, x, y] of places) {
      await tab.evaluate('menus.length = 0; dotgongbang.view.setZoom(8); 1');
      await mouse('mousePressed', cx, cy, 'left', 1, ALT | SHIFT);
      await mouse('mouseMoved', x, y, 'left', 1, ALT | SHIFT);
      await mouse('mousePressed', x, y, 'right', 3, ALT | SHIFT);
      await mouse('mouseReleased', x, y, 'right', 1, ALT | SHIFT);
      await mouse('mouseReleased', x, y, 'left', 0, ALT | SHIFT);
      // 펜을 뗀 바로 뒤에 오는 오른쪽 클릭(길게 누르기)
      await mouse('mousePressed', x, y, 'right', 2);
      await mouse('mouseReleased', x, y, 'right', 0);
      await tab.evaluate('new Promise((r) => setTimeout(() => r(1), 20))');
      const got = await see('menus');
      if (!got.length || got.some(([blocked, own]) => !blocked || own)) bad.push(`끌다가 ${name}에서 오른쪽 클릭: 메뉴가 뜬다 ${JSON.stringify(got)}`);
      await tab.evaluate("document.querySelectorAll('.menu-layer').forEach((el) => el.remove()); dotgongbang.view.active = null; 1");
    }
    await expect('메뉴를 막는 동안에도 그림은 그대로', 'app.doc.state === first', true);
    // 끌고 있지 않을 때는 프로그램의 메뉴가 열리고, 글자 칸에서는 브라우저 메뉴로 붙여 넣을 수 있어야 한다.
    await tab.evaluate('new Promise((r) => setTimeout(() => r(1), 450))');
    for (const [selector, want] of [['.tl-scroll .grid', [true, 1]], ['.layers .layer', [true, 1]], ['.status', [true, 0]], ['.status input[type=text]', [false, 0]]]) {
      const [x, y] = await see(`((r) => [r.x + Math.min(r.width / 2, 40), r.y + r.height / 2])(document.querySelector('${selector}').getBoundingClientRect())`);
      await tab.evaluate('menus.length = 0; 1');
      await mouse('mousePressed', x, y, 'right', 2, 0, 'mouse');
      await mouse('mouseReleased', x, y, 'right', 0, 0, 'mouse');
      await tab.evaluate('new Promise((r) => setTimeout(() => r(1), 20))');
      await expect(`${selector}에서 그냥 오른쪽 클릭`, 'menus.at(-1)', want);
      await press('Escape');
    }
    await tab.evaluate('document.activeElement.blur(); 1');

    // 좌우 반전. 한글 입력 상태에서는 글자 대신 Process가 온다.
    await tab.evaluate("dotgongbang.selectTool('pen'); 1");
    await press('KeyA');
    await expect('A: 화면을 뒤집는다', '[app.doc.view.flipX, app.doc.state === first]', [true, true]);
    await press('KeyA', 0, 'Process');
    await expect('한글 상태의 A: 다시 뒤집는다', 'app.doc.view.flipX', false);

    // 단축키 설정 창: 바꾸기, 다른 명령에서 가져오기, 취소, 쓸 수 없는 키, 지우기
    const chip = (id, n = 0) => tab.evaluate(`document.querySelectorAll('.shortcut[data-id="${id}"] .key-chip')[${n}].click(); 1`);
    const settle = () => tab.evaluate('new Promise((r) => setTimeout(() => r(1), 30))');
    await press('KeyK', ALT | CTRL | SHIFT);
    await expect('Ctrl+Shift+Alt+K: 설정 창', "document.querySelector('.dialog')?.getAttribute('aria-label')", '단축키 설정');
    await chip('view-flip-h');
    await press('KeyQ');
    await settle();
    await expect('Q로 바꾸기', "[app.command('view-flip-h').title, app.commandForKey({ code: 'KeyA' })]", ['좌우 반전 (Q)', null]);
    await chip('view-flip-h');
    await press('Escape');
    await expect('Esc: 고르기만 그만두고 창은 남는다', "[document.querySelectorAll('.dialog').length, document.querySelectorAll('.key-chip.on').length, app.command('view-flip-h').shortcut]", [1, 0, 'Q']);
    await chip('view-flip-h');
    await press('Space', 0, ' ');
    await expect('Space: 쓸 수 없다고 알린다', "[document.querySelectorAll('.key-chip.on').length, document.querySelector('.dialog .bad') !== null]", [1, true]);
    await press('KeyP');
    await settle();
    await expect('P: 펜 도구가 쓰고 있다고 묻는다', "document.querySelectorAll('.dialog').length", 2);
    await tab.evaluate("[...document.querySelectorAll('.dialog')].pop().querySelector('.btn:not(.primary)').click(); 1");
    await settle();
    await expect('취소하면 그대로', "[app.command('view-flip-h').shortcut, app.keymap.keysOf('tool:pen').length]", ['Q', 1]);
    await chip('view-flip-h');
    await press('KeyP');
    await settle();
    await tab.evaluate("[...document.querySelectorAll('.dialog')].pop().querySelector('.btn.primary').click(); 1");
    await settle();
    await expect('옮기면 펜 도구는 키를 잃는다', "[app.command('view-flip-h').shortcut, app.keymap.keysOf('tool:pen'), document.querySelector('.tool-list button[title=펜]') !== null]", ['P', [], true]);
    await tab.evaluate("document.querySelector('.dialog-head button').click(); 1");
    await settle();
    await tab.evaluate("dotgongbang.selectTool('eraser'); 1");
    await press('KeyP');
    await expect('바꾼 키로 뒤집힌다', '[app.doc.view.flipX, app.groupId]', [true, 'eraser']);
    await press('KeyA');
    await expect('옛 키는 듣지 않는다', 'app.doc.view.flipX', true);

    const again = await open(context);
    const kept = await again.evaluate("(() => { const app = dotgongbang; const out = [app.command('view-flip-h').shortcut, app.keymap.isCustom('view-flip-h')]; app.changeKeys((map) => map.resetAll()); return [...out, app.command('view-flip-h').shortcut, app.keymap.keysOf('tool:pen')[0], localStorage.getItem('dotgongbang.keys')]; })()");
    if (JSON.stringify(kept) !== JSON.stringify(['P', true, 'A', 'KeyP', '{}'])) bad.push(`다시 열기와 되돌리기: ${JSON.stringify(kept)}`);
    return { ran: 0, strokes: 0, problems: bad.map((b) => `단축키 — ${b}`) };
  };

  // 컬러 서클: 사각형과 삼각형 모두, 누른 자리에 보이는 색이 그대로 골라져야 한다.
  const wheel = async () => {
    const context = await newContext();
    const size = { width: 1300, height: 960 };
    const tab = await open(context, size);
    const see = (expression) => tab.evaluate(`(() => { const app = dotgongbang; return (${expression}); })()`);
    const bad = [];
    const check = (ok, what) => ok || bad.push(what);
    const frame = () => tab.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))');
    const [cx, cy, half] = await see("((r) => [r.x + r.width / 2, r.y + r.height / 2, Math.min(r.width, r.height) / 2])(document.querySelector('.wheel-area canvas').getBoundingClientRect())");
    const mouse = (type, x, y, buttons, pointerType = 'mouse') => tab.send('Input.dispatchMouseEvent', { type, x: cx + x, y: cy + y, button: 'left', buttons, clickCount: 1, pointerType, force: buttons ? 0.5 : 0 });
    const click = async (x, y, pointerType) => {
      await mouse('mousePressed', x, y, 1, pointerType);
      await mouse('mouseReleased', x, y, 0, pointerType);
      await frame();
    };
    const color = () => see('((c) => ({ h: c.h, s: c.s, v: c.v, rgb: [c.c & 255, (c.c >>> 8) & 255, (c.c >>> 16) & 255] }))(app.colors.main)');
    const shown = (x, y) => see(`((c) => [...c.getContext('2d').getImageData(Math.round(c.width / 2 + ${x}), Math.round(c.height / 2 + ${y}), 1, 1).data])(document.querySelector('.wheel-area canvas'))`);
    const button = "document.querySelector('.wheel-area .icon-btn')";
    const pushButton = async () => {
      const [x, y] = await see(`((r) => [r.x + r.width / 2 - ${cx}, r.y + r.height / 2 - ${cy}])(${button}.getBoundingClientRect())`);
      await click(x, y);
    };

    for (const [shape, next] of [['square', '삼각형으로 바꾸기'], ['triangle', '사각형으로 바꾸기']]) {
      if (shape === 'triangle') await pushButton();
      check((await see('app.settings.wheelShape')) === shape && (await see(`${button}.title`)) === next, `${shape}: 단추로 바뀌지 않는다`);
      const spots = [[0, 0], [0.15, 0.1], [0.25, -0.05], [-0.2, -0.35], [-0.3, 0.3], [-0.3, -0.05], [0.4, 0]];
      for (const hue of [0, 75, 260]) {
        // 손잡이가 가리지 않도록 색을 구석으로 치우고 보이는 색을 먼저 읽는다.
        await tab.evaluate(`dotgongbang.setHsv(${hue}, 0, 0); 1`);
        await frame();
        const before = [];
        for (const [x, y] of spots) before.push(await shown(x * half, y * half));
        for (const [i, [x, y]] of spots.entries()) {
          await click(x * half, y * half, i % 2 ? 'pen' : 'mouse');
          const c = await color();
          if (c.h !== hue || Math.max(...c.rgb.map((n, k) => Math.abs(n - before[i][k]))) > 6) bad.push(`${shape}: 색상 ${hue}, 자리 ${x},${y}에 보이는 색 ${before[i]}과 고른 색 ${c.rgb}(H ${c.h})이 다르다`);
        }
      }
      // 끌다가 밖으로 나가면 가장자리의 색에 붙는다.
      await mouse('mousePressed', 0, 0, 1);
      await mouse('mouseMoved', -half * 3, 0, 1);
      const left = await color();
      check(left.s === 0 && left.v > 0.4 && left.v < 0.6, `${shape}: 왼쪽 밖으로 끌면 회색이어야 한다 ${JSON.stringify(left)}`);
      await mouse('mouseMoved', half * 3, 0, 1);
      const right = await color();
      check(right.s === 1 && right.h === 260, `${shape}: 오른쪽 밖으로 끌면 채도가 가장 높아야 한다 ${JSON.stringify(right)}`);
      await mouse('mouseReleased', half * 3, 0, 0);
      // 고리는 색상만 바꾼다.
      const { s, v } = await color();
      await click(0, half * 0.88);
      const turned = await color();
      check(Math.abs(turned.h - 90) < 1 && turned.s === s && turned.v === v, `${shape}: 고리를 누르면 색상만 바뀌어야 한다 ${JSON.stringify(turned)}`);
    }
    // 모양과 고리 사이의 빈 곳은 아무 일도 하지 않는다.
    const still = JSON.stringify(await color());
    await click(half * 0.45, half * 0.45);
    check(JSON.stringify(await color()) === still, '삼각형: 빈 곳을 눌렀는데 색이 바뀐다');
    // 검정을 골라도 색상과 채도를 잃지 않는다.
    await tab.evaluate('dotgongbang.setHsv(200, 0.6, 0.5); 1');
    await mouse('mousePressed', 0, 0, 1);
    const { s: kept } = await color();
    await mouse('mouseMoved', -half * 2, half * 3.5, 1);
    await mouse('mouseReleased', -half * 2, half * 3.5, 0);
    const black = await color();
    check(black.v === 0 && black.h === 200 && black.s === kept, `삼각형: 검정에서 색상과 채도를 잃는다 ${JSON.stringify(black)}`);

    // 팔레트 메뉴에서도 고를 수 있고, 다시 열어도 그대로다.
    const again = await open(context, size);
    const menu = await again.evaluate(`(async () => {
      const app = dotgongbang;
      const out = [app.settings.wheelShape];
      [...document.querySelectorAll('.slot-menu')].find((b) => b.parentElement.parentElement.contains(document.querySelector('.wheel-area'))).click();
      const items = [...document.querySelectorAll('.menu [role^=menuitem], .menu button')];
      items.find((b) => b.textContent.trim() === '사각형').click();
      await new Promise((r) => setTimeout(r, 50));
      return [...out, app.settings.wheelShape];
    })()`);
    check(JSON.stringify(menu) === '["triangle","square"]', `다시 열기와 팔레트 메뉴: ${JSON.stringify(menu)}`);
    return { ran: 0, strokes: 0, problems: bad.map((b) => `컬러 서클 — ${b}`) };
  };

  // 글꼴 파일: 넣은 글꼴의 도트가 그대로 찍히고, 다시 열어도 남아 있어야 한다.
  const fonts = async () => {
    const context = await newContext();
    const size = { width: 1300, height: 960 };
    const A = ['..####..', '.#....#.', '#......#', '#......#', '########', '#......#', '#......#', '#......#'];
    const ga = ['####..#.', '...#..#.', '...#..#.', '..#...##', '..#...#.', '.#....#.', '#.....#.', '......#.'];
    const other = A.map((row) => row.replace(/[.#]/g, (c) => (c === '#' ? '.' : '#')));
    const base64 = (glyphs) => Buffer.from(makeFont(glyphs)).toString('base64');
    const helpers = `
      window.file = (name, text) => new File([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], name);
      window.type = (text) => { const s = dotgongbang.session; s.set({ size: 8, bold: false, italic: false, threshold: 110, spacing: 0 }); s.set({ text }); return shape(); };
      window.shape = () => { const c = dotgongbang.session.cel; return c?.w ? Array.from({ length: c.h }, (_, y) => Array.from({ length: c.w }, (_, x) => (c.px[y * c.w + x] ? '#' : '.')).join('')) : null; };
      window.begin = () => { dotgongbang.selectTool('text'); dotgongbang.tools.text.down({ x: 20, y: 30 }); return new Promise((r) => setTimeout(r, 30)); };
      window.list = () => [...document.querySelector('select[aria-label=글꼴]').options].map((o) => o.textContent);
      window.chosen = () => document.querySelector('select[aria-label=글꼴]').selectedOptions[0].textContent;
      window.toasts = []; dotgongbang.on('toast', (t) => toasts.push(t.kind ?? 'info')); 1`;
    const bad = [];
    const expect = async (tab, what, expression, want) => {
      const got = JSON.stringify(await tab.evaluate(`(async () => (${expression}))()`));
      if (got !== JSON.stringify(want)) bad.push(`${what}: ${got} (기대한 값 ${JSON.stringify(want)})`);
    };
    const both = A.map((row, y) => (row + ga[y]).slice(0, 16));
    // 셀은 칠한 곳만 남기고 잘리므로 오른쪽 빈 줄을 뺀 모양과 견준다.
    const trim = (rows) => rows.map((r) => r.slice(0, Math.max(...rows.map((q) => q.lastIndexOf('#'))) + 1));

    const tab = await open(context, size);
    await tab.evaluate(helpers);
    await tab.evaluate('begin()');
    await expect(tab, '처음에는 넣은 글꼴이 없다', "[chosen(), list().length, document.querySelector('.toolprop .icon-btn[title*=빼기]').disabled]", ['돋움', 11, true]);
    await tab.evaluate("type('A가').length");
    // 단추를 진짜로 누르고, 파일 고르는 창의 대답만 대신한다.
    await tab.evaluate(`window.showOpenFilePicker = async () => [{ getFile: async () => file('시험 도트.ttf', '${base64({ A, 가: ga })}') }]; 1`);
    const [x, y] = await tab.evaluate("((r) => [r.x + r.width / 2, r.y + r.height / 2])([...document.querySelectorAll('.toolprop button')].find((b) => b.textContent === '글꼴 파일 추가…').getBoundingClientRect())");
    for (const [kind, buttons] of [['mousePressed', 1], ['mouseReleased', 0]]) await tab.send('Input.dispatchMouseEvent', { type: kind, x, y, button: 'left', buttons, clickCount: 1 });
    await until('글꼴', () => tab.evaluate('dotgongbang.fonts.list.length === 1 && toasts.length > 0')).catch((e) => bad.push(e.message));
    await expect(tab, '추가하면 바로 그 글꼴이 된다', '[chosen(), list().length, list()[0], dotgongbang.session.text]', ['시험 도트', 12, '시험 도트', 'A가']);
    await expect(tab, '빼는 단추가 팔레트 안에 보인다', "((b, p) => !b.disabled && b.getBoundingClientRect().right <= p.getBoundingClientRect().right)(document.querySelector('.toolprop .icon-btn[title*=빼기]'), document.querySelector('.toolprop'))", true);
    await expect(tab, '쓰던 글자가 글꼴의 도트 그대로 바뀐다', 'shape()', trim(both));
    await expect(tab, '두 배 크기', "(dotgongbang.session.set({ size: 16 }), shape())", trim(both).flatMap((r) => { const wide = [...r].map((c) => c + c).join(''); return [wide, wide]; }));
    await expect(tab, '글꼴이 아닌 파일은 알리고 그대로 둔다', "(toasts.length = 0, await dotgongbang.openFile(file('엉터리.ttf', btoa('hello'))), [toasts, list().length, chosen()])", [['error'], 12, '시험 도트']);
    await expect(tab, '확정하면 레이어가 된다', "(type('A'), dotgongbang.session.commit(), [dotgongbang.session, dotgongbang.doc.layer.name, dotgongbang.doc.cel.w])", [null, 'A', 8]);

    const again = await open(context, size);
    await again.evaluate(helpers);
    await again.evaluate('dotgongbang.fonts.ready.then(begin)');
    await expect(again, '다시 열어도 남아 있다', "[chosen(), type('A가')]", ['시험 도트', trim(both)]);
    await expect(again, '이름이 같은 파일은 바꿔 넣는다', `(await dotgongbang.openFile(file('시험 도트.ttf', '${base64({ A: other })}')), [list().length, type('A')])`, [12, other]);
    await expect(again, '빼면 처음 글꼴로 돌아간다', "(document.querySelector('.toolprop .icon-btn[title*=빼기]').click(), await new Promise((r) => setTimeout(r, 300)), [chosen(), list().length])", ['돋움', 11]);
    await expect(again, '글자를 쓰고 있지 않을 때 넣어도 된다', `(dotgongbang.session.cancel(), await dotgongbang.openFile(file('둘째.ttf', '${base64({ A })}')), await begin(), [chosen(), type('A')])`, ['둘째', A]);
    await expect(again, '정리', "(await dotgongbang.fonts.remove(dotgongbang.session.o.font), dotgongbang.session.cancel(), 1)", 1);
    const last = await open(context, size);
    await last.evaluate(helpers);
    await last.evaluate('dotgongbang.fonts.ready.then(begin)');
    await expect(last, '뺀 글꼴은 다시 열어도 없다', '[chosen(), dotgongbang.fonts.list.length]', ['돋움', 0]);
    return { ran: 0, strokes: 0, problems: bad.map((b) => `글꼴 — ${b}`) };
  };

  // 웹 버전: claude.ai처럼 주소가 다른 페이지 안에 갇혀 있을 때의 단축키와 저장
  const web = async () => {
    const downloads = {
      ok: "Promise.resolve({ save: async (r) => { (window.got ??= []).push(r.filename); return { status: 'saved' }; } })",
      none: 'Promise.resolve(null)',
      slow: 'new Promise(() => {})',
    };
    // 주소가 달라 바깥에서 들여다볼 수 없으므로, 보낸 식을 안에서 실행해 답하게 한다.
    const bridge = (mode) => `<head><script>window.claude = { use: () => ${downloads[mode]} };
      addEventListener('message', async ({ data }) => { let out; try { out = { value: await (0, eval)(data.code) }; } catch (e) { out = { error: String(e) }; } parent.postMessage({ id: data.id, ...out }, '*'); });</script>`;
    const server = createServer((q, r) => {
      const [, kind, mode] = q.url.split('/');
      r.setHeader('content-type', 'text/html; charset=utf-8');
      if (kind === 'frame') r.end(built.stdout.replace('<head>', () => bridge(mode)));
      else r.end(`<body style="margin:0"><script>let n = 0; const waiting = new Map(); addEventListener('message', ({ data }) => waiting.get(data.id)?.(data)); const ask = (code) => new Promise((r) => { waiting.set(++n, r); document.querySelector('iframe').contentWindow.postMessage({ id: n, code }, '*'); });</script><iframe sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups" style="border:0;width:100vw;height:100vh;display:block" src="http://program.localhost:${server.address().port}/frame/${mode}"></iframe>`);
    }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const bad = [];
    const one = async (mode) => {
      const tab = await browser.open(`http://127.0.0.1:${server.address().port}/top/${mode}`, await newContext());
      const inside = async (code, ms = 3000) => {
        const out = await tab.evaluate(`Promise.race([ask(${JSON.stringify(code)}), new Promise((r) => setTimeout(r, ${ms}, { error: '답이 없음' }))])`);
        if (out.error) throw new Error(out.error);
        return out.value;
      };
      await until('웹 버전', () => inside('Boolean(window.dotgongbang && window.smoke)', 400), 30000);
      const expect = async (what, code, want) => {
        const got = JSON.stringify(await inside(code));
        if (got !== JSON.stringify(want)) bad.push(`${mode} ${what}: ${got} (기대한 값 ${JSON.stringify(want)})`);
      };
      const press = async (code, modifiers) => {
        for (const type of ['rawKeyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, code, key: code[3].toLowerCase(), modifiers, windowsVirtualKeyCode: code.charCodeAt(3) });
      };
      const [x, y] = await inside("dotgongbang.view.resize(); ((r) => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector('.stage canvas').getBoundingClientRect())");
      // 안쪽 페이지가 화면에 나타나기 전에는 입력이 닿지 않는다.
      await inside("window.reached = 0; addEventListener('pointermove', () => reached++); 1");
      let nudge = 0;
      await until('안쪽에 닿는 입력', async () => {
        await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + (nudge++ % 5), y, pointerType: 'pen' });
        return inside('reached');
      });
      await tab.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'pen', force: 0.5 });
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1, pointerType: 'pen' });
      await until('초점', () => inside('document.hasFocus()'), 2000).catch(() => {});
      await press('KeyA', 0);
      await expect('캔버스를 누른 뒤 A키', '[dotgongbang.doc.modified, dotgongbang.doc.view.flipX]', [true, true]);
      await press('KeyS', 2);
      if (mode === 'ok') {
        await until('저장', () => inside('window.got?.length'), 4000).catch(() => {});
        await expect('Ctrl+S', '[window.got, dotgongbang.doc.modified]', [['일러스트1.dotart.zip'], false]);
        return;
      }
      await until('그림을 보여 주는 창', () => inside("document.querySelector('.save-picture img')?.naturalWidth"), 9000).catch(() => {});
      await expect('저장이 막히면 레이어까지 든 그림을 보여 준다', `(async () => {
        const app = dotgongbang, { state } = app.doc, img = document.querySelector('.save-picture img');
        if (!img) return '창이 없음';
        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        app.view.releasedAt = -Infinity;
        img.dispatchEvent(menu);
        const file = new File([await (await fetch(img.src)).blob()], '그림.png');
        document.querySelector('.dialog .btn.primary').click();
        const doc = await app.openFile(file);
        const same = doc.state.layers.length === state.layers.length && JSON.stringify([...doc.cel.px]) === JSON.stringify([...state.layers.at(-1).cels[0].px]);
        return [menu.defaultPrevented, app.docs.length, same, app.docs[0].modified];
      })()`, [false, 2, true, true]);
    };
    try {
      await Promise.all(Object.keys(downloads).map(one));
    } finally {
      server.close();
      server.closeAllConnections();
    }
    return { ran: 0, strokes: 0, problems: bad.map((b) => `웹 버전 — ${b}`) };
  };

  // 저장 공간이 서로 섞이지 않는 창을 여러 개 열어 일을 나눈다.
  const took = [];
  const timed = async (name, job) => {
    if (only && !name.includes(only)) return { ran: 0, strokes: 0, problems: [] };
    const result = await job();
    took.push(`${name} ${((Date.now() - start) / 1000).toFixed(0)}초`);
    return result;
  };
  // 창을 한꺼번에 너무 많이 띄우지 않도록 짧은 점검 넷은 이어서 한다.
  const pen = timed('펜 입력', input);
  const results = (await Promise.all([
    ...Array.from({ length: shards }, (_, shard) => timed(`전체${shard + 1}`, () => newContext().then(open).then((tab) => tab.evaluate(`smoke({ shard: ${shard}, shards: ${shards} })`)))),
    timed('복구', recovery),
    pen,
    timed('단축키', keys),
    pen.then(async () => [await timed('컬러 서클', wheel), await timed('글꼴', fonts), await timed('웹 버전', web)]),
  ])).flat();
  const sum = (key) => results.reduce((n, r) => n + r[key], 0);
  const problems = results.flatMap((r) => r.problems);
  console.log(`${browser.name}: 명령 ${sum('ran')}번, 획 ${sum('strokes')}번, 창 ${shards}개, ${((Date.now() - start) / 1000).toFixed(1)}초 (${took.join(', ')})`);
  for (const p of problems) console.log(`✖ ${p}`);
  if (problems.length) failed = true;
  else console.log('이상 없음');
} catch (e) {
  console.error(e.message);
  failed = true;
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
