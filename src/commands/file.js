// 파일 메뉴: 신규, 열기, 저장, 가져오기, 내보내기

import { APP_NAME } from '../name.js';
import { Doc } from '../core/document.js';
import { createState } from '../core/state.js';
import { resizeCanvas, scaleImage } from '../core/ops.js';
import { renderFrame } from '../core/compositor.js';
import { paletteToGpl, parsePalette } from '../core/palette.js';
import { safeFileName } from '../core/util.js';
import { encodeText } from '../io/bytes.js';
import { encodeApng, encodePng, pngWithProject, projectInPng } from '../io/png.js';
import { encodeGif } from '../io/gif.js';
import { writeZip } from '../io/zip.js';
import { EXT, loadProject, saveProject } from '../io/project.js';
import { loadAseprite } from '../io/aseprite.js';
import { buildSheet, sheetJson, sliceSheet, upscale } from '../io/sheet.js';
import { readFrames, readImage, stateFromFrames } from '../io/image.js';
import { FONT_FILES } from '../io/fonts.js';
import { SaveBlocked, pickFiles, saveFile } from '../io/platform.js';
import { confirmDialog, openDialog } from '../ui/dialog.js';
import { h } from '../ui/dom.js';
import { newDialog } from '../ui/dialogs/new.js';
import { blockedDialog } from '../ui/dialogs/blocked.js';
import { canvasSizeDialog, imageSizeDialog } from '../ui/dialogs/resize.js';
import { FORMATS, exportDialog, sheetDialog } from '../ui/dialogs/export.js';
import { slimeState } from '../samples/slime.js';
import { pasteLayers } from './edit.js';

const IMAGES = ['.png', '.gif', '.webp', '.jpg', '.jpeg', '.bmp', '.apng'];
const PALETTES = ['.gpl', '.pal', '.hex', '.act', '.txt'];
const DOCS = [EXT, '.zip', '.ase', '.aseprite', ...IMAGES];

const baseName = (name) => name.replace(/(\.dotart)?\.[^.]+$/, '') || name;
const extOf = (name) => name.slice(name.lastIndexOf('.')).toLowerCase();

