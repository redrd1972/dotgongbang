// 합성 모드와 픽셀 합성. 이름은 클립스튜디오 한국어판 표기를 따른다.

import { pack } from './color.js';

/** null은 메뉴에서 구분선이 된다. */
export const BLEND_MODES = [
  { id: 'normal', name: '표준' },
  null,
  { id: 'darken', name: '비교(어두움)' },
  { id: 'multiply', name: '곱하기' },
  { id: 'color-burn', name: '번 컬러' },
  { id: 'linear-burn', name: '번(리니어)' },
  { id: 'subtract', name: '감산' },
  null,
  { id: 'lighten', name: '비교(밝음)' },
  { id: 'screen', name: '스크린' },
  { id: 'color-dodge', name: '닷지 컬러' },
  { id: 'add', name: '더하기' },
  null,
  { id: 'overlay', name: '오버레이' },
  { id: 'soft-light', name: '소프트 라이트' },
  { id: 'hard-light', name: '하드 라이트' },
  { id: 'vivid-light', name: '비비드 라이트' },
  { id: 'linear-light', name: '리니어 라이트' },
  { id: 'pin-light', name: '핀 라이트' },
  { id: 'hard-mix', name: '하드 믹스' },
  null,
  { id: 'difference', name: '차의 절대치' },
  { id: 'exclusion', name: '제외' },
  { id: 'divide', name: '나누기' },
  null,
  { id: 'hue', name: '색상' },
  { id: 'saturation', name: '채도' },
  { id: 'color', name: '컬러' },
  { id: 'luminosity', name: '휘도' },
];

/** 폴더에서만 쓰는 모드: 폴더를 따로 합치지 않고 안의 레이어를 그대로 쌓는다. */
export const PASS_THROUGH = { id: 'pass', name: '통과' };

export function blendName(id) {
  if (id === PASS_THROUGH.id) return PASS_THROUGH.name;
  return BLEND_MODES.find((m) => m?.id === id)?.name ?? '표준';
}

// ── 채널별 합성 (b: 아래 색, s: 위 색, 0–255) ────────────────────────

const burn = (b, s) => (b >= 255 ? 255 : s <= 0 ? 0 : Math.max(0, 255 - ((255 - b) * 255) / s));
const dodge = (b, s) => (b <= 0 ? 0 : s >= 255 ? 255 : Math.min(255, (b * 255) / (255 - s)));
const hardLight = (b, s) => (s < 128 ? (2 * b * s) / 255 : 255 - (2 * (255 - b) * (255 - s)) / 255);

function softLight(b, s) {
  const cb = b / 255;
  const cs = s / 255;
  if (cs <= 0.5) return 255 * (cb - (1 - 2 * cs) * cb * (1 - cb));
  const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
  return 255 * (cb + (2 * cs - 1) * (d - cb));
}

const SEPARABLE = {
  darken: (b, s) => Math.min(b, s),
  multiply: (b, s) => (b * s) / 255,
  'color-burn': burn,
  'linear-burn': (b, s) => Math.max(0, b + s - 255),
  subtract: (b, s) => Math.max(0, b - s),
  lighten: (b, s) => Math.max(b, s),
  screen: (b, s) => b + s - (b * s) / 255,
  'color-dodge': dodge,
  add: (b, s) => Math.min(255, b + s),
  overlay: (b, s) => hardLight(s, b),
  'soft-light': softLight,
  'hard-light': hardLight,
  'vivid-light': (b, s) => (s < 128 ? burn(b, 2 * s) : dodge(b, 2 * (s - 128) + 1)),
  'linear-light': (b, s) => Math.max(0, Math.min(255, b + 2 * s - 255)),
  'pin-light': (b, s) => (s < 128 ? Math.min(b, 2 * s) : Math.max(b, 2 * (s - 128) + 1)),
  'hard-mix': (b, s) => (b + s >= 255 ? 255 : 0),
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - (2 * b * s) / 255,
  divide: (b, s) => (s <= 0 ? 255 : Math.min(255, (b * 255) / s)),
};

// ── 색상·채도·휘도 합성 (세 채널을 함께 계산) ───────────────────────

const out3 = new Float64Array(3);
const lumOf = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

function setLum(r, g, b, l) {
  const d = l - lumOf(r, g, b);
  r += d;
  g += d;
  b += d;
  const n = Math.min(r, g, b);
  const x = Math.max(r, g, b);
  if (n < 0) {
    const k = l / (l - n);
    r = l + (r - l) * k;
    g = l + (g - l) * k;
    b = l + (b - l) * k;
  }
  if (x > 255) {
    const k = (255 - l) / (x - l);
    r = l + (r - l) * k;
    g = l + (g - l) * k;
    b = l + (b - l) * k;
  }
  out3[0] = r;
  out3[1] = g;
  out3[2] = b;
}

