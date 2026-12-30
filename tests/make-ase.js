// 시험용 Aseprite 파일: 4×3, 두 프레임, 폴더와 연결된 셀과 태그가 하나씩 있다.

import { ByteWriter, deflate, encodeText } from '../src/io/bytes.js';

/** depth: 32(RGBA) · 16(회색) · 8(색 번호) */
export async function makeAse(depth) {
  const chunk = (type, body) => new ByteWriter().u32(body.length + 6).u16(type).bytes(body).done();
  const text = (s) => new ByteWriter().u16(encodeText(s).length).text(s).done();
  const layer = (o) =>
    chunk(0x2004, new ByteWriter().u16(o.flags ?? 3).u16(o.kind ?? 0).u16(o.level ?? 0).u16(0).u16(0).u16(o.blend ?? 0).u8(o.opacity ?? 255, 0, 0, 0).bytes(text(o.name)).done());
  const RED = [255, 0, 0, 255];
  const px = { 32: (on) => (on ? RED : [0, 0, 0, 0]), 16: (on) => (on ? [90, 255] : [0, 0]), 8: (on) => [on ? 2 : 0] }[depth];
  const cel = async (l, x, y, w, h, dots, opacity = 255, zip = true) => {
    const data = Uint8Array.from(Array.from({ length: w * h }, (_, i) => px(dots.includes(i))).flat());
    return chunk(0x2005, new ByteWriter().u16(l).u16(x & 0xffff).u16(y & 0xffff).u8(opacity).u16(zip ? 2 : 0).bytes(new Uint8Array(7)).u16(w).u16(h).bytes(zip ? await deflate(data) : data).done());
  };
  const link = (l, f) => chunk(0x2005, new ByteWriter().u16(l).u16(0).u16(0).u8(255).u16(1).bytes(new Uint8Array(7)).u16(f).done());
  const colors = chunk(0x2019, new ByteWriter().u32(3).u32(0).u32(2).bytes(new Uint8Array(8)).u16(0).u8(0, 0, 0, 255).u16(1).u8(9, 9, 9, 255).bytes(text('회색')).u16(0).u8(255, 0, 0, 255).done());
  const tags = chunk(0x2018, new ByteWriter().u16(1).bytes(new Uint8Array(8)).u16(0).u16(1).u8(2).u16(0).bytes(new Uint8Array(6)).u8(10, 20, 30, 0).bytes(text('걷기')).done());
  const frame = (ms, chunks) => {
    const n = chunks.reduce((s, c) => s + c.length, 16);
    const w = new ByteWriter().u32(n).u16(0xf1fa).u16(chunks.length).u16(ms).u16(0).u32(chunks.length);
    chunks.forEach((c) => w.bytes(c));
    return w.done();
  };
  const frames = [
    frame(100, [
      colors,
      layer({ name: '바탕' }),
      layer({ name: '묶음', kind: 1, flags: 2 }),
      layer({ name: '안쪽', level: 1, blend: 1, opacity: 128 }),
      layer({ name: '위', flags: 1 }),
      tags,
      await cel(0, 1, 1, 2, 2, [0, 3]),
      await cel(2, -1, 0, 3, 1, [1, 2], 255, false),
    ]),
    frame(250, [link(0, 0), await cel(3, 3, 2, 1, 1, [0], 128)]),
  ];
  const body = frames.reduce((s, f) => s + f.length, 0);
  const head = new ByteWriter().u32(128 + body).u16(0xa5e0).u16(2).u16(4).u16(3).u16(depth).u32(1).u16(100).bytes(new Uint8Array(8)).u8(0, 0, 0, 0).u16(3);
  head.bytes(new Uint8Array(128 - head.length));
  frames.forEach((f) => head.bytes(f));
  return head.done();
}
