// PNG · APNG 만들기. 256색 이하이면 색 번호 방식으로 줄여 저장한다.

import { ByteWriter, bytesOf, concat, crc32, deflate, encodeText } from './bytes.js';

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

function chunk(type, data = new Uint8Array(0)) {
  const name = encodeText(type);
  return new ByteWriter(false).u32(data.length).bytes(name).bytes(data).u32(crc32(name, data)).done();
}

/** 모든 그림에 쓰인 색이 256개 이하면 색표를 돌려준다. 투명한 색을 앞에 모은다. */
function buildPalette(images) {
  const seen = new Set();
  for (const px of images) {
    let prev = -1;
    for (let i = 0; i < px.length; i++) {
      let c = px[i];
      if (c === prev) continue;
      prev = c;
      if (c >>> 24 === 0) c = 0;
      seen.add(c);
      if (seen.size > 256) return null;
    }
  }
  const colors = [...seen].sort((a, b) => (a >>> 24) - (b >>> 24));
  return { colors, index: new Map(colors.map((c, i) => [c, i])) };
}

function packIndexed(px, w, h, palette) {
  const n = palette.colors.length;
  const depth = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
  const stride = Math.ceil((w * depth) / 8);
  const out = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1) + 1;
    for (let x = 0; x < w; x++) {
      const c = px[y * w + x];
      const i = palette.index.get(c >>> 24 === 0 ? 0 : c);
      out[row + ((x * depth) >> 3)] |= i << (8 - depth - ((x * depth) & 7));
    }
  }
  return { depth, data: out };
}

/** 줄마다 가장 잘 줄어들 것 같은 필터를 고른다. */
function packRgba(px, w, h) {
  const src = bytesOf(px);
  const stride = w * 4;
  const out = new Uint8Array((stride + 1) * h);
  const line = [new Uint8Array(stride), new Uint8Array(stride), new Uint8Array(stride)];
  for (let y = 0; y < h; y++) {
    const at = y * stride;
    const score = [0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const v = src[at + i];
      const left = i >= 4 ? src[at + i - 4] : 0;
      const up = y ? src[at + i - stride] : 0;
      const tries = [v, v - left, v - up];
      for (let k = 0; k < 3; k++) {
        const b = tries[k] & 255;
        line[k][i] = b;
        score[k] += b < 128 ? b : 256 - b;
      }
    }
    const best = score.indexOf(Math.min(...score));
    out[y * (stride + 1)] = best;
    out.set(line[best], y * (stride + 1) + 1);
  }
  return out;
}

function header(w, h, palette) {
  const n = palette?.colors.length ?? 0;
  const depth = !palette ? 8 : n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
  const parts = [chunk('IHDR', new ByteWriter(false).u32(w).u32(h).u8(depth, palette ? 3 : 6, 0, 0, 0).done())];
  if (palette) {
    parts.push(chunk('PLTE', Uint8Array.from(palette.colors.flatMap((c) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255]))));
    const clear = palette.colors.filter((c) => c >>> 24 < 255).length;
    if (clear) parts.push(chunk('tRNS', Uint8Array.from(palette.colors.slice(0, clear).map((c) => c >>> 24))));
  }
  return parts;
}

const pixels = async (px, w, h, palette) => deflate(palette ? packIndexed(px, w, h, palette).data : packRgba(px, w, h));

export async function encodePng(px, w, h) {
  const palette = buildPalette([px]);
  return concat([SIGNATURE, ...header(w, h, palette), chunk('IDAT', await pixels(px, w, h, palette)), chunk('IEND')]);
}

// 우리만 쓰는 칸. 이름의 대소문자가 뜻을 가진다: 다른 프로그램은 무시하고, 그림을 고쳐 저장할 때는 버린다.
const PROJECT = 'doTG';

/** PNG 안에 프로젝트 파일을 함께 넣는다. 보기에는 보통 그림이고, 이 프로그램으로 열면 레이어까지 돌아온다. */
export function pngWithProject(png, project) {
  const end = png.length - 12;
  return concat([png.subarray(0, end), chunk(PROJECT, project), png.subarray(end)]);
}

/** PNG에 들어 있는 프로젝트 파일. 없으면 null */
export function projectInPng(bytes) {
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 12 <= bytes.length; ) {
    const size = view.getUint32(at);
    const start = at + 8;
    if (String.fromCharCode(...bytes.subarray(at + 4, start)) === PROJECT) return start + size <= bytes.length ? bytes.slice(start, start + size) : null;
    at = start + size + 4;
  }
  return null;
}

/** frames: [{px, ms}] — 움직이는 PNG. 반투명과 전체 색을 그대로 담는다. */
export async function encodeApng(frames, w, h, { loop = true } = {}) {
  const palette = buildPalette(frames.map((f) => f.px));
  const parts = [SIGNATURE, ...header(w, h, palette)];
  parts.push(chunk('acTL', new ByteWriter(false).u32(frames.length).u32(loop ? 0 : 1).done()));
  let seq = 0;
  for (let i = 0; i < frames.length; i++) {
    const { px, ms } = frames[i];
    parts.push(chunk('fcTL', new ByteWriter(false).u32(seq++).u32(w).u32(h).u32(0).u32(0).u16(Math.min(65535, ms)).u16(1000).u8(0, 0).done()));
    const data = await pixels(px, w, h, palette);
    if (i === 0) parts.push(chunk('IDAT', data));
    else parts.push(chunk('fdAT', new ByteWriter(false).u32(seq++).bytes(data).done()));
  }
  parts.push(chunk('IEND'));
  return concat(parts);
}
