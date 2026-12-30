import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pack, parseHex, toHex, rgbToHsv, hsvToRgb, svToTriangle, triangleToSv } from '../src/core/color.js';
import { composite, BLEND_MODES } from '../src/core/blend.js';
import * as S from '../src/core/state.js';
import * as O from '../src/core/ops.js';
import { changedRegion, renderFrame, pickColor } from '../src/core/compositor.js';
import { rect } from '../src/core/util.js';
import * as R from '../src/core/raster.js';
import * as Sel from '../src/core/selection.js';
import * as T from '../src/core/transform.js';
import { Doc } from '../src/core/document.js';
import { Stroke, brushStamp } from '../src/tools/brush.js';

const RED = pack(255, 0, 0);
const BLUE = pack(0, 0, 255);
const HALF = pack(0, 0, 0, 128);

const show = (mask, w) => {
  const rows = [];
  for (let i = 0; i < mask.length; i += w) rows.push([...mask.slice(i, i + w)].map((v) => (v ? '#' : '.')).join(''));
  return rows.join('\n');
};

function stampPicture(shape, size) {
  const mask = new Uint8Array(size * size);
  const o = Math.floor(size / 2);
  for (const [x, y] of brushStamp(shape, size).pts) mask[(y + o) * size + x + o] = 1;
  return show(mask, size);
}

const fillCel = (w, h, c, x = 0, y = 0) => S.makeCel(x, y, w, h, new Uint32Array(w * h).fill(c));

test('색 변환', () => {
  assert.equal(toHex(parseHex('#a1b2c3')), '#a1b2c3');
  assert.equal(parseHex('zz'), null);
  for (const [r, g, b] of [[12, 200, 77], [255, 255, 255], [0, 0, 0], [250, 3, 129]]) {
    const { h, s, v } = rgbToHsv(r, g, b);
    assert.deepEqual(hsvToRgb(h, s, v), { r, g, b });
  }
});

