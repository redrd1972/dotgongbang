import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { pack } from '../src/core/color.js';
import * as S from '../src/core/state.js';
import { Doc } from '../src/core/document.js';
import { renderFrame } from '../src/core/compositor.js';
import { encodeApng, encodePng, pngWithProject, projectInPng } from '../src/io/png.js';
import { encodeGif, lzwEncode, quantize } from '../src/io/gif.js';
import { readZip, writeZip } from '../src/io/zip.js';
import { loadProject, sameState, saveProject } from '../src/io/project.js';
import { loadAseprite } from '../src/io/aseprite.js';
import { buildSheet, sheetJson, sliceSheet, upscale } from '../src/io/sheet.js';
import { crc32, encodeText } from '../src/io/bytes.js';
import { SaveBlocked, saveFile } from '../src/io/platform.js';
import { paletteToGpl, parsePalette } from '../src/core/palette.js';
import { slimeState } from '../src/samples/slime.js';
import { makeAse } from './make-ase.js';

let seed = 11;
const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
const random = (w, h, colors) => Uint32Array.from({ length: w * h }, () => colors[rnd(colors.length)]);
const palette = (n, clear = false) => [...(clear ? [0] : []), ...Array.from({ length: n }, () => pack(rnd(256), rnd(256), rnd(256)))];

// ── 시험용 해독기(만드는 쪽과 따로 짠 것) ─────────────────────────

function decodePng(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let head;
  let plte;
  let trns = [];
  const data = [];
  while (at < bytes.length) {
    const n = v.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + n);
    assert.equal(v.getUint32(at + 8 + n), crc32(bytes.subarray(at + 4, at + 8 + n)), `${type} CRC`);
    if (type === 'IHDR') head = { w: v.getUint32(at + 8), h: v.getUint32(at + 12), depth: body[8], type: body[9] };
    if (type === 'PLTE') plte = body;
    if (type === 'tRNS') trns = body;
    if (type === 'IDAT') data.push(Buffer.from(body));
    at += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(data));
  const { w, h, depth } = head;
  const bpp = head.type === 6 ? 4 : 1;
  const stride = head.type === 6 ? w * 4 : Math.ceil((w * depth) / 8);
  const out = new Uint32Array(w * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) line[i] += f === 1 ? (line[i - bpp] ?? 0) : f === 2 ? prev[i] : 0;
    for (let x = 0; x < w; x++) {
      if (head.type === 6) out[y * w + x] = pack(...line.subarray(x * 4, x * 4 + 4));
      else {
        const i = (line[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        out[y * w + x] = pack(plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2], trns[i] ?? 255);
      }
    }
    prev = line;
  }
  return { ...head, px: out };
}

function lzwDecode(data, minSize, count) {
  const clear = 1 << minSize;
  const out = [];
  let size = minSize + 1;
  let table = [];
  const reset = () => {
    table = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
    size = minSize + 1;
  };
  reset();
  let bits = 0;
  let cur = 0;
  let prev = null;
  for (const b of data) {
    cur |= b << bits;
    bits += 8;
    while (bits >= size) {
      const code = cur & ((1 << size) - 1);
      cur >>>= size;
      bits -= size;
      if (code === clear) {
        reset();
        prev = null;
        continue;
      }
      if (code === clear + 1) {
        assert.equal(out.length, count);
        return out;
      }
      const entry = code < table.length ? table[code] : [...prev, prev[0]];
      assert.ok(entry, 'LZW 부호가 표에 없다');
      for (const i of entry) out.push(i);
      if (prev && table.length < 4096) {
        table.push([...prev, entry[0]]);
        if (table.length === 1 << size && size < 12) size++;
      }
      prev = entry;
    }
  }
  throw new Error('LZW 끝 표시가 없다');
}

