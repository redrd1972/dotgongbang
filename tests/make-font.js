// 시험용 도트 글꼴(TTF)을 만든다. 글자 모양을 문자열로 주면 그 칸마다 네모를 하나씩 그린다.

import { ByteWriter, concat } from '../src/io/bytes.js';

const big = () => new ByteWriter(false);
const s16 = (v) => v & 0xffff;
const DOT = 100;

/**
 * @param {Record<string, string[]>} glyphs 글자 → 8줄의 모양('#'이 칠한 칸). 맨 아랫줄이 밑선 바로 위다.
 * 글자 크기 8px에서 한 칸이 1px이 된다.
 */
export function makeFont(glyphs) {
  const chars = Object.keys(glyphs).sort();
  const shapes = [['########', ...new Array(6).fill('#......#'), '########'], ...chars.map((c) => glyphs[c])];
  const count = shapes.length;
  const glyf = [];
  const loca = [0];
  for (const rows of shapes) {
    const dots = rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === '#' ? [[x * DOT, (rows.length - 1 - y) * DOT]] : [])));
    const w = big();
    const xs = dots.map((d) => d[0]);
    const ys = dots.map((d) => d[1]);
    w.u16(dots.length).u16(Math.min(...xs)).u16(Math.min(...ys)).u16(Math.max(...xs) + DOT).u16(Math.max(...ys) + DOT);
    dots.forEach((_, i) => w.u16(i * 4 + 3));
    w.u16(0);
    const points = dots.flatMap(([x, y]) => [[x, y], [x, y + DOT], [x + DOT, y + DOT], [x + DOT, y]]);
    points.forEach(() => w.u8(1));
    for (const axis of [0, 1]) points.forEach((p, i) => w.u16(s16(p[axis] - (i ? points[i - 1][axis] : 0))));
    while (w.length % 4) w.u8(0);
    glyf.push(w.done());
    loca.push(loca.at(-1) + w.length);
  }
  const most = Math.max(...shapes.map((r) => r.join('').replaceAll('.', '').length));

  const head = big().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(0).u16(8 * DOT).bytes(new Uint8Array(16)).u16(0).u16(0).u16(8 * DOT).u16(8 * DOT).u16(0).u16(8).u16(2).u16(1).u16(0);
  const hhea = big().u32(0x10000).u16(8 * DOT).u16(s16(-2 * DOT)).u16(0).u16(8 * DOT).u16(0).u16(0).u16(8 * DOT).u16(1).bytes(new Uint8Array(14)).u16(count);
  const maxp = big().u32(0x10000).u16(count).u16(most * 4).u16(most).u16(0).u16(0).u16(2).bytes(new Uint8Array(16));
  const hmtx = big();
  for (let i = 0; i < count; i++) hmtx.u16(8 * DOT).u16(0);
  const ends = [...chars.map((c) => c.codePointAt(0)), 0xffff];
  const n = ends.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const cmap = big().u16(0).u16(1).u16(3).u16(1).u32(12).u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(pow * 2).u16(Math.log2(pow)).u16(n * 2 - pow * 2);
  for (const c of ends) cmap.u16(c);
  cmap.u16(0);
  for (const c of ends) cmap.u16(c);
  ends.forEach((c, i) => cmap.u16(s16(c === 0xffff ? 1 : i + 1 - c)));
  for (let i = 0; i < n; i++) cmap.u16(0);
  const label = big();
  for (const c of 'DotTest') label.u16(c.charCodeAt(0));
  const name = big().u16(0).u16(4).u16(6 + 48);
  for (const id of [1, 2, 4, 6]) name.u16(3).u16(1).u16(0x409).u16(id).u16(label.length).u16(0);
  name.bytes(label.done());
  const os2 = big().u16(4).u16(8 * DOT).u16(400).u16(5).u16(0).bytes(new Uint8Array(20)).u16(0).bytes(new Uint8Array(10)).bytes(new Uint8Array(16)).text('TEST').u16(0x40).u16(ends[0]).u16(ends.at(-2)).u16(8 * DOT).u16(s16(-2 * DOT)).u16(0).u16(8 * DOT).u16(2 * DOT).u32(1).u32(0).u16(5 * DOT).u16(8 * DOT).u16(0).u16(32).u16(1);
  const post = big().u32(0x30000).bytes(new Uint8Array(28));
  const offsets = big();
  for (const at of loca) offsets.u32(at);

  const tables = { 'OS/2': os2.done(), cmap: cmap.done(), glyf: concat(glyf), head: head.done(), hhea: hhea.done(), hmtx: hmtx.done(), loca: offsets.done(), maxp: maxp.done(), name: name.done(), post: post.done() };
  const tags = Object.keys(tables);
  const sum = (b) => {
    let total = 0;
    for (let i = 0; i < b.length; i++) total = (total + b[i] * 2 ** (24 - (i % 4) * 8)) % 2 ** 32;
    return total;
  };
  const out = big().u32(0x10000).u16(tags.length).u16(128).u16(3).u16(tags.length * 16 - 128);
  let at = 12 + tags.length * 16;
  for (const t of tags) {
    out.text(t).u32(sum(tables[t])).u32(at).u32(tables[t].length);
    at += Math.ceil(tables[t].length / 4) * 4;
  }
  for (const t of tags) {
    out.bytes(tables[t]);
    while (out.length % 4) out.u8(0);
  }
  return out.done();
}
