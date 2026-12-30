// 합성한 프레임을 캔버스로 만들어 기억해 둔다(재생, 미리보기, 내비게이터).

import { frameSignature, renderFrame } from '../core/compositor.js';
import { pixelsToCanvas } from './dom.js';

const LIMIT = 192 * 1024 * 1024;

export class FrameCache {
  constructor() {
    this.map = new Map();
    this.bytes = 0;
  }

  get(state, frame, opts = {}) {
    const key = `${frameSignature(state, frame)}#${JSON.stringify(opts)}`;
    const hit = this.map.get(key);
    if (hit) {
      this.map.delete(key);
      this.map.set(key, hit);
      return hit;
    }
    const canvas = pixelsToCanvas(renderFrame(state, frame, opts), state.w, state.h);
    this.map.set(key, canvas);
    this.bytes += state.w * state.h * 4;
    while (this.bytes > LIMIT && this.map.size > 1) {
      const [old, c] = this.map.entries().next().value;
      this.map.delete(old);
      this.bytes -= c.width * c.height * 4;
    }
    return canvas;
  }
}