function decodeGif(b) {
  const u16 = (i) => b[i] | (b[i + 1] << 8);
  const w = u16(6);
  const h = u16(8);
  let at = 13;
  let global = null;
  if (b[10] & 0x80) {
    const n = 2 << (b[10] & 7);
    global = b.subarray(at, at + n * 3);
    at += n * 3;
  }
  const frames = [];
  let canvas = new Uint32Array(w * h);
  let gce = null;
  let loop = false;
  const blocks = () => {
    const out = [];
    while (b[at]) {
      out.push(...b.subarray(at + 1, at + 1 + b[at]));
      at += 1 + b[at];
    }
    at++;
    return out;
  };
  for (;;) {
    const kind = b[at++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = b[at++];
      const data = blocks();
      if (label === 0xf9) gce = { dispose: (data[0] >> 2) & 7, clear: data[0] & 1 ? data[3] : -1, delay: data[1] | (data[2] << 8) };
      if (label === 0xff) loop = true;
      continue;
    }
    assert.equal(kind, 0x2c);
    const [x, y, fw, fh] = [u16(at), u16(at + 2), u16(at + 4), u16(at + 6)];
    const flags = b[at + 8];
    at += 9;
    let table = global;
    if (flags & 0x80) {
      const n = 2 << (flags & 7);
      table = b.subarray(at, at + n * 3);
      at += n * 3;
    }
    const min = b[at++];
    const idx = lzwDecode(blocks(), min, fw * fh);
    const before = canvas.slice();
    idx.forEach((i, k) => {
      if (i === gce.clear) return;
      canvas[(y + Math.floor(k / fw)) * w + x + (k % fw)] = pack(table[i * 3], table[i * 3 + 1], table[i * 3 + 2]);
    });
    frames.push({ px: canvas.slice(), delay: gce.delay });
    if (gce.dispose === 2) {
      canvas = before;
      for (let yy = y; yy < y + fh; yy++) canvas.fill(0, yy * w + x, yy * w + x + fw);
    }
  }
  return { w, h, frames, loop };
}

// ── 시험 ─────────────────────────────────────────────────────────

test('PNG: 색 수마다 다른 방식으로 저장해도 그대로 읽힌다', async () => {
  for (const [n, clear, depth] of [[1, false, 1], [2, false, 1], [3, false, 2], [9, true, 4], [200, true, 8], [2000, true, 8]]) {
    const colors = palette(n, clear);
    if (n > 100) colors.push(pack(10, 200, 30, 90), pack(1, 2, 3, 200));
    const px = random(37, 23, colors);
    const out = decodePng(await encodePng(px, 37, 23));
    assert.deepEqual([out.w, out.h, out.depth, out.type], [37, 23, depth, n > 256 ? 6 : 3]);
    assert.deepEqual(out.px, px);
  }
});

test('APNG: 첫 장은 보통 PNG로도 읽히고 장수와 길이가 적힌다', async () => {
  const colors = palette(5, true);
  const frames = [120, 80, 300].map((ms) => ({ px: random(9, 7, colors), ms }));
  const bytes = await encodeApng(frames, 9, 7, { loop: false });
  assert.deepEqual(decodePng(bytes).px, frames[0].px);
  const text = Buffer.from(bytes).toString('latin1');
  const v = new DataView(bytes.buffer);
  const actl = text.indexOf('acTL') + 4;
  assert.deepEqual([v.getUint32(actl), v.getUint32(actl + 4)], [3, 1]);
  assert.equal(text.split('fcTL').length - 1, 3);
});

test('GIF: LZW 표가 가득 차고 비워져도 원래대로 풀린다', () => {
  for (const min of [2, 5, 8]) {
    const idx = Uint8Array.from({ length: 40000 }, () => rnd(1 << min));
    const bytes = lzwEncode(idx, min);
    const flat = [];
    for (let at = 0; bytes[at]; at += 1 + bytes[at]) flat.push(...bytes.subarray(at + 1, at + 1 + bytes[at]));
    assert.deepEqual(lzwDecode(flat, min, idx.length), [...idx]);
  }
});

test('GIF: 바뀐 부분만 저장해도 프레임이 그대로다', () => {
  for (const clear of [false, true]) {
    const colors = palette(30, clear);
    const first = random(40, 30, colors);
    const second = first.slice();
    second[205] = colors.at(-1) === second[205] ? colors.at(-2) : colors.at(-1);
    const frames = [first, second, second, random(40, 30, colors)].map((px, i) => ({ px, ms: [85, 85, 85, 100][i] }));
    const out = decodeGif(encodeGif(frames, 40, 30));
    assert.equal(out.frames.length, 4);
    assert.ok(out.loop);
    out.frames.forEach((f, i) => assert.deepEqual(f.px, frames[i].px, `${i}번 프레임`));
    // 85ms 셋은 1/100초로 반올림해도 합이 맞아야 한다.
    assert.equal(out.frames.slice(0, 3).reduce((s, f) => s + f.delay, 0), 26);
  }
});

