// 바이트 다루기: 이어 붙이기, CRC32, 압축

export function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const bytesOf = (typed) => new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);

export const encodeText = (text) => new TextEncoder().encode(text);
export const decodeText = (bytes) => new TextDecoder().decode(bytes);

/** 작은 수들을 차례로 적는다. le=true면 리틀엔디언 */
export class ByteWriter {
  constructor(le = true) {
    this.le = le;
    this.parts = [];
    this.length = 0;
  }

  bytes(data) {
    const b = data instanceof Uint8Array ? data : Uint8Array.from(data);
    this.parts.push(b);
    this.length += b.length;
    return this;
  }

  u8(...v) {
    return this.bytes(v);
  }

  u16(v) {
    return this.bytes(this.le ? [v & 255, (v >>> 8) & 255] : [(v >>> 8) & 255, v & 255]);
  }

  u32(v) {
    const b = [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    return this.bytes(this.le ? b : b.reverse());
  }

  text(s) {
    return this.bytes(encodeText(s));
  }

  done() {
    return concat(this.parts);
  }
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c;
  }
  return t;
})();

export function crc32(...parts) {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC[(c ^ p[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const CHUNK = 1 << 19;

/** 큰 자료는 잘라서 넣고 사이사이 쉬어, 압축하는 동안에도 그릴 수 있게 한다. */
async function feed(writer, bytes) {
  for (let at = 0; at < bytes.length; at += CHUNK) {
    if (at) await new Promise((r) => setTimeout(r));
    await writer.write(bytes.subarray(at, at + CHUNK));
  }
  await writer.close();
}

async function pump(bytes, stream) {
  // 읽기와 쓰기를 동시에 해야 큰 자료에서 멈추지 않는다.
  const writing = feed(stream.writable.getWriter(), bytes);
  writing.catch(() => {});
  const out = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await writing;
  return out;
}

/** format: 'deflate'(zlib 머리말 포함) · 'deflate-raw' */
export const deflate = (bytes, format = 'deflate') => pump(bytes, new CompressionStream(format));
export const inflate = (bytes, format = 'deflate') => pump(bytes, new DecompressionStream(format));
