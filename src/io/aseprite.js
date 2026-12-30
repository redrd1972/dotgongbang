// Aseprite 파일(.ase · .aseprite) 읽기

import { inflate, decodeText } from './bytes.js';
import { createFolder, createLayer, makeCel, trimCel } from '../core/state.js';
import { pack } from '../core/color.js';
import { uid } from '../core/util.js';

const BLENDS = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light',
  'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add', 'subtract', 'divide',
];
const DIRS = ['forward', 'reverse', 'pingpong', 'pingpong'];

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.at = 0;
  }

  u8() {
    return this.v.getUint8(this.at++);
  }

  u16() {
    this.at += 2;
    return this.v.getUint16(this.at - 2, true);
  }

  i16() {
    this.at += 2;
    return this.v.getInt16(this.at - 2, true);
  }

  u32() {
    this.at += 4;
    return this.v.getUint32(this.at - 4, true);
  }

  skip(n) {
    this.at += n;
    return this;
  }

  text() {
    const n = this.u16();
    this.at += n;
    return decodeText(this.bytes.subarray(this.at - n, this.at));
  }
}

/** {state, colors} */
export async function loadAseprite(bytes) {
  const r = new Reader(bytes);
  r.skip(4);
  if (r.u16() !== 0xa5e0) throw new Error('Aseprite 파일이 아닙니다.');
  const count = r.u16();
  const w = r.u16();
  const h = r.u16();
  const depth = r.u16();
  const flags = r.u32();
  r.skip(2 + 8);
  const clearIndex = r.u8();
  r.at = 128;

  const palette = new Array(256).fill(0xff000000);
  let colors = 0;
  const layers = [];
  const cels = [];
  const frames = [];
  const tags = [];

  const toPixels = (data, n, background) => {
    const px = new Uint32Array(n);
    if (depth === 32) for (let i = 0; i < n; i++) px[i] = pack(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]);
    else if (depth === 16) for (let i = 0; i < n; i++) px[i] = pack(data[i * 2], data[i * 2], data[i * 2], data[i * 2 + 1]);
    else for (let i = 0; i < n; i++) px[i] = data[i] === clearIndex && !background ? 0 : palette[data[i]];
    for (let i = 0; i < n; i++) if (px[i] >>> 24 === 0) px[i] = 0;
    return px;
  };

  for (let f = 0; f < count; f++) {
    const start = r.at;
    const size = r.u32();
    if (r.u16() !== 0xf1fa) throw new Error('Aseprite 파일이 손상되었습니다.');
    const old = r.u16();
    const ms = r.u16();
    r.skip(2);
    const chunks = r.u32() || old;
    frames.push({ id: uid('F'), ms: Math.max(10, ms) });
    for (let k = 0; k < chunks; k++) {
      const from = r.at;
      const length = r.u32();
      const type = r.u16();
      if (type === 0x2004) {
        const flag = r.u16();
        const kind = r.u16();
        const level = r.u16();
        r.skip(4);
        const blend = r.u16();
        const opacity = r.u8();
        r.skip(3);
        layers.push({
          level,
          kind,
          name: r.text(),
          visible: Boolean(flag & 1),
          locked: !(flag & 2),
          background: Boolean(flag & 8),
          reference: Boolean(flag & 64),
          open: !(flag & 32),
          blend: BLENDS[blend] ?? 'normal',
          opacity: flags & 1 || kind === 0 ? Math.round((opacity / 255) * 100) : 100,
        });
      } else if (type === 0x2005) {
        const layer = r.u16();
        const x = r.i16();
        const y = r.i16();
        const opacity = r.u8();
        const kind = r.u16();
        r.skip(7);
        if (kind === 1) cels.push({ f, layer, link: r.u16() });
        else if (kind === 0 || kind === 2) {
          const cw = r.u16();
          const ch = r.u16();
          cels.push({ f, layer, x, y, cw, ch, opacity, packed: kind === 2, data: bytes.subarray(r.at, from + length) });
        }
      } else if (type === 0x2019) {
        colors = r.u32();
        const first = r.u32();
        const last = r.u32();
        r.skip(8);
        for (let i = first; i <= last; i++) {
          const named = r.u16() & 1;
          const c = pack(r.u8(), r.u8(), r.u8(), r.u8());
          if (i < 256) palette[i] = c;
          if (named) r.text();
        }
      } else if ((type === 0x0004 || type === 0x0011) && !colors) {
        let i = 0;
        const packets = r.u16();
        const scale = type === 0x0011 ? 255 / 63 : 1;
        for (let p = 0; p < packets; p++) {
          i += r.u8();
          const n = r.u8() || 256;
          for (let q = 0; q < n; q++, i++) {
            const rgb = [r.u8(), r.u8(), r.u8()].map((v) => Math.round(v * scale));
            if (i < 256) palette[i] = pack(...rgb);
          }
        }
      } else if (type === 0x2018) {
        const n = r.u16();
        r.skip(8);
        for (let i = 0; i < n; i++) {
          const a = r.u16();
          const b = r.u16();
          const dir = DIRS[r.u8()] ?? 'forward';
          r.skip(2 + 6);
          const color = `#${[r.u8(), r.u8(), r.u8()].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          r.skip(1);
          tags.push({ id: uid('T'), name: r.text(), from: a, to: Math.min(b, count - 1), dir, color: color === '#000000' ? '#6c86d8' : color });
        }
      }
      r.at = from + length;
    }
    r.at = start + size;
  }

  // 셀: 연결된 셀은 같은 객체를 쓰게 해 연결을 유지한다.
  const grid = layers.map(() => new Array(count).fill(null));
  for (const c of cels) {
    if (!grid[c.layer]) continue;
    if (c.link !== undefined) {
      grid[c.layer][c.f] = grid[c.layer][c.link] ?? null;
      continue;
    }
    const data = c.packed ? await inflate(c.data) : c.data;
    const px = toPixels(data, c.cw * c.ch, layers[c.layer].background);
    if (c.opacity < 255) {
      for (let i = 0; i < px.length; i++) px[i] = ((px[i] & 0xffffff) | (Math.round(((px[i] >>> 24) * c.opacity) / 255) << 24)) >>> 0;
    }
    grid[c.layer][c.f] = trimCel(makeCel(c.x, c.y, c.cw, c.ch, px));
  }

  // 들여쓰기 단계로 적힌 레이어를 폴더 구조로 되돌린다.
  const root = [];
  const stack = [{ level: -1, list: root }];
  layers.forEach((l, i) => {
    while (stack[stack.length - 1].level >= l.level) stack.pop();
    const { list } = stack[stack.length - 1];
    const props = { name: l.name, visible: l.visible, locked: l.locked, opacity: l.opacity };
    if (l.kind === 1) {
      const folder = createFolder({ ...props, open: l.open });
      list.push(folder);
      stack.push({ level: l.level, list: folder.children });
    } else list.push(createLayer({ ...props, blend: l.blend, draft: l.reference, cels: grid[i] }));
  });
  if (!root.some((l) => l.type === 'raster' || l.children?.length)) root.push(createLayer({ cels: new Array(count).fill(null) }));
  const state = { w, h, fps: Math.max(1, Math.round(1000 / frames[0].ms)), frames, layers: root, tags, sel: null };
  return { state, colors: colors ? palette.slice(0, Math.min(256, colors)).map((c) => (c | 0xff000000) >>> 0) : null };
}