test('GIF: 색이 255개를 넘으면 가까운 색으로 줄인다', () => {
  const px = Uint32Array.from({ length: 64 * 64 }, (_, i) => pack((i % 64) * 4, Math.floor(i / 64) * 4, 128));
  const [frame] = decodeGif(encodeGif([{ px, ms: 100 }], 64, 64)).frames;
  let worst = 0;
  for (let i = 0; i < px.length; i++) for (const s of [0, 8, 16]) worst = Math.max(worst, Math.abs(((px[i] >>> s) & 255) - ((frame.px[i] >>> s) & 255)));
  assert.ok(worst < 26, `가장 큰 차이 ${worst}`);
  assert.equal(quantize(new Map([[pack(1, 1, 1), 5], [pack(200, 1, 1), 1]]), 8).length, 2);
});

test('ZIP: 한글 이름, 빈 파일, 압축 여부', async () => {
  const files = [
    { name: '그림/하나.txt', data: encodeText('가나다'.repeat(100)) },
    { name: 'empty', data: new Uint8Array(0) },
    { name: 'raw.bin', data: Uint8Array.from({ length: 300 }, () => rnd(256)), store: true },
  ];
  const zip = readZip(await writeZip(files));
  assert.deepEqual([...zip.keys()], files.map((f) => f.name));
  for (const f of files) assert.deepEqual(await zip.get(f.name)(), f.data);
  assert.throws(() => readZip(encodeText('아무 파일이나 넣으면 안 된다. 길이는 충분히 길다.')), /ZIP/);
});

test('프로젝트: 저장했다 열면 레이어·셀 연결·태그가 그대로다', async () => {
  const doc = new Doc(slimeState(), { name: '슬라임' });
  const face = S.flattenLayers(doc.state.layers).find((e) => e.layer.name === '얼굴').layer;
  doc.commit('효과', S.updateLayer(doc.state, face.id, { outline: { on: true, size: 1, color: pack(1, 2, 3), round: true }, tint: { on: false, color: pack(9, 9, 9) }, blend: 'overlay', label: 3 }));
  doc.selectLayer(face.id);
  doc.selectFrame(4);
  const bytes = await saveProject(doc, { name: '내 색', colors: [pack(1, 2, 3)] });
  const back = await loadProject(bytes);
  assert.ok(sameState(doc.state, back.state));
  assert.equal(back.frame, 4);
  assert.equal(S.findLayer(back.state, back.layerId).layer.name, '얼굴');
  assert.deepEqual(back.colorSet.colors, [pack(1, 2, 3)]);
  const shadow = S.flattenLayers(back.state.layers).find((e) => e.layer.name === '그림자').layer;
  assert.equal(shadow.cels[0], shadow.cels[1]);
  assert.notEqual(shadow.cels[0], shadow.cels[2]);
  for (let f = 0; f < 8; f++) assert.deepEqual(renderFrame(back.state, f), renderFrame(doc.state, f));
  const preview = await readZip(bytes).get('preview.png')();
  assert.deepEqual(decodePng(preview).px, renderFrame(doc.state, 0));
});

test('프로젝트: 엉뚱하거나 깨진 파일은 이유를 알려 준다', async () => {
  await assert.rejects(async () => loadProject(await writeZip([{ name: 'a.txt', data: encodeText('x') }])), /도트공방 프로젝트/);
  const newer = await writeZip([{ name: 'project.json', data: encodeText(JSON.stringify({ app: 'dotgongbang', version: 99 })) }]);
  await assert.rejects(() => loadProject(newer), /새로운 버전/);
  const bad = await writeZip([{ name: 'project.json', data: encodeText(JSON.stringify({ app: 'dotgongbang', version: 1, w: -3, h: 8, frames: [{ ms: 1 }], layers: [], cels: [] })) }]);
  await assert.rejects(() => loadProject(bad), /폭/);
  const bytes = await saveProject(new Doc(slimeState()));
  bytes[Math.floor(bytes.length / 2)] ^= 255;
  await assert.rejects(() => loadProject(bytes));
});

