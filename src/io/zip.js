// ZIP 묶기와 풀기

import { ByteWriter, concat, crc32, decodeText, deflate, encodeText, inflate } from './bytes.js';

/** ZIP에 바로 넣을 수 있게 압축한다. store면 압축하지 않는다(이미 압축된 PNG 등). */
export async function packFile(data, store = false) {
  const small = store ? null : await deflate(data, 'deflate-raw');
  const shrunk = small && small.length < data.length;
  return { bytes: shrunk ? small : data, method: shrunk ? 8 : 0, size: data.length, crc: crc32(data) };
}

/** files: [{name, data, store}] 또는 packFile로 미리 압축한 [{name, packed}] */
export async function writeZip(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const body = new ByteWriter();
  const index = new ByteWriter();
  for (const { name, data, store, packed } of files) {
    const title = encodeText(name);
    const { bytes, method, size, crc } = packed ?? (await packFile(data, store));
    const at = body.length;
    const common = (out) => out.u16(0x0800).u16(method).u16(time).u16(day).u32(crc).u32(bytes.length).u32(size).u16(title.length).u16(0);
    common(body.u32(0x04034b50).u16(20)).bytes(title).bytes(bytes);
    common(index.u32(0x02014b50).u16(20).u16(20)).u16(0).u16(0).u16(0).u32(0).u32(at).bytes(title);
  }
  const end = new ByteWriter().u32(0x06054b50).u16(0).u16(0).u16(files.length).u16(files.length).u32(index.length).u32(body.length).u16(0);
  return concat([body.done(), index.done(), end.done()]);
}

/** 이름 → 내용(풀어서 돌려주는 함수) */
export function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('ZIP 파일이 아닙니다.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('ZIP 목록이 깨져 있습니다.');
    const method = v.getUint16(at + 10, true);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = decodeText(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, async () => {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const packed = bytes.subarray(start, start + size);
      const data = method === 0 ? packed.slice() : await inflate(packed, 'deflate-raw');
      if (crc32(data) !== crc) throw new Error(`파일이 손상되었습니다: ${name}`);
      return data;
    });
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
