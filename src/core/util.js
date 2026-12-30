// 공통 유틸리티: 숫자·사각형·이벤트

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const lerp = (a, b, t) => a + (b - a) * t;

let uidCounter = 1;

/** 실행 중 겹치지 않는 식별자. 파일에는 저장하지 않고 열 때마다 새로 붙인다. */
export function uid(prefix = '') {
  return prefix + (uidCounter++).toString(36);
}

export class Emitter {
  constructor() {
    this.listeners = new Map();
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  emit(type, payload) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) fn(payload);
  }
}

// ── 사각형 {x0, y0, x1, y1} : x1, y1은 포함하지 않는다 ───────────────

export const rect = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });

export const rectEmpty = (r) => !r || r.x1 <= r.x0 || r.y1 <= r.y0;

export function rectUnion(a, b) {
  if (rectEmpty(a)) return b;
  if (rectEmpty(b)) return a;
  return rect(Math.min(a.x0, b.x0), Math.min(a.y0, b.y0), Math.max(a.x1, b.x1), Math.max(a.y1, b.y1));
}

export function rectIntersect(a, b) {
  return rect(Math.max(a.x0, b.x0), Math.max(a.y0, b.y0), Math.min(a.x1, b.x1), Math.min(a.y1, b.y1));
}

export const rectExpand = (r, n) => rect(r.x0 - n, r.y0 - n, r.x1 + n, r.y1 + n);

// ── 함수 호출 조절 ───────────────────────────────────────────────

/** 여러 번 불려도 다음 화면 갱신 때 한 번만 실행한다. */
export function onNextFrame(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    const run = () => {
      queued = false;
      fn();
    };
    // 창이 가려져 있으면 requestAnimationFrame이 멈추므로 타이머로 대신한다.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') setTimeout(run, 16);
    else requestAnimationFrame(run);
  };
}

export const mod = (n, m) => ((n % m) + m) % m;

/** 파일 이름으로 쓸 수 없는 글자를 뺀다. */
export function safeFileName(name) {
  return (name || '제목 없음').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || '제목 없음';
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