test('Aseprite: 32·16·8비트 파일의 레이어, 폴더, 연결된 셀, 태그', async () => {
  for (const depth of [32, 16, 8]) {
    const { state, colors } = await loadAseprite(await makeAse(depth));
    const c = depth === 16 ? pack(90, 90, 90) : pack(255, 0, 0);
    assert.deepEqual([state.w, state.h, state.frames.map((f) => f.ms)], [4, 3, [100, 250]]);
    assert.deepEqual(colors, [pack(0, 0, 0), pack(9, 9, 9), pack(255, 0, 0)]);
    assert.deepEqual(state.tags.map(({ name, from, to, dir, color }) => ({ name, from, to, dir, color })), [{ name: '걷기', from: 0, to: 1, dir: 'pingpong', color: '#0a141e' }]);
    assert.deepEqual(state.layers.map((l) => l.name), ['바탕', '묶음', '위']);
    const [base, folder, top] = state.layers;
    assert.equal(base.cels[0], base.cels[1]);
    assert.deepEqual(S.celPixels(base.cels[0], 4, 3), Uint32Array.of(0, 0, 0, 0, 0, c, 0, 0, 0, 0, c, 0));
    assert.equal(folder.visible, false);
    assert.equal(top.locked, true);
    const [inner] = folder.children;
    assert.deepEqual([inner.blend, inner.opacity, inner.cels[1]], ['multiply', 50, null]);
    assert.deepEqual([...S.celPixels(inner.cels[0], 4, 3)].slice(0, 4), [c, c, 0, 0]);
    assert.equal(S.celPixel(top.cels[1], 3, 2) >>> 24, 128);
  }
  await assert.rejects(() => loadAseprite(new Uint8Array(200)), /Aseprite/);
});

test('스프라이트 시트: 늘어놓고 다시 자르면 원래 그림', () => {
  const colors = palette(6, true);
  const images = Array.from({ length: 5 }, () => {
    const px = random(6, 4, colors);
    px[0] = colors[1];
    return px;
  });
  const sheet = buildSheet(images, 6, 4, { columns: 3, border: 2, gap: 1 });
  assert.deepEqual([sheet.w, sheet.h, sheet.cols, sheet.rows], [2 + 18 + 2 + 2, 2 + 8 + 1 + 2, 3, 2]);
  const cells = sliceSheet(sheet, { w: 6, h: 4, x: 2, y: 2, gap: 1 });
  assert.equal(cells.length, 5);
  cells.forEach((c, i) => assert.deepEqual(S.celPixels(c, 6, 4), images[i]));
  const info = sheetJson('걷기', sheet, images.map(() => ({ ms: 80 })), [{ name: 'a', from: 0, to: 2, dir: 'forward', color: '#fff' }], '걷기.png');
  assert.deepEqual(info.frames['걷기 4.png'].frame, { x: 9, y: 7, w: 6, h: 4 });
  assert.equal(info.meta.frameTags[0].direction, 'forward');
  const big = upscale(images[0], 6, 4, 3);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 18; x++) assert.equal(big[y * 18 + x], images[0][Math.floor(y / 3) * 6 + Math.floor(x / 3)]);
});

test('claude.ai 안에서 저장: 확장자를 맞추고, 거절은 취소로, 막혀 있으면 오류로 다룬다', async () => {
  const frame = {};
  globalThis.window = { self: frame, top: null, claude: { use: async () => frame.downloads } };
  try {
    const got = [];
    frame.downloads = { save: async (r) => got.push([r.filename, r.data.size]) };
    const data = encodeText('abc');
    assert.deepEqual(await saveFile('그림.dotart', async () => data), { handle: null, name: '그림.dotart.zip' });
    assert.equal((await saveFile('그림.gif', data)).name, '그림.gif');
    assert.equal((await saveFile('내 색.gpl', data)).name, '내 색.gpl.txt');
    assert.deepEqual(got, [['그림.dotart.zip', 3], ['그림.gif', 3], ['내 색.gpl.txt', 3]]);
    const refuse = (code) => { frame.downloads = { save: async () => Promise.reject({ code, message: code }) }; };
    refuse('declined');
    assert.equal(await saveFile('그림.gif', data), null);
    refuse('rate_limited');
    await assert.rejects(saveFile('그림.gif', data), /잠시 뒤에/);
    // 막혀 있으면 저장하려던 내용을 돌려받아 다른 길로 건질 수 있어야 한다.
    const blocked = (e) => e instanceof SaveBlocked && e.data === data;
    refuse('unavailable');
    await assert.rejects(saveFile('그림.gif', data), blocked);
    frame.downloads = null;
    await assert.rejects(saveFile('그림.gif', data), blocked);
  } finally {
    delete globalThis.window;
  }
});