test('컬러 서클의 삼각형', () => {
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} ≠ ${b}`);
  // 꼭짓점: 순색은 오른쪽, 흰색은 왼쪽 위, 검정은 왼쪽 아래
  const corners = [svToTriangle(1, 1), svToTriangle(0, 1), svToTriangle(0.7, 0)];
  [[1, 0], [-0.5, -Math.sqrt(3) / 2], [-0.5, Math.sqrt(3) / 2]].forEach(([x, y], i) => {
    near(corners[i].x, x, `꼭짓점 ${i} x`);
    near(corners[i].y, y, `꼭짓점 ${i} y`);
  });
  for (let s = 0; s <= 1; s += 0.1) {
    for (let v = 0.1; v <= 1; v += 0.1) {
      const p = svToTriangle(s, v);
      assert.ok(Math.hypot(p.x, p.y) <= 1 + 1e-9);
      const back = triangleToSv(p.x, p.y);
      near(back.s, s, '채도');
      near(back.v, v, '명도');
    }
  }
  assert.deepEqual(triangleToSv(-0.5, Math.sqrt(3) / 2), { s: null, v: 0 });
  // 밖을 누르면 가장 가까운 변이나 꼭짓점의 색
  assert.deepEqual(triangleToSv(5, 0), { s: 1, v: 1 });
  assert.deepEqual(triangleToSv(-3, -4), { s: 0, v: 1 });
  assert.deepEqual(triangleToSv(-3, 4), { s: null, v: 0 });
  const gray = triangleToSv(-2, 0);
  near(gray.s, 0, '왼쪽 변은 무채색');
  near(gray.v, 0.5, '왼쪽 변의 가운데');
  const deep = triangleToSv(1, Math.sqrt(3));
  near(deep.s, 1, '오른쪽 아래 변은 채도가 가장 높다');
  near(deep.v, 0.5, '오른쪽 아래 변의 가운데');
});

test('합성: 표준·반투명·클리핑', () => {
  const r = rect(0, 0, 1, 1);
  const px = (c) => ({ px: Uint32Array.of(c), x: 0, y: 0, w: 1, h: 1 });
  const d = Uint32Array.of(pack(255, 255, 255));
  composite(d, 1, r, px(HALF));
  assert.equal(d[0], pack(127, 127, 127));
  const e = Uint32Array.of(0);
  composite(e, 1, r, px(RED), 50);
  assert.equal(e[0], pack(255, 0, 0, 128));
  const f = Uint32Array.of(0);
  composite(f, 1, r, px(RED), 100, 'normal', true);
  assert.equal(f[0], 0, '바탕이 투명하면 클리핑된 레이어는 보이지 않는다');
  const g = Uint32Array.of(pack(100, 200, 50));
  composite(g, 1, r, px(pack(128, 128, 128)), 100, 'multiply');
  assert.equal(g[0], pack(50, 100, 25));
});

test('모든 합성 모드가 0–255 범위의 값을 낸다', () => {
  const src = { x: 0, y: 0, w: 1, h: 1, px: new Uint32Array(1) };
  const steps = [0, 1, 64, 127, 128, 200, 254, 255];
  for (const m of BLEND_MODES) {
    if (!m) continue;
    for (const a of steps) for (const b of steps) for (const al of [1, 128, 255]) {
      const d = Uint32Array.of(pack(a, b, 255 - a, al));
      src.px[0] = pack(b, a, 255 - b, 200);
      composite(d, 1, rect(0, 0, 1, 1), src, 80, m.id);
      assert.ok(Number.isFinite(d[0]) && d[0] >>> 24 >= Math.min(al, 160), `${m.id} ${a} ${b}`);
    }
  }
});

test('붓 모양은 좌우·상하 대칭이고 작은 크기는 도트 붓답다', () => {
  assert.equal(stampPicture('round', 1), '#');
  assert.equal(stampPicture('round', 2), '##\n##');
  for (let n = 1; n <= 40; n++) {
    const p = stampPicture('round', n).split('\n');
    assert.equal(p.length, n);
    assert.deepEqual(p, [...p].reverse(), `상하 대칭 ${n}`);
    assert.deepEqual(p, p.map((l) => [...l].reverse().join('')), `좌우 대칭 ${n}`);
    assert.ok(p[0].includes('#') && p.every((l) => l.includes('#')), `빈 줄 없음 ${n}`);
  }
});

test('직선·타원·채우기', () => {
  const pts = [];
  R.plotLine(0, 0, 5, 2, (x, y) => pts.push([x, y]));
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts.at(-1), [5, 2]);
  const even = [];
  R.plotEvenLine(0, 0, 7, 3, (x, y) => even.push(y));
  assert.deepEqual(even, [0, 0, 1, 1, 2, 2, 3, 3], '2:1 직선은 두 칸씩 고르게');

  const w = 6;
  const px = new Uint32Array(36);
  for (let i = 0; i < 6; i++) px[i * w + 3] = RED;
  const f = R.floodRegion(px, w, 6, 0, 0);
  assert.equal([...f.mask].filter(Boolean).length, 18);
  assert.deepEqual(f.bounds, rect(0, 0, 3, 6));
  const all = R.floodRegion(px, w, 6, 0, 0, { contiguous: false });
  assert.equal([...all.mask].filter(Boolean).length, 30);
});

test('대각선으로만 이어진 곳은 diagonal일 때만 채운다', () => {
  const w = 4;
  const px = new Uint32Array(16).fill(RED);
  for (let i = 0; i < 4; i++) px[i * w + i] = 0;
  assert.equal([...R.floodRegion(px, w, 4, 0, 0).mask].filter(Boolean).length, 1);
  assert.equal([...R.floodRegion(px, w, 4, 0, 0, { diagonal: true }).mask].filter(Boolean).length, 4);
  const back = new Uint32Array(16).fill(RED);
  for (let i = 0; i < 4; i++) back[i * w + (3 - i)] = 0;
  assert.equal([...R.floodRegion(back, w, 4, 3, 0, { diagonal: true }).mask].filter(Boolean).length, 4);
});

test('픽셀 퍼펙트는 ㄱ자 모서리를 없앤다', () => {
  const out = R.pixelPerfect([[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]]);
  assert.deepEqual(out, [[0, 0], [1, 1], [2, 2]]);
  assert.deepEqual(R.pixelPerfect([[0, 0], [1, 0], [2, 0]]), [[0, 0], [1, 0], [2, 0]]);
});

test('둘러싸고 칠하기는 막힌 곳만 고른다', () => {
  const w = 7;
  const px = new Uint32Array(49);
  for (let i = 1; i <= 5; i++) for (const [x, y] of [[i, 1], [i, 5], [1, i], [5, i]]) px[y * w + x] = RED;
  const area = new Uint8Array(49).fill(1);
  assert.equal([...R.enclosedRegion(px, w, 7, area)].filter(Boolean).length, 9);
});

test('선택 범위: 합치기·반전·넓히기·경계선', () => {
  const a = Sel.makeSelection(Sel.rectMask(8, 8, 1, 1, 3, 3), 8, 8);
  assert.equal(a.count, 9);
  assert.equal(Sel.combineSelection(a, Sel.rectMask(8, 8, 3, 3, 4, 4), 8, 8, 'add').count, 12);
  assert.equal(Sel.combineSelection(a, Sel.rectMask(8, 8, 3, 3, 4, 4), 8, 8, 'sub').count, 8);
  assert.equal(Sel.combineSelection(a, Sel.rectMask(8, 8, 3, 3, 4, 4), 8, 8, 'and').count, 1);
  assert.equal(Sel.invertSelection(a, 8, 8).count, 55);
  assert.equal(Sel.shrinkSelection(Sel.selectAll(8, 8), 1).count, 36);
  assert.equal(Sel.selectionEdges(a).length, 4, '사각형 경계선은 네 변');
});

test('셀: 캔버스 밖 내용을 지키고 빈 가장자리를 잘라 낸다', () => {
  const cel = fillCel(4, 4, RED, -2, -2);
  const big = S.expandCel(cel, 8, 8);
  assert.deepEqual([big.x, big.y, big.w, big.h], [-2, -2, 10, 10]);
  const back = S.trimCel(big);
  assert.deepEqual([back.x, back.y, back.w, back.h], [-2, -2, 4, 4]);
  assert.equal(S.celPixels(cel, 8, 8).filter(Boolean).length, 4);
});

test('레이어: 폴더로 묶기, 옮기기, 결합', () => {
  let st = S.createState({ w: 4, h: 4 });
  const base = st.layers[1].id;
  st = S.updateLayer(st, base, (l) => ({ ...l, cels: [fillCel(4, 4, RED)] }));
  const add = O.addRasterLayer(st, base);
  st = S.updateLayer(add.state, add.id, (l) => ({ ...l, cels: [fillCel(2, 2, BLUE)], opacity: 100 }));
  assert.equal(st.layers.at(-1).name, '레이어 2');
  const flat = renderFrame(st, 0);
  assert.equal(flat[0], BLUE);
  assert.equal(flat[15], RED);

  const merged = O.mergeDown(st, add.id);
  assert.equal(merged.state.layers.length, 2);
  assert.deepEqual(renderFrame(merged.state, 0), flat);

  const g = O.groupLayers(st, new Set([base, add.id]));
  assert.equal(g.state.layers.length, 2);
  assert.deepEqual(S.findLayer(g.state, g.id).layer.children.map((l) => l.id), [base, add.id]);
  assert.deepEqual(renderFrame(g.state, 0), flat);
  assert.equal(O.moveLayers(g.state, new Set([g.id]), g.id, 0), null, '폴더를 자기 안으로 옮길 수 없다');
  const un = O.ungroupFolder(g.state, g.id);
  assert.deepEqual(un.state.layers.map((l) => l.id), st.layers.map((l) => l.id));

  const swapped = O.nudgeLayer(st, add.id, -1);
  assert.deepEqual(swapped.layers.map((l) => l.id), [st.layers[0].id, add.id, base]);
  assert.equal(O.nudgeLayer(swapped, add.id, -1), null, '용지 아래로는 내려가지 않는다');
});

test('클리핑과 경계 효과', () => {
  let st = S.createState({ w: 5, h: 5, paper: null });
  const base = st.layers[0].id;
  st = S.updateLayer(st, base, (l) => ({ ...l, cels: [fillCel(1, 1, RED, 2, 2)] }));
  const add = O.addRasterLayer(st, base, { clip: true, cels: [fillCel(5, 5, BLUE)] });
  const px = renderFrame(add.state, 0);
  assert.equal(px[12], BLUE);
  assert.equal(px.filter(Boolean).length, 1);

  const lined = S.updateLayer(st, base, { outline: { on: true, size: 1, color: BLUE, round: true } });
  const out = renderFrame(lined, 0);
  assert.equal(out.filter((c) => c === BLUE).length, 4);
  assert.equal(out[12], RED);
  const square = S.updateLayer(st, base, { outline: { on: true, size: 1, color: BLUE, round: false } });
  assert.equal(renderFrame(square, 0).filter((c) => c === BLUE).length, 8);
  assert.equal(pickColor(lined, 0, 2, 1), BLUE);
});

test('부분 합성은 전체 합성과 같다', () => {
  let st = S.createState({ w: 9, h: 9 });
  const base = st.layers[1].id;
  st = S.updateLayer(st, base, (l) => ({ ...l, cels: [fillCel(5, 5, RED, 1, 1)], outline: { on: true, size: 2, color: BLUE, round: true }, opacity: 70 }));
  const g = O.groupLayers(st, new Set([base]));
  st = S.updateLayer(g.state, g.id, { blend: 'multiply', opacity: 60 });
  const full = renderFrame(st, 0);
  const part = new Uint32Array(81).fill(123);
  renderFrame(st, 0, { out: part, region: rect(2, 3, 7, 6) });
  for (let y = 3; y < 6; y++) for (let x = 2; x < 7; x++) assert.equal(part[y * 9 + x], full[y * 9 + x]);
  assert.equal(part[0], 123);
});

test('프레임: 추가·복제·삭제·연결과 태그', () => {
  let st = S.createState({ w: 2, h: 2 });
  const id = st.layers[1].id;
  st = S.updateLayer(st, id, (l) => ({ ...l, cels: [fillCel(2, 2, RED)] }));
  st = O.insertFrame(st, 1, 0, 'copy');
  let cels = S.findLayer(st, id).layer.cels;
  assert.equal(st.frames.length, 2);
  assert.notEqual(cels[0], cels[1], '복사한 셀은 따로 고칠 수 있다');
  st = O.insertFrame(st, 2, 1, 'link');
  cels = S.findLayer(st, id).layer.cels;
  assert.equal(cels[1], cels[2], '연결한 셀은 같은 셀이다');
  const edited = S.updateLayer(st, id, (l) => S.withCel(l, 2, fillCel(1, 1, BLUE)));
  cels = S.findLayer(edited, id).layer.cels;
  assert.equal(cels[1], cels[2], '연결된 셀은 함께 바뀐다');
  assert.equal(cels[0].px[0], RED);

  const tagged = O.addTag(st, 1, 2, '걷기').state;
  assert.deepEqual([O.insertFrame(tagged, 0, 0).tags[0].from, O.insertFrame(tagged, 0, 0).tags[0].to], [2, 3]);
  assert.deepEqual([O.insertFrame(tagged, 2, 1).tags[0].from, O.insertFrame(tagged, 2, 1).tags[0].to], [1, 3]);
  assert.deepEqual([O.deleteFrames(tagged, 0, 0).tags[0].from, O.deleteFrames(tagged, 0, 0).tags[0].to], [0, 1]);
  assert.deepEqual([O.deleteFrames(tagged, 0, 1).tags[0].from, O.deleteFrames(tagged, 0, 1).tags[0].to], [0, 0]);
  assert.equal(O.deleteFrames(tagged, 1, 2).tags.length, 0);
  assert.equal(O.deleteFrames(tagged, 0, 2), null, '마지막 프레임은 지울 수 없다');

  const dup = O.duplicateFrames(st, 0, 1);
  assert.equal(dup.frames.length, 5);
  const moved = O.moveFrames(st, 0, 0, 3);
  assert.deepEqual(moved.state.frames.map((f) => f.id), [st.frames[1].id, st.frames[2].id, st.frames[0].id]);
  assert.equal(moved.at, 2);
});

test('고정 레이어는 모든 프레임에 보인다', () => {
  let st = S.createState({ w: 2, h: 2, frames: 3, paper: null });
  const id = st.layers[0].id;
  st = S.updateLayer(st, id, (l) => S.withCel(l, 1, fillCel(2, 2, RED)));
  assert.equal(renderFrame(st, 0)[0], 0);
  st = O.setLayerFixed(st, id, true, 1);
  for (let f = 0; f < 3; f++) assert.equal(renderFrame(st, f)[0], RED);
  st = O.insertFrame(st, 3, 2, 'empty');
  assert.equal(renderFrame(st, 3)[0], RED);
  st = O.setLayerFixed(st, id, false, 0);
  assert.equal(S.findLayer(st, id).layer.cels.length, 4);
});

test('캔버스 뒤집기·회전·크기', () => {
  let st = S.createState({ w: 4, h: 2, paper: null });
  const id = st.layers[0].id;
  st = S.updateLayer(st, id, (l) => ({ ...l, cels: [fillCel(1, 1, RED, 0, 0)] }));
  assert.equal(renderFrame(O.flipCanvas(st, true), 0)[3], RED);
  assert.equal(renderFrame(O.flipCanvas(st, false), 0)[4], RED);
  const r1 = O.rotateCanvas(st, 1);
  assert.deepEqual([r1.w, r1.h], [2, 4]);
  assert.equal(renderFrame(r1, 0)[1], RED, '시계 방향 90°면 왼쪽 위가 오른쪽 위로 간다');
  assert.deepEqual(renderFrame(O.rotateCanvas(r1, 3), 0), renderFrame(st, 0));
  assert.deepEqual(renderFrame(O.rotateCanvas(O.rotateCanvas(st, 2), 2), 0), renderFrame(st, 0));
  const big = O.scaleImage(st, 8, 4);
  assert.equal(renderFrame(big, 0).filter((c) => c === RED).length, 4);
  const crop = O.resizeCanvas(st, 2, 2, -1, 0);
  assert.equal(renderFrame(crop, 0).filter(Boolean).length, 0);
  assert.equal(renderFrame(O.resizeCanvas(crop, 4, 2, 1, 0), 0)[0], RED, '잘린 부분은 다시 넓히면 돌아온다');
});

test('자유 변형: 제자리, 2배, 90° 회전', () => {
  const img = { w: 3, h: 2, px: Uint32Array.of(1, 2, 3, 4, 5, 6).map((v) => (v | 0xff000000) >>> 0) };
  const same = T.transformImage(img, rect(5, 5, 8, 7));
  assert.deepEqual([same.x, same.y, same.w, same.h], [5, 5, 3, 2]);
  assert.deepEqual([...same.px], [...img.px]);
  const twice = T.transformImage(img, rect(0, 0, 6, 4), { method: 'rotsprite' });
  assert.equal(twice.px[0], twice.px[1]);
  assert.equal(twice.px[5], img.px[2]);
  const sq = { w: 2, h: 2, px: Uint32Array.of(1, 2, 3, 4).map((v) => (v | 0xff000000) >>> 0) };
  const turned = T.transformImage(sq, rect(0, 0, 2, 2), { angle: Math.PI / 2 });
  assert.deepEqual([turned.w, turned.h], [2, 2]);
  assert.deepEqual([...turned.px], [...T.rotateImage(sq, 1).px]);
});

test('획: 실행 취소, 대칭, 선택 범위, 겹쳐 그리기', () => {
  const doc = new Doc(S.createState({ w: 8, h: 8, paper: null }));
  const one = brushStamp('round', 1);
  let s = new Stroke(doc, { color: RED, opacity: 50 });
  s.lineTo(0, 0, one);
  s.lineTo(3, 0, one);
  s.lineTo(0, 0, one);
  assert.ok(s.finish('펜'));
  assert.equal(renderFrame(doc.state, 0)[1], pack(255, 0, 0, 128), '한 획 안에서는 겹쳐도 진해지지 않는다');
  assert.equal(doc.cursor, 1);
  doc.undo();
  assert.equal(renderFrame(doc.state, 0).filter(Boolean).length, 0);
  doc.redo();
  assert.equal(renderFrame(doc.state, 0).filter(Boolean).length, 4);

  s = new Stroke(doc, { color: BLUE, symmetry: { h: true, v: true, x: 4, y: 4 } });
  s.lineTo(1, 1, one);
  s.finish('펜');
  const px = renderFrame(doc.state, 0);
  for (const i of [9, 14, 49, 54]) assert.equal(px[i], BLUE);

  doc.commit('선택', { ...doc.state, sel: Sel.makeSelection(Sel.rectMask(8, 8, 0, 0, 1, 7), 8, 8) });
  s = new Stroke(doc, { color: 0 });
  s.lineTo(0, 1, one);
  s.lineTo(7, 1, one);
  s.finish('지우개');
  const after = renderFrame(doc.state, 0);
  assert.equal(after[9], 0, '선택 범위 안은 지워진다');
  assert.equal(after[14], BLUE, '선택 범위 밖은 그대로다');

  s = new Stroke(doc, { color: RED });
  assert.equal(s.finish('빈 획'), false);
  assert.equal(doc.preview, null);
});

test('픽셀 퍼펙트 획은 모서리 픽셀을 되돌린다', () => {
  const doc = new Doc(S.createState({ w: 8, h: 8, paper: null }));
  const one = brushStamp('round', 1);
  const s = new Stroke(doc, { color: RED, perfect: true });
  for (const [x, y] of [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]]) s.lineTo(x, y, one);
  s.finish('펜');
  const px = renderFrame(doc.state, 0);
  assert.equal(px.filter(Boolean).length, 3);
  for (const i of [0, 9, 18]) assert.equal(px[i], RED);
});

test('작업 내역 묶기와 레이어 삭제 뒤 되돌리기', () => {
  const doc = new Doc(S.createState({ w: 2, h: 2 }));
  const id = doc.layerId;
  doc.commit('불투명도', S.updateLayer(doc.state, id, { opacity: 80 }), { key: 'op' });
  doc.commit('불투명도', S.updateLayer(doc.state, id, { opacity: 60 }), { key: 'op' });
  assert.equal(doc.history.length, 2);
  doc.undo();
  assert.equal(doc.layer.opacity, 100);
  const add = O.addRasterLayer(doc.state, id);
  doc.commit('신규 레이어', add.state, { layerId: add.id });
  assert.equal(doc.history.length, 2, '되돌린 뒤 새 작업을 하면 앞의 다시 실행은 사라진다');
  const del = O.deleteLayers(doc.state, new Set([add.id]));
  doc.commit('레이어 삭제', del.state, { layerId: del.id });
  assert.equal(doc.layerId, id);
  doc.undo();
  assert.equal(doc.layerId, add.id);
  assert.equal(O.deleteLayers(del.state, new Set([id])), null, '마지막 레이어는 지울 수 없다');
});

test('바뀐 곳만 다시 합성해도 전체를 합성한 것과 같다', () => {
  // 난수로 만든 그림을 이리저리 고치면서, 부분 합성 결과가 언제나 전체 합성과 같은지 본다.
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  const w = 23;
  const h = 17;
  const cel = () => {
    const cw = 1 + rnd(12);
    const ch = 1 + rnd(12);
    const px = Uint32Array.from({ length: cw * ch }, () => (rnd(3) ? ((rnd(2) ? 255 : 120) * 0x1000000 + rnd(0xffffff)) >>> 0 : 0));
    return S.makeCel(rnd(w) - 4, rnd(h) - 4, cw, ch, px);
  };
  const layer = (o) => S.createLayer({ cels: [cel(), cel()], ...o });
  let state = {
    ...S.createState({ w, h, frames: 2 }),
    layers: [S.createPaper(), layer(), layer({ clip: true, blend: 'multiply' }), S.createFolder({ opacity: 70, blend: 'normal', outline: { on: true, size: 2, color: 0xff0000ff, round: true }, children: [layer(), layer({ opacity: 50 })] })],
  };
  let frame = 0;
  const out = renderFrame(state, frame);
  let partial = 0;
  for (let i = 0; i < 300; i++) {
    const before = state;
    const old = frame;
    const flat = S.flattenLayers(state.layers).filter((e) => e.layer.type === 'raster');
    const { layer: target } = flat[rnd(flat.length)];
    const kind = rnd(5);
    if (kind === 0) frame = 1 - frame;
    else if (kind === 1) state = S.updateLayer(state, target.id, { opacity: 30 + rnd(70) });
    else {
      const now = S.celAt(target, frame);
      const px = now?.w ? now.px.slice() : null;
      if (px) px[rnd(px.length)] = (0xff000000 + rnd(0xffffff)) >>> 0;
      state = S.updateLayer(state, target.id, (l) => S.withCel(l, frame, px && kind < 4 ? S.makeCel(now.x, now.y, now.w, now.h, px) : cel()));
    }
    const region = changedRegion(before, old, state, frame);
    if (region) {
      partial++;
      renderFrame(state, frame, { out, region });
    } else renderFrame(state, frame, { out });
    assert.deepEqual([...out], [...renderFrame(state, frame)], `${i}번째 변경`);
  }
  assert.ok(partial > 150);
});
