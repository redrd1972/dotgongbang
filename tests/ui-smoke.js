// 브라우저 안에서 도는 점검. 개발 서버를 켜고 콘솔에서 실행한다:
//   (await import('/tests/ui-smoke.js')).run()
// 모든 명령을 여러 조건의 그림에서 실행하고, 도구마다 획을 긋고, 저장·내보내기가 원본과 같은지 견준다.

import { Doc } from '../src/core/document.js';
import { createFolder, createLayer, createState, flattenLayers, makeCel, trimCel, updateLayer, withCel } from '../src/core/state.js';
import { renderFrame } from '../src/core/compositor.js';
import { loadProject, sameState } from '../src/io/project.js';
import { makeSelection, rectMask } from '../src/core/selection.js';
import { sliceSheet } from '../src/io/sheet.js';
import { readZip } from '../src/io/zip.js';
import { decodeText } from '../src/io/bytes.js';
import { readFrames, readImage } from '../src/io/image.js';
import { makeAse } from './make-ase.js';

const app = window.dotgongbang;
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function sample({ frames = 4, w = 24, h = 20 } = {}) {
  const base = createState({ w, h, frames });
  const cel = (f, c) => {
    const px = new Uint32Array(w * h);
    for (let y = 3; y < 14; y++) for (let x = 2 + f; x < 12 + f; x++) px[y * w + x] = (x + y) % 3 ? c : 0xff3040f0;
    return trimCel(makeCel(0, 0, w, h, px));
  };
  const shared = cel(5, 0xff20c0a0);
  const list = (c) => Array.from({ length: frames }, (_, f) => (f === 2 ? null : cel(f, c)));
  const a = createLayer({ name: '레이어 2', cels: list(0xff60d020) });
  const b = createLayer({ name: '연결', cels: new Array(frames).fill(shared), opacity: 60, blend: 'multiply' });
  const c = createLayer({ name: '클립', cels: list(0xffc02080), clip: true });
  const folder = createFolder({ name: '폴더 1', children: [b, c] });
  const state = { ...base, layers: [...base.layers, a, folder], tags: [{ id: 'T1', name: '걷기', from: 1, to: frames - 1, color: '#6c86d8', dir: 'pingpong' }] };
  const doc = new Doc(state, { name: '점검' });
  doc.selectLayer(a.id);
  return doc;
}

const samePx = (a, b) => a.length === b.length && a.every((c, i) => c === b[i] || (!(c >>> 24) && !(b[i] >>> 24)));

/** 대화상자·파일 선택을 여는 명령. 따로 점검한다. */
const PICKERS = new Set(['file-open', 'import-image', 'import-sheet', 'palette-import', 'pick-images', 'font-add']);

async function closeDialogs(press = null) {
  for (let i = 0; i < 5; i++) {
    const box = [...document.querySelectorAll('.dialog')].pop();
    if (!box) return;
    const button = press ? box.querySelector('.btn.primary') : box.querySelector('.dialog-head button');
    button?.click();
    await wait(5);
  }
}

/**
 * 점검이 끝나면 설정을 원래대로 돌려놓는다. reload를 켜면 페이지도 새로 연다.
 * shards로 일을 나눠 여러 창에서 함께 돌릴 수 있다(shard는 0부터).
 */
