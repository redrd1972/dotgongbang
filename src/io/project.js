// 프로젝트 파일(.dotart). ZIP 안에 project.json과 셀 픽셀, 미리보기 그림을 넣는다.

import { APP_NAME } from '../name.js';
import { bytesOf, decodeText, encodeText } from './bytes.js';
import { encodePng } from './png.js';
import { packFile, readZip, writeZip } from './zip.js';
import { celAt, collectCels, createFolder, createLayer, createPaper, flattenLayers, makeCel } from '../core/state.js';
import { renderFrame } from '../core/compositor.js';
import { uid } from '../core/util.js';

export const EXT = '.dotart';
const VERSION = 1;

const LAYER_KEYS = ['type', 'name', 'visible', 'locked', 'lockAlpha', 'clip', 'reference', 'draft', 'opacity', 'blend', 'label', 'fixed', 'outline', 'tint', 'open', 'color'];

function layerToJson(layer, cels) {
  const out = {};
  for (const k of LAYER_KEYS) if (layer[k] !== undefined && layer[k] !== null) out[k] = layer[k];
  if (layer.cels) out.cels = layer.cels.map((c) => (c ? cels.get(c) : -1));
  if (layer.children) out.children = layer.children.map((l) => layerToJson(l, cels));
  return out;
}

const packedCels = new WeakMap();

/** 셀은 바뀌지 않으므로 압축한 결과를 기억해 둔다. 다음 저장은 새로 그린 셀만 압축하면 된다. */
async function packCel(cel) {
  if (!packedCels.has(cel)) packedCels.set(cel, await packFile(bytesOf(cel.px)));
  return packedCels.get(cel);
}

/** preview를 끄면 미리보기 그림을 넣지 않는다(자동 저장). */
export async function saveProject(doc, colorSet = null, { preview = true } = {}) {
  const { state } = doc;
  const cels = new Map([...collectCels(state)].map((c, i) => [c, i]));
  const order = flattenLayers(state.layers).map((e) => e.layer.id);
  const json = {
    app: 'dotgongbang',
    version: VERSION,
    w: state.w,
    h: state.h,
    fps: state.fps,
    frames: state.frames.map((f) => ({ ms: f.ms })),
    tags: state.tags.map(({ name, from, to, color, dir }) => ({ name, from, to, color, dir })),
    layers: state.layers.map((l) => layerToJson(l, cels)),
    cels: [...cels.keys()].map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
    active: { layer: order.indexOf(doc.layerId), frame: doc.frame },
    symmetry: doc.symmetry,
    colorSet,
  };
  const files = [{ name: 'project.json', data: encodeText(JSON.stringify(json)) }];
  if (preview) files.push({ name: 'preview.png', data: await encodePng(renderFrame(state, 0), state.w, state.h), store: true });
  for (const [cel, i] of cels) if (cel.w) files.push({ name: `cels/${i}.bin`, packed: await packCel(cel) });
  return writeZip(files);
}

const int = (v, lo, hi, name) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`프로젝트 파일의 값이 잘못되었습니다: ${name}`);
  return v;
};

/** {state, layerId, frame, symmetry, colorSet} */
export async function loadProject(bytes) {
  const files = readZip(bytes);
  if (!files.has('project.json')) throw new Error(`${APP_NAME} 프로젝트 파일이 아닙니다.`);
  const json = JSON.parse(decodeText(await files.get('project.json')()));
  if (json.app !== 'dotgongbang') throw new Error(`${APP_NAME} 프로젝트 파일이 아닙니다.`);
  if (json.version > VERSION) throw new Error('더 새로운 버전에서 저장한 파일입니다. 프로그램을 업데이트해 주세요.');
  const w = int(json.w, 1, 8192, '캔버스 폭');
  const h = int(json.h, 1, 8192, '캔버스 높이');
  if (!Array.isArray(json.frames) || !json.frames.length) throw new Error('프로젝트 파일에 프레임이 없습니다.');

  const cels = await Promise.all(
    json.cels.map(async (c, i) => {
      if (!c.w || !c.h) return makeCel(0, 0, 0, 0, new Uint32Array(0));
      const file = files.get(`cels/${i}.bin`);
      const data = file && (await file());
      if (!data || data.length !== c.w * c.h * 4) throw new Error('셀 그림의 일부가 손상되었습니다.');
      return makeCel(c.x, c.y, c.w, c.h, new Uint32Array(data.buffer, data.byteOffset, c.w * c.h));
    }),
  );
  const count = json.frames.length;
  const toLayer = (l) => {
    const props = Object.fromEntries(LAYER_KEYS.filter((k) => k !== 'type' && l[k] !== undefined).map((k) => [k, l[k]]));
    if (l.type === 'paper') return { ...createPaper(), ...props };
    if (l.type === 'folder') return createFolder({ ...props, children: (l.children ?? []).map(toLayer) });
    const list = Array.from({ length: l.fixed ? 1 : count }, (_, i) => cels[l.cels?.[i]] ?? null);
    return createLayer({ ...props, cels: list });
  };
  const state = {
    w,
    h,
    fps: json.fps ?? 12,
    frames: json.frames.map((f) => ({ id: uid('F'), ms: Math.max(10, Math.round(f.ms) || 100) })),
    layers: json.layers.map(toLayer),
    tags: (json.tags ?? []).filter((t) => t.from <= t.to && t.to < count).map((t) => ({ ...t, id: uid('T') })),
    sel: null,
  };
  const flat = flattenLayers(state.layers);
  if (!flat.some((e) => e.layer.type === 'raster')) state.layers.push(createLayer({ cels: new Array(count).fill(null) }));
  return {
    state,
    layerId: flat[json.active?.layer]?.layer.id ?? null,
    frame: Math.min(Math.max(0, json.active?.frame ?? 0), count - 1),
    symmetry: json.symmetry ?? null,
    colorSet: json.colorSet ?? null,
  };
}

/** 시험용: 두 상태가 같은 그림인지 */
export function sameState(a, b) {
  const strip = (state) => {
    const frames = state.frames.map((f) => f.ms);
    const layers = flattenLayers(state.layers).map(({ layer, depth }) => [
      depth,
      ...LAYER_KEYS.map((k) => layer[k] ?? null),
      ...state.frames.map((_, f) => {
        const c = celAt(layer, f);
        return c ? [c.x, c.y, c.w, c.h, ...c.px].join() : null;
      }),
    ]);
    return JSON.stringify([state.w, state.h, state.fps, frames, layers, state.tags.map((t) => [t.name, t.from, t.to, t.color, t.dir])]);
  };
  return strip(a) === strip(b);
}
