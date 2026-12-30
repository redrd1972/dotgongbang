// 예제 그림: 통통 튀는 슬라임. 레이어·폴더·클리핑·연결된 셀·태그가 모두 들어 있다.

import { createFolder, createFrame, createLayer, createPaper, trimCel } from '../core/state.js';
import { pack } from '../core/color.js';
import { uid } from '../core/util.js';

const W = 48;
const H = 48;
const FLOOR = 41;

const C = {
  line: pack(0x1b, 0x3a, 0x4b),
  body: pack(0x4c, 0xc3, 0x8a),
  dark: pack(0x2b, 0x8f, 0x7a),
  light: pack(0xa4, 0xf0, 0xb7),
  white: pack(0xff, 0xff, 0xff),
  eye: pack(0x1b, 0x2a, 0x3b),
  cheek: pack(0xf2, 0x8c, 0x8c),
  shade: pack(0x2a, 0x30, 0x4e),
  grass: pack(0x7a, 0xb8, 0x5a),
  grassDark: pack(0x4f, 0x8f, 0x4a),
  soil: pack(0x9a, 0x6a, 0x4a),
  soilDark: pack(0x74, 0x4c, 0x3a),
};

/** 프레임마다: 바닥에서 뜬 높이, 반지름 가로·세로, 길이(ms), 눈 감음 */
const POSES = [
  { up: 0, rx: 13, ry: 10, ms: 160 },
  { up: 0, rx: 15, ry: 8, ms: 90 },
  { up: 4, rx: 11, ry: 13, ms: 80 },
  { up: 11, rx: 11, ry: 12, ms: 90 },
  { up: 14, rx: 12, ry: 11, ms: 120 },
  { up: 9, rx: 11, ry: 12, ms: 90 },
  { up: 1, rx: 12, ry: 12, ms: 70 },
  { up: 0, rx: 16, ry: 7, ms: 100, shut: true },
];

function paint(fn) {
  const px = new Uint32Array(W * H);
  const put = (x, y, c) => {
    if (x >= 0 && y >= 0 && x < W && y < H) px[y * W + x] = c;
  };
  fn(put);
  return trimCel({ x: 0, y: 0, w: W, h: H, px });
}

/** 바닥이 납작한 둥근 몸 */
function inside({ up, rx, ry }, x, y) {
  const bottom = FLOOR - up;
  const cy = bottom - ry * 0.82;
  if (y > bottom) return false;
  const dx = (x + 0.5 - W / 2) / rx;
  const dy = (y + 0.5 - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

const each = (fn) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y);
};

const body = (p) => paint((put) => each((x, y) => inside(p, x, y) && put(x, y, C.body)));

const line = (p) =>
  paint((put) =>
    each((x, y) => {
      if (inside(p, x, y) && !(inside(p, x - 1, y) && inside(p, x + 1, y) && inside(p, x, y - 1) && inside(p, x, y + 1))) put(x, y, C.line);
    }),
  );

const shading = (p) =>
  paint((put) => {
    const bottom = FLOOR - p.up;
    const top = bottom - p.ry * 1.82;
    each((x, y) => {
      const u = (x + 0.5 - W / 2) / p.rx;
      const v = (y - top) / (bottom - top);
      if (Math.abs(u) > 1.1 || v > 1) return;
      if (v > 0.62 + 0.2 * (1 - u * u) - u * 0.16) put(x, y, C.dark);
      const lx = (u + 0.46) / 0.26;
      const ly = (v - 0.24) / 0.12;
      if (lx * lx + ly * ly < 1) put(x, y, C.light);
    });
  });

const face = (p) =>
  paint((put) => {
    const cy = Math.round(FLOOR - p.up - p.ry * 0.86);
    for (const side of [-1, 1]) {
      const cx = side < 0 ? 24 - 6 : 24 + 4;
      if (p.shut) {
        for (let i = 0; i < 3; i++) put(cx - 1 + i + (side < 0 ? 0 : 1), cy + (i === 1 ? 1 : 0), C.eye);
      } else {
        for (let y = -1; y < 2; y++) for (let x = 0; x < 2; x++) put(cx + x, cy + y, C.eye);
        put(cx, cy - 1, C.white);
      }
      put(cx + (side < 0 ? -2 : 3), cy + 3, C.cheek);
      put(cx + (side < 0 ? -1 : 2), cy + 3, C.cheek);
    }
    put(23, cy + 2, C.eye);
    put(24, cy + 2, C.eye);
  });

const shadow = (p) =>
  paint((put) => {
    const half = Math.round(p.rx * (1 - p.up / 30));
    for (let x = 24 - half; x < 24 + half; x++) put(x, FLOOR + 1, C.shade);
    for (let x = 26 - half; x < 22 + half; x++) put(x, FLOOR + 2, C.shade);
  });

const ground = () =>
  paint((put) =>
    each((x, y) => {
      if (y < FLOOR) return;
      const blade = (x * 7 + 3) % 5;
      if (y === FLOOR) {
        if (blade < 2) put(x, y, C.grassDark);
      } else if (y < FLOOR + 3) put(x, y, C.grass);
      else if (y === FLOOR + 3) put(x, y, blade % 2 ? C.grassDark : C.grass);
      else put(x, y, (x * 5 + y * 3) % 11 === 0 ? C.soilDark : C.soil);
    }),
  );

export function slimeState() {
  // 웅크린 자세는 앞뒤 프레임에서 같으므로 그림자를 연결해 둔다.
  const shadows = POSES.map(shadow);
  shadows[1] = shadows[0];
  const make = (name, cels, props) => createLayer({ name, cels, ...props });
  const slime = createFolder({
    name: '슬라임',
    label: 5,
    children: [
      make('몸', POSES.map(body)),
      make('명암', POSES.map(shading), { clip: true, opacity: 80 }),
      make('선화', POSES.map(line)),
      make('얼굴', POSES.map(face), { label: 2 }),
    ],
  });
  return {
    w: W,
    h: H,
    fps: 12,
    frames: POSES.map((p) => createFrame(p.ms)),
    layers: [
      createPaper(pack(0xbf, 0xe3, 0xf0)),
      make('땅', [ground()], { fixed: true, label: 4 }),
      make('그림자', shadows, { opacity: 35 }),
      slime,
    ],
    tags: [
      { id: uid('T'), name: '점프', from: 1, to: 6, dir: 'forward', color: '#e08a4b' },
      { id: uid('T'), name: '착지', from: 7, to: 7, dir: 'forward', color: '#5b8def' },
    ],
    sel: null,
  };
}