export async function run({ reload = false, shard = 0, shards = 1 } = {}) {
  let turn = 0;
  const mine = () => turn++ % shards === shard;
  const stored = { ...localStorage };
  const problems = [];
  const note = (where, e) => problems.push(`${where}: ${e?.stack?.split('\n').slice(0, 3).join(' | ') ?? e}`);
  let where = '';
  const onError = (e) => note(where, e.error ?? e.reason ?? e.message);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onError);
  const toasts = [];
  const offToast = app.on('toast', (t) => t.kind === 'error' && note(where, `알림: ${t.message}`) || toasts.push(t.message));
  const keep = { settings: { ...app.settings }, docs: app.docs.slice(), doc: app.doc, sets: app.sets.map((s) => ({ ...s })), group: app.groupId };

  // 저장 대화상자 대신 메모리에 받는다.
  const saved = [];
  const realSave = window.showSaveFilePicker;
  window.showSaveFilePicker = async ({ suggestedName }) => ({
    name: suggestedName,
    queryPermission: async () => 'granted',
    createWritable: async () => {
      const parts = [];
      return { write: async (b) => parts.push(b), close: async () => saved.push({ name: suggestedName, blob: new Blob(parts) }) };
    },
  });

  // 점검하는 사람의 클립보드는 읽지도 쓰지도 않는다.
  let copied = null;
  navigator.clipboard.write = async ([item]) => {
    copied = await item.getType('image/png');
  };
  navigator.clipboard.read = async () => [];

  const open = [];
  const load = (doc) => {
    open.push(doc);
    app.addDoc(doc);
    return doc;
  };
  const drop = () => {
    app.session?.cancel();
    app.stop();
    while (open.length) app.removeDoc(open.pop());
  };

  /** 바뀐 곳만 고쳐 그린 화면이 처음부터 다시 합성한 것과 같은지 */
  const checkView = () => {
    const { doc, view } = app;
    if (!doc || doc.playing || app.settings.onion) return;
    view.draw();
    if (!samePx(view.pixels, renderFrame(doc.shown, doc.frame))) note(where, '화면의 그림이 실제와 다름');
  };

  // 창이 가려져 있으면 크기를 아직 모를 수 있다.
  app.view.resize();

  // 1. 모든 명령
  const setups = {
    기본: () => {},
    '선택 범위': (d) => d.commit('선택', { ...d.state, sel: makeSelection(rectMask(d.w, d.h, 4, 4, 15, 12), d.w, d.h) }),
    폴더: (d) => d.selectLayer(d.state.layers.at(-1).id),
    용지: (d) => d.selectLayer(d.state.layers[0].id),
    '여러 레이어': (d) => {
      for (const { layer } of flattenLayers(d.state.layers)) if (layer.type !== 'paper') d.selectLayer(layer.id, { add: true });
    },
    '여러 프레임': (d) => {
      d.selectFrame(1);
      d.selectFrame(3, { extend: true });
    },
    '빈 셀': (d) => d.selectFrame(2),
  };
  let ran = 0;
  for (const group of app.commandGroups) {
    for (const { id, label } of group.list) {
      if (PICKERS.has(id) || id === 'fullscreen') continue;
      for (const [name, prepare] of Object.entries(setups)) {
        if (!mine()) continue;
        where = `${id} (${name})`;
        try {
          const doc = load(sample());
          prepare(doc);
          const before = doc.state;
          const out = app.run(id);
          ran++;
          await wait();
          const opened = Boolean(document.querySelector('.dialog'));
          if (label.endsWith('…') && !opened && app.command(id).enabled() && name === '기본' && !['file-recover', 'file-save-as', 'palette-export'].includes(id)) note(where, '대화상자가 열리지 않음');
          await closeDialogs(name === '기본' ? null : 'ok');
          await Promise.race([out, wait(3000)]);
          app.session?.commit();
          checkView();
          for (let k = 0; k < 5 && doc.canUndo; k++) doc.undo();
          checkView();
          if (name !== '선택 범위' && name !== '기본' && doc.state !== before && !sameState(doc.state, before) && doc.cursor === 0 && id !== 'folder-toggle') note(where, '되돌려도 처음과 다름');
        } catch (e) {
          note(where, e);
        }
        drop();
      }
    }
  }

  // 2. 모든 보조 도구로 획을 긋는다. 되돌리면 처음과 같아야 한다.
  let strokes = 0;
  const canvas = app.view.el.querySelector('.over');
  const send = (type, [x, y], extra = {}) => {
    const r = canvas.getBoundingClientRect();
    const [sx, sy] = app.view.toScreen(x, y);
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + sx, clientY: r.top + sy, pressure: 0.5, ...extra });
    canvas.dispatchEvent(e);
  };
  const capture = canvas.setPointerCapture;
  canvas.setPointerCapture = () => {};
  const paths = { 획: [[4, 4], [9, 8], [15, 6], [18, 14]], '한 점': [[7, 7]], '밖으로': [[-6, 5], [10, 10], [40, 30]] };
  const mods = { '': {}, Shift: { shiftKey: true }, Ctrl: { ctrlKey: true }, Alt: { altKey: true }, 오른쪽: { button: 2, buttons: 2 } };
  for (const group of app.groups) {
    for (const sub of group.subs) {
      for (const [pathName, path] of Object.entries(paths)) {
        for (const [modName, mod] of Object.entries(mods)) {
          if (!mine()) continue;
          where = `도구 ${group.name} / ${sub.name} · ${pathName} ${modName}`;
          try {
            const doc = load(sample());
            app.view.fit();
            app.selectTool(group.id, sub.id);
            const before = doc.state;
            send('pointermove', path[0], { ...mod, buttons: 0, button: -1 });
            send('pointerdown', path[0], mod);
            for (const at of path.slice(1)) send('pointermove', at, mod.buttons ? { ...mod, button: -1 } : mod);
            checkView();
            send('pointerup', path.at(-1), mod.buttons ? { ...mod, buttons: 0 } : mod);
            strokes++;
            if (app.tool.busy && !app.session) app.tool.cancel?.();
            document.querySelector('.menu-layer')?.remove();
            app.session?.commit();
            if (doc.preview) note(where, '미리보기가 남아 있음');
            checkView();
            const steps = doc.cursor;
            for (let k = 0; k < 9 && doc.canUndo; k++) doc.undo();
            checkView();
            if (doc.state !== before && doc.cursor === 0) note(where, `되돌려도 처음 상태가 아님 (${steps}단계)`);
          } catch (e) {
            note(where, e);
          }
          drop();
        }
      }
    }
  }
  canvas.setPointerCapture = capture;

  // 3. 저장하고 다시 열기
  where = '저장';
  if (mine()) {
    const doc = load(sample());
    saved.length = 0;
    await app.run('file-save');
    if (saved.length !== 1) note(where, `저장된 파일 ${saved.length}개`);
    else {
      const back = await loadProject(new Uint8Array(await saved[0].blob.arrayBuffer()));
      if (!sameState(doc.state, back.state)) note(where, '저장한 내용이 원본과 다름');
      const linked = flattenLayers(back.state.layers).find((e) => e.layer.name === '연결').layer.cels;
      if (new Set(linked).size !== 1) note(where, '셀 연결이 풀림');
    }
    if (doc.modified) note(where, '저장했는데 수정 표시가 남음');
    drop();
  }

  // 4. 내보내기 결과를 브라우저의 해독기로 읽어 견준다(용지를 끄면 배경이 투명해야 한다).
  const hidePaper = (doc) => doc.commit('용지 끄기', { ...doc.state, layers: doc.state.layers.map((l) => (l.type === 'paper' ? { ...l, visible: false } : l)) });
  const exports = [['export-png', 'image/png'], ['export-gif', 'image/gif'], ['export-apng', 'image/png']];
  for (const [id, type, clear] of exports.flatMap((e) => [[...e, false], [...e, true]])) {
    if (!mine()) continue;
    where = `${id}${clear ? ' (투명)' : ''}`;
    try {
      const doc = load(sample());
      doc.selectFrame(1);
      if (clear) hidePaper(doc);
      saved.length = 0;
      const job = app.run(id);
      await wait();
      await closeDialogs('ok');
      await job;
      const many = id !== 'export-png';
      const out = await readFrames(new Blob([saved[0].blob], { type }));
      if (out.w !== doc.w || out.h !== doc.h) note(where, `크기 ${out.w}×${out.h}`);
      if (out.frames.length !== (many ? doc.state.frames.length : 1)) note(where, `프레임 ${out.frames.length}장`);
      out.frames.forEach(({ px, ms }, f) => {
        const want = renderFrame(doc.state, many ? f : 1);
        // GIF에는 반투명이 없다: 반쯤 비치는 색은 불투명하게, 그보다 옅으면 투명하게 바뀐다.
        if (type === 'image/gif') want.forEach((c, i) => (want[i] = c >>> 24 >= 128 ? (c | 0xff000000) >>> 0 : 0));
        if (clear && !want.some((c) => c === 0)) note(where, '점검할 투명한 곳이 없음');
        if (!samePx(px, want)) note(where, `${f + 1}번 프레임의 색이 다름`);
        if (many && Math.abs(ms - doc.state.frames[f].ms) > 10) note(where, `길이 ${ms}ms`);
      });
    } catch (e) {
      note(where, e);
    }
    drop();
  }

  const zipOf = async (blob) => readZip(new Uint8Array(await blob.arrayBuffer()));

  // 시트를 내보낸 창이 그 시트를 다시 가져온다.
  const last = shard === shards - 1;
  where = '스프라이트 시트 내보내기';
  let sheetFile = null;
  if (last) try {
    const doc = load(sample({ frames: 5 }));
    hidePaper(doc);
    saved.length = 0;
    const job = app.run('export-sheet');
    await wait();
    await closeDialogs('ok');
    await job;
    const zip = await zipOf(saved[0].blob);
    const png = new Blob([await zip.get('점검.png')()], { type: 'image/png' });
    sheetFile = new File([png], '점검 시트.png', { type: 'image/png' });
    const info = JSON.parse(decodeText(await zip.get('점검.json')()));
    const sheet = await readImage(png);
    Object.values(info.frames).forEach(({ frame: { x, y, w, h } }, f) => {
      const cut = sheet.px.length && Uint32Array.from({ length: w * h }, (_, i) => sheet.px[(y + Math.floor(i / w)) * sheet.w + x + (i % w)]);
      if (!samePx(cut, renderFrame(doc.state, f))) note(where, `${f + 1}번 칸이 다름`);
    });
    if (info.meta.frameTags[0]?.direction !== 'pingpong') note(where, '태그 정보가 다름');
    drop();
  } catch (e) {
    note(where, e);
  }

  where = '연번 화상 내보내기';
  if (mine()) try {
    const doc = load(sample());
    saved.length = 0;
    const job = app.run('export-frames');
    await wait();
    await closeDialogs('ok');
    await job;
    const files = [...(await zipOf(saved[0].blob))];
    if (files.length !== 4) note(where, `파일 ${files.length}개`);
    for (let f = 0; f < files.length; f++) {
      const { px } = await readImage(new Blob([await files[f][1]()], { type: 'image/png' }));
      if (!samePx(px, renderFrame(doc.state, f))) note(where, `${files[f][0]}의 색이 다름`);
    }
    drop();
  } catch (e) {
    note(where, e);
  }

  // 5. 가져오기: 끌어다 놓기, 붙여넣기, 시트 자르기
  const dropFiles = async (...files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    const n = app.docs.length;
    document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    for (let i = 0; i < 100 && app.docs.length < n + files.length; i++) await wait(20);
    const got = app.docs.slice(n);
    open.push(...got);
    return got;
  };
  if (last) try {
    const doc = load(sample());
    const files = [];
    for (const [id, type] of exports) {
      saved.length = 0;
      const job = app.run(id);
      await wait();
      await closeDialogs('ok');
      await job;
      files.push(new File([saved[0].blob], `${id}.${type.split('/')[1]}`, { type }));
    }
    saved.length = 0;
    await app.run('file-save-as');
    files.push(new File([saved[0].blob], '점검.dotart'), new File([await makeAse(8)], '걷기.aseprite'));
    where = '끌어다 놓기';
    const got = await dropFiles(...files);
    if (got.length !== 5) note(where, `${got.length}개만 열림`);
    got.forEach((d, i) => {
      where = `끌어다 놓기: ${files[i].name}`;
      app.activate(d);
      checkView();
      if (d.modified) note(where, '연 그림에 수정 표시가 있음');
      if (i === 4) {
        if (d.state.frames.length !== 2 || d.name !== '걷기') note(where, '프레임이나 이름이 다름');
        return;
      }
      const n = i ? 4 : 1;
      if (d.state.frames.length !== n) note(where, `프레임 ${d.state.frames.length}장`);
      for (let f = 0; f < n; f++) if (!samePx(renderFrame(d.state, f), renderFrame(doc.state, f))) note(where, `${f + 1}번 프레임이 다름`);
    });
    drop();

    const pasteFile = async (file) => {
      const { doc: into } = app;
      const n = into.cursor;
      const dt = new DataTransfer();
      dt.items.add(file);
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      for (let i = 0; i < 50 && into.cursor === n; i++) await wait(20);
    };
    where = '밖에서 온 그림 붙여넣기';
    const target = load(sample());
    const before = target.state.layers.length;
    await pasteFile(files[0]);
    if (target.state.layers.length !== before + 1) note(where, '레이어가 생기지 않음');
    checkView();
    drop();

    where = '반투명 그림을 복사해 붙여넣기';
    const ghost = load(sample());
    const soft = makeCel(5, 3, 6, 4, Uint32Array.from({ length: 24 }, (_, i) => ((((i * 10 + 9) << 24) | (i * 0x0a0713)) >>> 0)));
    ghost.commit('반투명', updateLayer(ghost.state, ghost.layerId, (l) => withCel(l, 0, soft)));
    copied = null;
    app.run('copy');
    for (let i = 0; i < 50 && !copied; i++) await wait(10);
    // 시스템 클립보드처럼 캔버스를 한 번 거쳐 반투명한 색이 조금 달라지게 한다.
    const bitmap = await createImageBitmap(copied);
    const lossy = new OffscreenCanvas(bitmap.width, bitmap.height);
    lossy.getContext('2d').drawImage(bitmap, 0, 0);
    await pasteFile(new File([await lossy.convertToBlob()], '클립보드.png', { type: 'image/png' }));
    const twin = ghost.cel;
    if (ghost.cursor !== 2 || twin.x !== 5 || twin.y !== 3 || !samePx(twin.px, soft.px)) note(where, '원래 자리에 그대로 붙지 않음');
    drop();

    where = '시트 가져오기';
    const realOpen = window.showOpenFilePicker;
    window.showOpenFilePicker = async () => [{ kind: 'file', name: sheetFile.name, getFile: async () => sheetFile }];
    const n = app.docs.length;
    const job = app.run('import-sheet');
    for (let i = 0; i < 50 && !document.querySelector('.dialog'); i++) await wait(20);
    const set = (label, v) => {
      const input = document.querySelector(`.dialog [aria-label="${label}"]`);
      input.value = v;
      input.dispatchEvent(new Event('change'));
    };
    set('칸 폭', 24);
    set('칸 높이', 20);
    await closeDialogs('ok');
    await job;
    window.showOpenFilePicker = realOpen;
    open.push(...app.docs.slice(n));
    const cut = app.docs.at(-1);
    const source = sample({ frames: 5 });
    hidePaper(source);
    if (cut.state.frames.length !== 5) note(where, `프레임 ${cut.state.frames.length}장`);
    for (let f = 0; f < 5; f++) if (!samePx(renderFrame(cut.state, f), renderFrame(source.state, f))) note(where, `${f + 1}번 프레임이 다름`);
    if (sliceSheet(await readImage(sheetFile), { w: 24, h: 20 }).length !== 5) note(where, '칸 수가 다름');
    drop();

    where = '컬러 세트';
    const sets = app.sets.length;
    await app.openFile(new File(['GIMP Palette\nName: 시험\n#\n255 0 0 빨강\n0 0 255 파랑\n'], '시험.gpl'));
    if (app.sets.length !== sets + 1 || app.setColors.length !== 2) note(where, '팔레트를 읽지 못함');
    where = '깨진 파일';
    const count = problems.length;
    await app.openFile(new File(['엉터리'], '엉터리.dotart'));
    await app.openFile(new File(['엉터리'], '엉터리.png'));
    if (problems.length !== count + 2) note(where, '알림이 나오지 않음');
    problems.length = Math.min(problems.length, count);
  } catch (e) {
    note(where, e);
  }
  drop();

  window.showSaveFilePicker = realSave;
  delete navigator.clipboard.write;
  delete navigator.clipboard.read;
  offToast?.();
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onError);
  app.updateSettings(keep.settings);
  app.sets = keep.sets;
  app.setIndex = 0;
  app.saveSets();
  app.selectTool(keep.group);
  app.docs = keep.docs;
  app.doc = null;
  app.activate(keep.doc);
  localStorage.clear();
  for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
  if (reload) location.reload();
  return { ran, strokes, problems };
}
