// 디더링 무늬. 캔버스 좌표에 고정되어 여러 번 나눠 칠해도 무늬가 이어진다.

import { mod } from './util.js';

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const BAYER8 = (() => {
  const base = [0, 2, 3, 1];
  const out = new Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let v = 0;
      for (let bit = 0; bit < 3; bit++) {
        const q = base[((y >> bit) & 1) * 2 + ((x >> bit) & 1)];
        v += q << (2 * (2 - bit));
      }
      out[y * 8 + x] = v;
    }
  }
  return out;
})();

const bayer4 = (x, y) => BAYER4[mod(y, 4) * 4 + mod(x, 4)];

/** 칠할 칸이면 true를 돌려주는 무늬들 */
export const PATTERNS = [
  { id: 'solid', name: '전체', test: () => true },
  { id: 'd12', name: '12%', test: (x, y) => bayer4(x, y) < 2 },
  { id: 'd25', name: '25%', test: (x, y) => bayer4(x, y) < 4 },
  { id: 'd50', name: '50% 체크', test: (x, y) => mod(x + y, 2) === 0 },
  { id: 'd75', name: '75%', test: (x, y) => bayer4(x, y) < 12 },
  { id: 'd88', name: '88%', test: (x, y) => bayer4(x, y) < 14 },
  { id: 'hline', name: '가로줄', test: (x, y) => mod(y, 2) === 0 },
  { id: 'vline', name: '세로줄', test: (x) => mod(x, 2) === 0 },
  { id: 'diag', name: '빗금 ／', test: (x, y) => mod(x + y, 4) === 0 },
  { id: 'diag2', name: '빗금 ＼', test: (x, y) => mod(x - y, 4) === 0 },
  { id: 'cross', name: '격자', test: (x, y) => mod(x, 4) === 0 || mod(y, 4) === 0 },
  { id: 'check2', name: '2칸 체크', test: (x, y) => mod(Math.floor(x / 2) + Math.floor(y / 2), 2) === 0 },
  { id: 'brick', name: '벽돌', test: (x, y) => mod(y, 4) === 0 || mod(x + (mod(y, 8) < 4 ? 0 : 4), 8) === 0 },
];

export const patternById = (id) => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0];

/** 그라데이션 디더링에서 쓰는 문턱값(0–1). */
export const DITHERS = [
  { id: 'none', name: '없음(단계)', at: () => 0.5 },
  { id: 'bayer2', name: '2×2', at: (x, y) => ([0, 2, 3, 1][mod(y, 2) * 2 + mod(x, 2)] + 0.5) / 4 },
  { id: 'bayer4', name: '4×4', at: (x, y) => (bayer4(x, y) + 0.5) / 16 },
  { id: 'bayer8', name: '8×8', at: (x, y) => (BAYER8[mod(y, 8) * 8 + mod(x, 8)] + 0.5) / 64 },
  { id: 'lines', name: '가로줄', at: (x, y) => ([0, 2, 1, 3][mod(y, 4)] + 0.5) / 4 },
];

export const ditherById = (id) => DITHERS.find((d) => d.id === id) ?? DITHERS[0];