export function fileCommands(app) {
  /** 열린 그림과 겹치지 않는 '일러스트N' */
  let count = 1;
  const nextNumber = () => {
    for (const d of app.docs) count = Math.max(count, Number(d.name.match(/^일러스트(\d+)$/)?.[1] ?? 0) + 1);
    return count;
  };

  const guard = async (what, fn) => {
    try {
      return await fn();
    } catch (e) {
      console.error(e);
      app.toast(`${what}: ${e?.message || '알 수 없는 오류'}`, 'error');
      return null;
    }
  };

  // ── 열기 ─────────────────────────────────────────────────────

  const openProject = async (bytes, name, handle) => {
    const p = await loadProject(bytes);
    const doc = new Doc(p.state, { name, label: '열기', file: handle ? { handle } : null });
    if (p.layerId) doc.selectLayer(p.layerId);
    doc.selectFrame(p.frame);
    if (p.symmetry) doc.symmetry = p.symmetry;
    // 저장할 때 쓰던 컬러 세트가 여기에 없으면 함께 들여온다.
    if (p.colorSet?.colors?.length && !app.sets.some((s) => s.name === p.colorSet.name)) {
      app.sets.push(p.colorSet);
      app.saveSets();
    }
    return doc;
  };

  /** 글꼴을 목록에 넣고 바로 그 글꼴로 바꾼다. 글자를 쓰는 중이면 쓰던 글자도 바뀐다. */
  const addFont = async (file) => {
    const name = file.name.replace(/\.[^.]+$/, '');
    const { id, kept } = await app.fonts.add(name, await file.arrayBuffer());
    if (app.session?.setFont) app.session.setFont(id);
    else app.updateSettings({ text: { ...app.settings.text, font: id } });
    app.toast(kept ? `텍스트 글꼴을 ‘${name}’(으)로 바꿨습니다.` : `텍스트 글꼴을 ‘${name}’(으)로 바꿨습니다. 저장 공간이 모자라 다음에 열 때는 다시 추가해야 합니다.`);
  };

  app.openFile = (file, handle = null) =>
    guard(`‘${file.name}’을(를) 열지 못했습니다`, async () => {
      const ext = extOf(file.name);
      const name = baseName(file.name);
      if (PALETTES.includes(ext)) {
        app.addSet(parsePalette(file.name, new Uint8Array(await file.arrayBuffer())));
        app.layout.show('colorset');
        return null;
      }
      if (FONT_FILES.includes(ext)) {
        await addFont(file);
        return null;
      }
      let doc;
      const inside = ext === '.png' ? projectInPng(new Uint8Array(await file.arrayBuffer())) : null;
      if (inside) doc = await openProject(inside, name, null);
      else if (ext === EXT || ext === '.zip') doc = await openProject(new Uint8Array(await file.arrayBuffer()), name, ext === EXT ? handle : null);
      else if (ext === '.ase' || ext === '.aseprite') {
        const { state, colors } = await loadAseprite(new Uint8Array(await file.arrayBuffer()));
        doc = new Doc(state, { name, label: '열기' });
        if (colors?.length > 1) app.addSet({ name: `${name}의 색`, colors: [...new Set(colors)] });
      } else {
        const img = await readFrames(file);
        if (Math.max(img.w, img.h) > 4096) throw new Error('한 변이 4096px를 넘는 그림은 열 수 없습니다.');
        doc = new Doc(stateFromFrames(img), { name, label: '열기' });
      }
      app.addDoc(doc);
      return doc;
    });

  // ── 저장 ─────────────────────────────────────────────────────

  const project = (doc) => saveProject(doc, { name: app.set.name, colors: app.setColors });

  /** 파일 저장이 막힌 화면이면 그림을 창에 띄워 직접 저장하게 한다. picture: () => { data, type, project } */
  const store = async (name, bytes, options, picture) => {
    try {
      return await saveFile(name, bytes, options);
    } catch (e) {
      if (!(e instanceof SaveBlocked)) throw e;
      await blockedDialog(await picture?.(e.data));
      return null;
    }
  };

  const save = (doc, as) =>
    guard('저장하지 못했습니다', async () => {
      const { state } = doc;
      const options = {
        description: `${APP_NAME} 프로젝트`,
        handle: as ? null : (doc.file?.handle ?? null),
        onLost: () => app.toast('전에 저장한 파일에 쓸 수 없어 저장할 곳을 다시 고릅니다.'),
      };
      const picture = async (data) => ({ data: pngWithProject(await encodePng(renderFrame(state, doc.frame, { skipDraft: true }), state.w, state.h), data), type: 'image/png', project: true });
      const out = await store(safeFileName(doc.name) + EXT, () => project(doc), options, picture);
      if (!out) return false;
      if (out.handle) {
        doc.file = { handle: out.handle };
        doc.name = baseName(out.name);
      }
      // 저장하는 사이에 더 그렸으면 그 부분은 아직 저장되지 않은 것이다.
      doc.saved = state;
      doc.emit('state', { label: null });
      app.toast(out.handle ? `‘${out.name}’에 저장했습니다.` : `다운로드 폴더에 ‘${out.name}’(으)로 저장했습니다.`);
      return true;
    });

  app.closeDoc = async (doc) => {
    if (doc.modified) {
      app.activate(doc);
      const answer = await openDialog({
        title: '닫기',
        width: 380,
        body: h('p.message', `‘${doc.name}’의 변경 내용을 저장할까요?`),
        buttons: [
          { label: '저장', value: 'save', primary: true },
          { label: '저장 안 함', value: 'drop' },
          { label: '취소', value: null },
        ],
      });
      if (!answer || (answer === 'save' && !(await save(doc, false)))) return false;
    }
    app.removeDoc(doc);
    return true;
  };

  // ── 내보내기 ─────────────────────────────────────────────────

  const runExport = async (format) => {
    const { doc } = app;
    const o = await exportDialog(doc, format);
    if (!o) return;
    await guard('내보내지 못했습니다', async () => {
      const { state } = doc;
      const name = safeFileName(doc.name);
      const k = o.scale;
      const frames = [];
      for (let f = o.from; f <= o.to; f++) {
        frames.push({ px: renderFrame(state, f, { skipPaper: !o.paper, skipDraft: true }), ms: state.frames[f].ms });
      }
      const w = state.w * k;
      const ht = state.h * k;
      const big = (px) => upscale(px, state.w, state.h, k);
      const make = {
        png: () => encodePng(big(frames[0].px), w, ht),
        gif: async () => encodeGif(frames.map((f) => ({ px: big(f.px), ms: f.ms })), w, ht, { loop: o.loop }),
        apng: () => encodeApng(frames.map((f) => ({ px: big(f.px), ms: f.ms })), w, ht, { loop: o.loop }),
        frames: async () => {
          const digits = Math.max(4, String(o.to + 1).length);
          const files = await Promise.all(
            frames.map(async (f, i) => ({ name: `${name}_${String(i + 1).padStart(digits, '0')}.png`, data: await encodePng(big(f.px), w, ht), store: true })),
          );
          return writeZip(files);
        },
        sheet: async () => {
          const sheet = buildSheet(frames.map((f) => f.px), state.w, state.h, o);
          const png = await encodePng(upscale(sheet.px, sheet.w, sheet.h, k), sheet.w * k, sheet.h * k);
          if (!o.json) return png;
          const scaled = { w: sheet.w * k, h: sheet.h * k, boxes: sheet.boxes.map((b) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k })) };
          const tags = state.tags.filter((t) => t.to >= o.from && t.from <= o.to).map((t) => ({ ...t, from: Math.max(0, t.from - o.from), to: Math.min(o.to, t.to) - o.from }));
          const info = sheetJson(name, scaled, frames, tags, `${name}.png`, k);
          return writeZip([
            { name: `${name}.png`, data: png, store: true },
            { name: `${name}.json`, data: encodeText(JSON.stringify(info, null, 1)) },
          ]);
        },
      }[o.format];
      const zipped = o.format === 'sheet' && o.json;
      const suffix = k > 1 ? `_${k}x` : '';
      const file = name + (o.format === 'sheet' ? '_sheet' : '') + suffix + (zipped ? '.zip' : FORMATS[o.format].ext);
      const type = zipped || o.format === 'frames' ? null : o.format === 'gif' ? 'image/gif' : 'image/png';
      const out = await store(file, make, { description: zipped ? '스프라이트 시트와 좌표 파일' : FORMATS[o.format].name }, type && ((data) => ({ data, type })));
      if (out) app.toast(`‘${out.name}’(으)로 내보냈습니다.`);
    });
  };
  const exporter = (id, label, format, extra = {}) => ({
    id, label, ...extra, run: () => runExport(format ?? (app.doc.state.frames.length > 1 ? 'gif' : 'png')),
  });

  // ── 붙여넣기(밖에서 온 그림) ─────────────────────────────────

  const pasteBlob = (blob) => guard('붙여 넣지 못했습니다', async () => pasteLayers(app, await readImage(blob)));

  window.addEventListener('paste', (e) => {
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    e.preventDefault();
    if (!app.doc) return;
    app.finishSession();
    if (item) pasteBlob(item.getAsFile());
    else pasteLayers(app);
  });
  app.pasteFromMenu = async () => {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return pasteBlob(await item.getType(type));
      }
    } catch {
      // 시스템 클립보드를 읽을 수 없으면 프로그램 안에서 복사한 것을 쓴다.
    }
    return pasteLayers(app);
  };

  // ── 끌어다 놓기 ──────────────────────────────────────────────

  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const items = [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');
    const list = await Promise.all(
      items.map(async (i) => {
        const file = i.getAsFile();
        const handle = await i.getAsFileSystemHandle?.().catch(() => null);
        return { file, handle: handle?.kind === 'file' ? handle : null };
      }),
    );
    for (const { file, handle } of list) if (file) await app.openFile(file, handle);
  });

  // ── 복구 ─────────────────────────────────────────────────────

  const recover = async (quiet) => {
    const list = (await app.autosave?.leftovers(quiet ? 60000 : 0)) ?? [];
    if (!list.length) {
      if (!quiet) app.toast('복구할 그림이 없습니다.');
      return;
    }
    const picks = list.map((e) => {
      const box = h('input', { type: 'checkbox', checked: true });
      const time = new Date(e.time).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return { e, box, el: h('label.check.recover', box, h('span', h('b', e.name), ` ${e.w} × ${e.h}px${e.frames > 1 ? `, ${e.frames}프레임` : ''}`), h('span.dim', time)) };
    });
    const answer = await openDialog({
      title: '저장하지 않은 그림 복구',
      width: 420,
      body: [h('p.message', '지난번에 저장하지 않고 끝난 그림이 있습니다.'), h('div.recover-list.scroll', picks.map((p) => p.el))],
      buttons: [
        { label: '고른 그림 열기', value: 'open', primary: true },
        { label: '모두 지우기', value: 'drop' },
        { label: '나중에', value: null },
      ],
    });
    if (!answer) return;
    if (answer === 'drop' && !(await confirmDialog('모두 지우기', '자동 저장된 그림을 모두 지울까요? 되돌릴 수 없습니다.', { ok: '지우기' }))) return;
    for (const { e, box } of picks) {
      if (answer === 'open') {
        if (!box.checked) continue;
        const doc = await guard('복구하지 못했습니다', () => openProject(e.data, e.name, null));
        if (!doc) continue;
        doc.saved = null;
        app.addDoc(doc);
        doc.emit('state', { label: null });
        await app.autosave.save().catch(() => {});
      }
      await app.autosave.remove(e.id);
    }
  };

  return [
    {
      id: 'file-new', label: '신규…', icon: 'new', key: ['Ctrl+KeyN', 'Ctrl+Alt+KeyN'], global: true, whileTyping: true,
      run: async () => {
        const o = await newDialog(nextNumber());
        if (!o) return;
        app.addDoc(new Doc(createState(o), { name: o.name }));
      },
    },
    {
      id: 'file-open', label: '열기…', icon: 'open', key: 'Ctrl+KeyO', global: true, whileTyping: true,
      run: async () => {
        for (const { file, handle } of await pickFiles({ accept: [...DOCS, ...PALETTES, ...FONT_FILES], description: '그림과 프로젝트' })) await app.openFile(file, handle);
      },
    },
    { id: 'sample', label: '예제 그림 열기', icon: 'film', global: true, run: () => app.addDoc(new Doc(slimeState(), { name: '통통 슬라임', label: '예제' })) },
    { id: 'file-recover', label: '저장하지 않은 그림 복구…', icon: 'history', global: true, run: (quiet = false) => recover(quiet) },
    { id: 'file-close', label: '닫기', key: ['Ctrl+KeyW', 'Ctrl+F4'], run: () => app.closeDoc(app.doc) },
    { id: 'file-save', label: '저장', icon: 'save', key: 'Ctrl+KeyS', whileTyping: true, run: () => save(app.doc, false) },
    { id: 'file-save-as', label: '다른 이름으로 저장…', key: ['Shift+Alt+KeyS', 'Ctrl+Shift+KeyS'], whileTyping: true, run: () => save(app.doc, true) },
    {
      id: 'import-image', label: '화상을 레이어로…', icon: 'image',
      run: async () => {
        const files = await pickFiles({ accept: IMAGES, description: '그림' });
        for (const { file } of files) await guard(`‘${file.name}’을(를) 가져오지 못했습니다`, async () => pasteLayers(app, await readImage(file), '화상 가져오기'));
      },
    },
    {
      id: 'import-sheet', label: '스프라이트 시트…', icon: 'grid', global: true,
      run: async () => {
        const [picked] = await pickFiles({ accept: IMAGES, description: '그림', multiple: false });
        if (!picked) return;
        await guard('가져오지 못했습니다', async () => {
          const img = await readImage(picked.file);
          const o = await sheetDialog(img);
          if (!o) return;
          const cels = sliceSheet(img, o);
          const base = createState({ w: o.w, h: o.h, frames: cels.length, fps: Math.max(1, Math.round(1000 / o.ms)), paper: null });
          const state = { ...base, frames: base.frames.map((f) => ({ ...f, ms: o.ms })), layers: [{ ...base.layers[0], cels: cels.map((c) => (c.w ? c : null)) }] };
          app.addDoc(new Doc(state, { name: baseName(picked.file.name), label: '시트 가져오기' }));
        });
      },
    },
    {
      id: 'font-add', label: '텍스트 글꼴 파일…', icon: 'text', global: true, session: 'keep',
      run: async () => {
        for (const { file } of await pickFiles({ accept: FONT_FILES, description: '글꼴' })) await app.openFile(file);
      },
    },
    exporter('export', '내보내기…', null, { icon: 'export', key: 'Ctrl+Shift+KeyX' }),
    exporter('export-png', '현재 프레임을 화상으로 (PNG)…', 'png', { icon: 'image' }),
    exporter('export-gif', '애니메이션 GIF…', 'gif', { icon: 'film' }),
    exporter('export-apng', '애니메이션 PNG (APNG)…', 'apng'),
    exporter('export-sheet', '스프라이트 시트…', 'sheet', { icon: 'grid' }),
    exporter('export-frames', '연번 화상 (ZIP)…', 'frames'),
    {
      id: 'canvas-size', label: '캔버스 사이즈 변경…',
      run: async () => {
        const { doc } = app;
        const o = await canvasSizeDialog(doc);
        if (!o || (o.w === doc.w && o.h === doc.h)) return;
        doc.commit('캔버스 사이즈 변경', resizeCanvas(doc.state, o.w, o.h, o.dx, o.dy));
        doc.symmetry = { x: o.w / 2, y: o.h / 2 };
        app.view.fit();
      },
    },
    {
      id: 'image-size', label: '이미지 크기 변경…',
      run: async () => {
        const { doc } = app;
        const o = await imageSizeDialog(doc);
        if (!o || (o.w === doc.w && o.h === doc.h)) return;
        doc.commit('이미지 크기 변경', scaleImage(doc.state, o.w, o.h, o.smooth));
        doc.symmetry = { x: o.w / 2, y: o.h / 2 };
        app.view.fit();
      },
    },
    {
      id: 'palette-import', label: '컬러 세트 가져오기…', global: true, session: 'keep',
      run: async () => {
        for (const { file } of await pickFiles({ accept: PALETTES, description: '팔레트' })) await app.openFile(file);
      },
    },
    {
      id: 'palette-export', label: '컬러 세트 내보내기…', global: true, session: 'keep',
      run: () => guard('내보내지 못했습니다', () => store(`${safeFileName(app.set.name)}.gpl`, encodeText(paletteToGpl(app.set)), { description: 'GIMP 팔레트' })),
    },
    {
      id: 'pick-images', label: '참고 그림 열기…', global: true, session: 'keep',
      run: async () => (await pickFiles({ accept: IMAGES, description: '그림' })).map((p) => p.file),
    },
  ];
}