test('저장: 전에 저장한 파일에 쓸 수 없으면 다시 묻고, 그래도 안 되면 내려받는다', async () => {
  const data = encodeText('abc');
  const error = (name) => Object.assign(new Error(name), { name });
  const file = (name, { fail, ask = 'granted' } = {}) => ({
    name,
    got: [],
    queryPermission: async () => 'prompt',
    requestPermission: async () => ask,
    async createWritable() {
      if (fail) throw error(fail);
      return { write: async (b) => this.got.push(b.length), close: async () => {} };
    },
  });
  const win = { showSaveFilePicker: null };
  win.self = win.top = win;
  const links = [];
  globalThis.window = win;
  globalThis.document = { createElement: () => ({ click() { links.push(this.download); }, remove() {} }), body: { append() {} } };
  const warn = console.warn;
  console.warn = () => {};
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms >= 30000 ? 0 : timer(fn, ms, ...rest));
  try {
    const picked = file('새 자리.dotart');
    let asked = 0;
    let lost = 0;
    let made = 0;
    const save = (handle) => saveFile('그림.dotart', async () => { made++; return data; }, { handle, onLost: () => lost++ });
    win.showSaveFilePicker = async () => { asked++; return picked; };
    const good = file('그림.dotart');
    assert.deepEqual([(await save(good)).handle === good, good.got, asked, lost], [true, [3], 0, 0]);
    // 지워진 파일, 브라우저가 쓰기를 막은 파일, 허락하지 않은 파일
    for (const bad of [file('a', { fail: 'NotFoundError' }), file('b', { fail: 'AbortError' }), file('c', { ask: 'denied' })]) {
      made = 0;
      assert.equal((await save(bad)).handle, picked);
      assert.equal(made, 1, '내용은 한 번만 만든다');
    }
    assert.deepEqual([asked, lost], [3, 3]);
    win.showSaveFilePicker = async () => { throw error('AbortError'); };
    assert.equal(await save(null), null, '저장 창에서 취소');
    assert.deepEqual(links, []);
    win.showSaveFilePicker = async () => file('막힌 자리.dotart', { fail: 'AbortError' });
    assert.deepEqual(await save(null), { handle: null, name: '그림.dotart' });
    win.showSaveFilePicker = async () => { throw error('SecurityError'); };
    assert.deepEqual(await save(null), { handle: null, name: '그림.dotart' });
    assert.deepEqual(links, ['그림.dotart', '그림.dotart']);
  } finally {
    globalThis.setTimeout = timer;
    console.warn = warn;
    delete globalThis.window;
    delete globalThis.document;
  }
});

test('PNG에 프로젝트를 함께 넣고 다시 꺼낸다', async () => {
  const doc = new Doc(slimeState(), { name: '슬라임' });
  const { w, h } = doc.state;
  const plain = await encodePng(renderFrame(doc.state, 0), w, h);
  const zip = await saveProject(doc);
  const png = pngWithProject(plain, zip);
  assert.equal(projectInPng(plain), null);
  assert.equal(projectInPng(encodeText('그림이 아닌 파일')), null);
  assert.equal(projectInPng(png.slice(0, png.length - 40)), null);
  const back = await loadProject(projectInPng(png));
  assert.ok(sameState(back.state, doc.state));
});

test('팔레트: 내보낸 .gpl은 이름에 .txt가 붙어도 다시 읽힌다', () => {
  const set = { name: '내 색', colors: [pack(1, 2, 3), pack(250, 128, 0)] };
  const again = parsePalette('내 색.gpl.txt', encodeText(paletteToGpl(set)));
  assert.deepEqual([...again.colors], set.colors);
  assert.equal(again.name, '내 색');
});
