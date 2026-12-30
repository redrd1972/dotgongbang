// 컬러 세트(팔레트): 기본 제공 세트와 파일 형식(.gpl .hex .pal .act)

import { APP_NAME } from '../name.js';
import { packedToHsv, luminance, parseHex, pack, toHex } from './color.js';

const set = (name, hexes) => ({ name, colors: hexes.trim().split(/\s+/).map((h) => parseHex(h)) });

export const DEFAULT_SETS = [
  set(`${APP_NAME} 기본 40`, `
    1b1420 3a2c3f 5e4a5f 8a7384 b8a5ae e4d9d6 ffffff
    3b1725 6e2437 a93b3f d9604a f0955c f9c784 fdeab8
    43281f 6d4630 9a6b41 c79a5e e6c98d
    17302f 22543f 3c7f47 74ab4c b9d168 eaf2a2
    18244f 25458c 2f77bd 4db0dc 97e0e8 def7f0
    2c1a4a 542f7d 8d4fae c883cc f0bfdd
    7a1f4e b83a6b ea6f92 f9b0b4`),
  set('PICO-8', `000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa`),
  set('Sweetie 16', `1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57`),
  set('DB32', `
    000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74
    306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30`),
  set('Endesga 32', `
    be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e
    124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569`),
  set('게임보이 4색', `0f380f 306230 8bac0f 9bbc0f`),
  set('흑백 16단계', Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, '0').repeat(3)).join(' ')),
];

export function parsePalette(name, bytes) {
  const ext = name.split('.').pop().toLowerCase();
  const title = name.replace(/\.[^.]+$/, '');
  if (ext === 'act') {
    const count = bytes.length >= 772 ? (bytes[768] << 8) | bytes[769] || 256 : Math.min(256, Math.floor(bytes.length / 3));
    const colors = [];
    for (let i = 0; i < count; i++) colors.push(pack(bytes[i * 3], bytes[i * 3 + 1], bytes[i * 3 + 2]));
    return { name: title, colors };
  }
  const text = new TextDecoder().decode(bytes);
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const colors = [];
  let label = title;
  const triple = (line) => {
    const m = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
    if (m && m.slice(1, 4).every((v) => Number(v) <= 255)) colors.push(pack(Number(m[1]), Number(m[2]), Number(m[3])));
  };
  if (/^GIMP Palette/i.test(text)) {
    for (const line of lines) {
      if (/^Name:/i.test(line)) label = line.slice(5).trim() || label;
      else if (!line.startsWith('#')) triple(line);
    }
  } else if (/^JASC-PAL/i.test(text)) {
    lines.slice(3).forEach(triple);
  } else {
    for (const m of text.matchAll(/(?:^|[^0-9a-f])(?:#|0x|ff)?([0-9a-f]{6})(?![0-9a-f])/gim)) colors.push(parseHex(m[1]));
  }
  if (!colors.length) throw new Error('팔레트에서 색을 찾지 못했습니다.');
  return { name: label, colors: colors.slice(0, 1024) };
}

export function paletteToGpl({ name, colors }) {
  const rows = colors.map((c) => {
    const v = (sh) => String((c >>> sh) & 255).padStart(3, ' ');
    return `${v(0)} ${v(8)} ${v(16)}\t${toHex(c).slice(1)}`;
  });
  return `GIMP Palette\nName: ${name}\nColumns: 8\n#\n${rows.join('\n')}\n`;
}

/** 색상 → 명도 순으로 정렬한다. 회색 계열은 맨 앞에 모은다. */
export function sortColors(colors) {
  const key = (c) => {
    const { h, s } = packedToHsv(c);
    return [s < 0.12 ? -1 : Math.floor(((h + 15) % 360) / 30), luminance(c)];
  };
  return colors
    .map((c) => [c, key(c)])
    .sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1])
    .map(([c]) => c);
}

/** 그림에 쓰인 색을 많이 쓴 순서로 모은다. */
export function collectColors(images, limit = 256) {
  const count = new Map();
  for (const px of images) {
    for (let i = 0; i < px.length; i++) {
      const c = px[i];
      if (c >>> 24 < 128) continue;
      const k = (c | 0xff000000) >>> 0;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c);
}
