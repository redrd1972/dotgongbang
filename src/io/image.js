// 그림 파일 읽기. GIF·APNG·WebP는 모든 프레임을 읽는다.

import { pack } from '../core/color.js';
import { celFromCanvas, createLayer } from '../core/state.js';
import { uid } from '../core/util.js';

function grab(source, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0);
  const { data } = g.getImageData(0, 0, w, h);
  const px = new Uint32Array(data.buffer);
  for (let i = 0; i < px.length; i++) if (px[i] >>> 24 === 0) px[i] = 0;
  return px;
}

/** 해독된 그림의 픽셀을 그대로 꺼낸다. 캔버스를 거치면 반투명한 색이 조금씩 달라진다. */
async function exactPixels(image, w, h) {
  if (!/^(RGB|BGR)[AX]$/.test(image.format ?? '')) return null;
  const data = new Uint8Array(image.allocationSize());
  const [{ offset, stride }] = await image.copyTo(data);
  const r = image.format.startsWith('B') ? 2 : 0;
  const solid = image.format.endsWith('X');
  const px = new Uint32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0, at = offset + y * stride; x < w; x++, i++, at += 4) {
      const alpha = solid ? 255 : data[at + 3];
      if (alpha) px[i] = pack(data[at + r], data[at + 1], data[at + 2 - r], alpha);
    }
  }
  return px;
}

/** 프레임을 정확한 색으로 읽는다. 이 방법으로 읽을 수 없는 그림이면 null */
async function decode(blob, all) {
  const type = blob.type || 'image/png';
  if (typeof ImageDecoder !== 'function' || !(await ImageDecoder.isTypeSupported(type))) return null;
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type, colorSpaceConversion: 'none' });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const count = all ? (decoder.tracks.selectedTrack?.frameCount ?? 1) : 1;
    const frames = [];
    let w = 0;
    let h = 0;
    for (let i = 0; i < count; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        w = image.displayWidth;
        h = image.displayHeight;
        const px = await exactPixels(image, w, h);
        if (!px) return null;
        frames.push({ px, ms: count > 1 ? Math.max(10, Math.round((image.duration ?? 100000) / 1000)) : 83 });
      } finally {
        image.close();
      }
    }
    return { w, h, frames };
  } catch {
    return null;
  } finally {
    decoder.close();
  }
}

/** 한 장 읽기: {w, h, px} */
export async function readImage(blob) {
  const exact = await decode(blob, false);
  if (exact) return { w: exact.w, h: exact.h, px: exact.frames[0].px };
  let bmp;
  try {
    bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch {
    throw new Error('열 수 없는 그림 파일입니다.');
  }
  const out = { w: bmp.width, h: bmp.height, px: grab(bmp, bmp.width, bmp.height) };
  bmp.close();
  return out;
}

/** 모든 프레임 읽기: {w, h, frames:[{px, ms}]} */
export async function readFrames(blob) {
  const exact = await decode(blob, true);
  if (exact) return exact;
  const { w, h, px } = await readImage(blob);
  return { w, h, frames: [{ px, ms: 83 }] };
}

/** 읽은 그림으로 새 문서 상태를 만든다. 앞 프레임과 같은 그림은 셀을 연결한다. */
export function stateFromFrames({ w, h, frames }, name = '레이어 1') {
  const cels = [];
  frames.forEach(({ px }, i) => {
    const same = i > 0 && px.every((c, k) => c === frames[i - 1].px[k]);
    cels.push(same ? cels[i - 1] : celFromCanvas(px, w, h));
  });
  return {
    w,
    h,
    fps: Math.max(1, Math.min(60, Math.round(1000 / frames[0].ms))),
    frames: frames.map((f) => ({ id: uid('F'), ms: f.ms })),
    layers: [createLayer({ name, cels })],
    tags: [],
    sel: null,
  };
}
