// 레이어 속성 팔레트

import { checkbox, fill, h, iconButton, setOn, slider } from '../dom.js';
import { pack, parseHex, toHex } from '../../core/color.js';
import { setLayerFixed } from '../../core/ops.js';
import { updateLayer } from '../../core/state.js';

const OUTLINE = { on: false, size: 1, color: 0xffffffff, round: true };
const TINT = { on: false, color: pack(0x3f, 0x7f, 0xf0) };

function colorField(app, label, value, onInput) {
  const input = h('input.color', { type: 'color', value: toHex(value), 'aria-label': label });
  input.addEventListener('input', () => onInput(parseHex(input.value)));
  return h(
    'div.field',
    h('span.label', label),
    input,
    iconButton('picker', '지금 그리기 색을 사용', () => {
      if (!app.paintColor) return;
      input.value = toHex(app.paintColor);
      onInput(app.paintColor);
    }),
  );
}

export function layerpropPalette(app) {
  const body = h('div.scroll.fields.pad');
  let key = '';

  const change = (label, patch, group = label) => {
    const { doc } = app;
    const id = doc.layerId;
    doc.commit(label, updateLayer(doc.state, id, patch), { key: `prop-${group}-${id}`, picked: doc.picked });
  };

  const build = () => {
    const layer = app.doc?.layer;
    // 값만 바뀌었을 때 다시 만들면 끌고 있던 슬라이더를 놓치므로 구조가 달라졌을 때만 만든다.
    const next = layer ? [layer.id, layer.type, layer.fixed, layer.outline?.on, layer.outline?.round, layer.tint?.on, layer.name].join('/') : '';
    if (next === key) return;
    key = next;
    if (!layer) {
      fill(body);
      return;
    }
    const outline = { ...OUTLINE, ...layer.outline };
    const tint = { ...TINT, ...layer.tint };
    const paper = layer.type === 'paper';
    const effect = (icon, title, on, run) => {
      const b = iconButton(icon, title, run);
      setOn(b, on);
      return b;
    };
    fill(
      body,
      h('div.prop-name', layer.name),
      paper
        ? colorField(app, '용지 색', layer.color, (color) => change('용지 색 변경', { color }))
        : [
            h(
              'div.field',
              h('span.label', '효과'),
              h(
                'div.choice',
                effect('outline', '경계 효과', outline.on, () => change('경계 효과', { outline: { ...outline, on: !outline.on } }, 'outline-on')),
                effect('tint', '레이어 컬러', tint.on, () => change('레이어 컬러 변경', { tint: { ...tint, on: !tint.on } }, 'tint-on')),
              ),
            ),
            outline.on && [
              slider({ label: '경계 두께', value: outline.size, min: 1, max: 8, onInput: (size) => change('경계 효과', (l) => ({ ...l, outline: { ...l.outline, size } })) }).el,
              colorField(app, '경계 색', outline.color, (color) => change('경계 효과', (l) => ({ ...l, outline: { ...l.outline, color } }))),
              checkbox({ label: '모서리를 둥글게', value: outline.round, onChange: (round) => change('경계 효과', { outline: { ...outline, round } }) }).el,
            ],
            tint.on && colorField(app, '레이어 색', tint.color, (color) => change('레이어 컬러 변경', (l) => ({ ...l, tint: { ...l.tint, color } }))),
            layer.type === 'raster' &&
              checkbox({
                label: '모든 프레임에 고정 (배경용)',
                value: layer.fixed,
                title: '프레임마다 따로 그리지 않고 한 장을 모든 프레임에 보여 줍니다',
                onChange: (on) => {
                  const { doc } = app;
                  const { state } = doc;
                  if (on && new Set(layer.cels.filter(Boolean)).size > 1) app.toast('현재 프레임의 그림만 남기고 고정했습니다. 실행 취소로 되돌릴 수 있습니다.');
                  doc.commit(on ? '모든 프레임에 고정' : '프레임별로 그리기', setLayerFixed(state, layer.id, on, doc.frame));
                },
              }).el,
          ],
    );
  };

  for (const type of ['docs', 'state', 'active']) app.on(type, build);
  build();
  return { id: 'layerprop', title: '레이어 속성', icon: 'property', el: h('div.column-palette', body) };
}
