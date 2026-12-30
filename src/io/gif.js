// 움직이는 GIF 만들기

import { ByteWriter } from './bytes.js';
import { nearestColor, pack } from '../core/color.js';

const solid = (c) => c >>> 24 >= 128;
const rgb = (c) => (c | 0xff000000) >>> 0;

function countColors(images, limit = Infinity) {
  const count = new Map();
  for (const px of images) {
    for (let i = 0; i < px.length; i++) {
      if (!solid(px[i])) continue;
      const c = rgb(px[i]);
      count.set(c, (count.get(c) ?? 0) + 1);
      if (count.size > limit) return null;
    }
  }
  return count;
}

/** 색이 너무 많을 때: 색 상자를 넓은 쪽부터 반으로 나눠 대표색을 뽑는다. */
export function quantize(count, limit) {
  const list = [...count].map(([c, n]) => ({ v: [c & 255, (c >>> 8) & 255, (c >>> 16) & 255], n }));
  const measure = (box) => {
    let best = 0;
    let axis = 0;
    for (let k = 0; k < 3; k++) {
      let lo = 255;
      let hi = 0;
      for (const e of box) {
        lo = Math.min(lo, e.v[k]);
        hi = Math.max(hi, e.v[k]);
      }
      if (hi - lo > best) {
        best = hi - lo;
        axis = k;
      }
    }
    return { box, axis, range: best, weight: best * Math.sqrt(box.reduce((s, e) => s + e.n, 0)) };
  };
  const boxes = [measure(list)];
  while (boxes.length < limit) {
    boxes.sort((a, b) => b.weight - a.weight);
    const top = boxes[0];
    if (!top.range) break;
    boxes.shift();
    top.box.sort((a, b) => a.v[top.axis] - b.v[top.axis]);
    const total = top.box.reduce((s, e) => s + e.n, 0);
    let sum = 0;
    let cut = 0;
    while (cut < top.box.length - 1 && sum + top.box[cut].n <= total / 2) sum += top.box[cut++].n;
    cut = Math.max(1, cut);
    boxes.push(measure(top.box.slice(0, cut)), measure(top.box.slice(cut)));
  }
  return boxes.map(({ box }) => {
    const n = box.reduce((s, e) => s + e.n, 0);
    const mean = (k) => Math.round(box.reduce((s, e) => s + e.v[k] * e.n, 0) / n);
    return pack(mean(0), mean(1), mean(2));
  });
}

/** 0번은 투명색으로 비워 두고 나머지에 색을 넣는다. */
function makeTable(colors) {
  let bits = 1;
  while (1 << bits < colors.length + 1) bits++;
  const table = new Uint8Array(3 << bits);
  colors.forEach((c, i) => table.set([c & 255, (c >>> 8) & 255, (c >>> 16) & 255], (i + 1) * 3));
  const index = new Map(colors.map((c, i) => [c, i + 1]));
  return {
    bits,
    table,
    at(c) {
      if (!solid(c)) return 0;
      const key = rgb(c);
      let i = index.get(key);
      if (i === undefined) {
        i = index.get(nearestColor(key, colors));
        index.set(key, i);
      }
      return i;
    },
  };
}

export function lzwEncode(indices, minSize) {
  const clear = 1 << minSize;
  const end = clear + 1;
  const out = [];
  let block = [];
  let cur = 0;
  let shift = 0;
  let size = minSize + 1;
  let next = end + 1;
  let table = new Map();
  const byte = (b) => {
    block.push(b);
    if (block.length === 255) {
      out.push(255, ...block);
      block = [];
    }
  };
  const emit = (code) => {
    cur |= code << shift;
    shift += size;
    while (shift >= 8) {
      byte(cur & 255);
      cur >>>= 8;
      shift -= 8;
    }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      next = end + 1;
      size = minSize + 1;
      table = new Map();
    } else {
      // 푸는 쪽은 한 박자 늦게 표를 채우므로, 넘치는 항목을 만들기 직전에 자릿수를 늘린다.
      if (next >= 1 << size) size++;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (shift > 0) byte(cur & 255);
  if (block.length) out.push(block.length, ...block);
  out.push(0);
  return Uint8Array.from(out);
}

/** 앞 프레임과 달라진(또는 그림이 있는) 가장 작은 사각형 */
function changedBox(px, prev, w, h) {
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const same = prev ? px[i] === prev[i] : !solid(px[i]);
      if (same) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = y + 1;
    }
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 1, y1: 1 };
}

/** frames: [{px, ms}] */
export function encodeGif(frames, w, h, { loop = true } = {}) {
  const images = frames.map((f) => f.px);
  const all = countColors(images, 255);
  const global = all ? makeTable([...all.keys()]) : null;
  const clear = images.some((px) => px.some((c) => !solid(c)));
  const out = new ByteWriter().text('GIF89a').u16(w).u16(h);
  if (global) out.u8(0xf0 | (global.bits - 1), 0, 0).bytes(global.table);
  else out.u8(0x70, 0, 0);
  if (loop && frames.length > 1) out.u8(0x21, 0xff, 11).text('NETSCAPE2.0').u8(3, 1, 0, 0, 0);

  let owed = 0;
  frames.forEach(({ px, ms }, i) => {
    let table = global;
    if (!table) {
      const count = countColors([px]);
      table = makeTable(count.size > 255 ? quantize(count, 255) : [...count.keys()]);
    }
    // 투명한 곳이 있으면 매번 지우고 새로 그리고, 없으면 바뀐 부분만 덧그린다.
    const box = changedBox(px, clear || !i ? null : images[i - 1], w, h);
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    const indices = new Uint8Array(bw * bh);
    for (let y = 0, k = 0; y < bh; y++) for (let x = 0; x < bw; x++, k++) indices[k] = table.at(px[(y + box.y0) * w + x + box.x0]);
    // 1/100초 단위라 생기는 오차를 다음 프레임으로 넘겨 전체 길이를 맞춘다.
    owed += ms / 10;
    const delay = Math.max(2, Math.round(owed));
    owed -= delay;
    out.u8(0x21, 0xf9, 4, ((clear ? 2 : 1) << 2) | (clear ? 1 : 0)).u16(delay).u8(0, 0);
    out.u8(0x2c).u16(box.x0).u16(box.y0).u16(bw).u16(bh);
    if (table === global) out.u8(0);
    else out.u8(0x80 | (table.bits - 1)).bytes(table.table);
    const minSize = Math.max(2, table.bits);
    out.u8(minSize).bytes(lzwEncode(indices, minSize));
  });
  return out.u8(0x3b).done();
}