function setSat(r, g, b, s) {
  const mn = Math.min(r, g, b);
  const mx = Math.max(r, g, b);
  const d = mx - mn;
  if (d <= 0) {
    out3[0] = out3[1] = out3[2] = 0;
    return;
  }
  out3[0] = ((r - mn) * s) / d;
  out3[1] = ((g - mn) * s) / d;
  out3[2] = ((b - mn) * s) / d;
}

const satOf = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);

const NONSEPARABLE = {
  hue(br, bg, bb, sr, sg, sb) {
    setSat(sr, sg, sb, satOf(br, bg, bb));
    setLum(out3[0], out3[1], out3[2], lumOf(br, bg, bb));
  },
  saturation(br, bg, bb, sr, sg, sb) {
    setSat(br, bg, bb, satOf(sr, sg, sb));
    setLum(out3[0], out3[1], out3[2], lumOf(br, bg, bb));
  },
  color(br, bg, bb, sr, sg, sb) {
    setLum(sr, sg, sb, lumOf(br, bg, bb));
  },
  luminosity(br, bg, bb, sr, sg, sb) {
    setLum(br, bg, bb, lumOf(sr, sg, sb));
  },
};

/**
 * src 이미지를 dst(폭 dstW) 위에 합성한다. 두 버퍼 모두 곱하지 않은(straight) 알파다.
 *
 * @param {Uint32Array} dst
 * @param {number} dstW
 * @param {{x0:number,y0:number,x1:number,y1:number}} r  합성할 영역(캔버스 좌표)
 * @param {{px:Uint32Array,x:number,y:number,w:number,h:number}} src  캔버스 좌표에 놓인 원본
 * @param {number} opacity  0–100
 * @param {string} mode
 * @param {boolean} atop  true면 dst의 알파를 유지한다(아래 레이어에서 클리핑)
 */
export function composite(dst, dstW, r, src, opacity = 100, mode = 'normal', atop = false) {
  const x0 = Math.max(r.x0, src.x, 0);
  const y0 = Math.max(r.y0, src.y, 0);
  const x1 = Math.min(r.x1, src.x + src.w, dstW);
  const y1 = Math.min(r.y1, src.y + src.h);
  if (x1 <= x0 || y1 <= y0 || opacity <= 0) return;

  const op = opacity / 100;
  const sep = SEPARABLE[mode];
  const non = NONSEPARABLE[mode];
  const plain = !sep && !non;
  const spx = src.px;

  for (let y = y0; y < y1; y++) {
    let di = y * dstW + x0;
    let si = (y - src.y) * src.w + (x0 - src.x);
    for (let x = x0; x < x1; x++, di++, si++) {
      const s = spx[si];
      const sa = s >>> 24;
      if (sa === 0) continue;
      const d = dst[di];
      const da = d >>> 24;
      if (atop && da === 0) continue;
      if (plain && sa === 255 && op === 1 && (!atop || da === 255)) {
        dst[di] = s;
        continue;
      }
      const as = (sa / 255) * op;
      if (da === 0) {
        const na = Math.round(sa * op);
        if (na > 0) dst[di] = ((na << 24) | (s & 0xffffff)) >>> 0;
        continue;
      }
      const ab = da / 255;
      const sr = s & 255;
      const sg = (s >>> 8) & 255;
      const sb = (s >>> 16) & 255;
      const dr = d & 255;
      const dg = (d >>> 8) & 255;
      const db = (d >>> 16) & 255;

      let r1 = sr;
      let g1 = sg;
      let b1 = sb;
      if (sep) {
        r1 = sep(dr, sr);
        g1 = sep(dg, sg);
        b1 = sep(db, sb);
      } else if (non) {
        non(dr, dg, db, sr, sg, sb);
        r1 = out3[0];
        g1 = out3[1];
        b1 = out3[2];
      }

      if (atop) {
        dst[di] = pack(
          Math.round(dr + (r1 - dr) * as),
          Math.round(dg + (g1 - dg) * as),
          Math.round(db + (b1 - db) * as),
          da,
        );
        continue;
      }
      if (!plain && ab < 1) {
        r1 = sr + (r1 - sr) * ab;
        g1 = sg + (g1 - sg) * ab;
        b1 = sb + (b1 - sb) * ab;
      }
      const ao = as + ab * (1 - as);
      const ks = as / ao;
      dst[di] = pack(
        Math.round(dr + (r1 - dr) * ks),
        Math.round(dg + (g1 - dg) * ks),
        Math.round(db + (b1 - db) * ks),
        Math.round(ao * 255),
      );
    }
  }
}

/** 픽셀 하나를 표준 모드로 겹친다. */
export function overPixel(d, s) {
  const sa = s >>> 24;
  if (sa === 0) return d;
  const da = d >>> 24;
  if (sa === 255 || da === 0) return s;
  const as = sa / 255;
  const ab = da / 255;
  const ao = as + ab * (1 - as);
  const k = as / ao;
  const ch = (sh) => {
    const dv = (d >>> sh) & 255;
    return Math.round(dv + (((s >>> sh) & 255) - dv) * k);
  };
  return pack(ch(0), ch(8), ch(16), Math.round(ao * 255));
}
