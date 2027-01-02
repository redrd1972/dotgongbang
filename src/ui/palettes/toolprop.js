// 도구 속성 팔레트. 변형이나 텍스트처럼 확정이 필요한 작업 중에는 그 설정을 보여 준다.

import { checkbox, fill, h, iconButton, iconChoice, numberInput, select, setOn, slider } from '../dom.js';
import { PARAMS } from '../../tools/defs.js';
import { TEXT_FONTS, TextSession, TransformSession } from '../../tools/sessions.js';
import { isFontFile } from '../../io/fonts.js';
import { drawStrokePreview, hasStroke } from '../stroke-preview.js';
import { inkColor } from './subtool.js';

function patternTile(test, name, color) {
  const c = h('canvas', { width: 8, height: 8, title: name });
  const g = c.getContext('2d');
  g.fillStyle = color;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (test(x, y)) g.fillRect(x, y, 1, 1);
  return c;
}

function patternField(spec, value, onChange) {
  const buttons = new Map();
  const grid = h('div.patterns', { role: 'group', 'aria-label': spec.label });
  const set = (v) => buttons.forEach((b, id) => setOn(b, id === v));
  for (const o of spec.options) {
    const b = h('button.pattern', { type: 'button', title: o.name, 'aria-label': o.name }, patternTile(o.test, o.name, inkColor()));
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => onChange(o.id));
    buttons.set(o.id, b);
    grid.append(b);
  }
  set(value);
  return { el: h('div.field.stack', h('span.label', spec.label), grid), set };
}

/** 항목 정의(PARAMS)에 맞는 조작 단추를 만든다. */
function makeField(app, key) {
  const spec = PARAMS[key];
  const value = app.params[key];
  const change = (v) => app.setParam(key, v);
  if (spec.type === 'slider') return slider({ label: spec.label, value, min: spec.min, max: spec.max, curve: spec.curve, onInput: change, title: spec.hint });
  if (spec.type === 'check') return checkbox({ label: spec.label, value, title: spec.hint, onChange: change });
  if (spec.type === 'pattern') return patternField(spec, value, change);
  const control = (spec.type === 'icons' ? iconChoice : select)({ label: spec.label, options: spec.options, value, onChange: change });
  return { el: h('div.field', h('span.label', spec.label), control.el), set: control.set };
}

function transformPanel(app, s) {
  const pair = (label, value, on) => {
    const n = numberInput({ value, min: 1, max: 6400, width: 52, label, onChange: on });
    return { n, el: h('div.field', h('span.label', label), n.el, h('span.unit', '%')) };
  };
  const sx = pair('가로 배율', s.scaleX, (v) => s.setScale('x', v));
  const sy = pair('세로 배율', s.scaleY, (v) => s.setScale('y', v));
  const angle = slider({ label: '회전', value: s.angle, min: -180, max: 180, onInput: (v) => s.setAngle(v) });
  const el = h(
    'div.fields',
    sx.el,
    sy.el,
    checkbox({ label: '가로세로 비율 고정', value: s.keepRatio, onChange: (v) => (s.keepRatio = v), title: '끄는 중에 Shift를 누르면 반대로 동작합니다' }).el,
    angle.el,
    h(
      'div.field',
      h('span.label', '보간 방법'),
      select({
        label: '보간 방법',
        value: s.method,
        options: [
          { id: 'rotsprite', name: '도트 다듬기 (RotSprite식)' },
          { id: 'nearest', name: '하드 윤곽 (최근접)' },
        ],
        onChange: (v) => s.setMethod(v),
      }).el,
    ),
    h(
      'div.field',
      iconButton('flip-h', '좌우 반전', () => s.flip('x')),
      iconButton('flip-v', '상하 반전', () => s.flip('y')),
      iconButton('rotate', '시계 방향으로 90°', () => s.setAngle(s.angle + 90)),
      iconButton('reset', '처음 상태로', () => s.reset()),
    ),
    h('p.note', '손잡이를 끌어 크기를, 상자 바깥을 끌어 각도를 바꿉니다. Enter로 확정, Esc로 취소합니다.'),
  );
  return {
    el,
    update() {
      sx.n.set(s.scaleX);
      sy.n.set(s.scaleY);
      angle.set(Math.round(s.angle));
    },
  };
}

function textPanel(app, s) {
  const { fonts } = app;
  /** 넣은 글꼴을 위에, 컴퓨터의 글꼴을 아래에 둔다. */
  const options = () => {
    const own = fonts.list.map(({ id, name }) => ({ id, name }));
    const { font } = s.o;
    if (!fonts.has(font) && !TEXT_FONTS.includes(font)) own.unshift({ id: font, name: isFontFile(font) ? '글꼴을 불러오는 중…' : font });
    return [...own, own.length ? null : undefined, ...TEXT_FONTS.map((f) => ({ id: f, name: f }))].filter((o) => o !== undefined);
  };
  const pick = select({ label: '글꼴', value: s.o.font, options: options(), onChange: (font) => s.set({ font }) });
  const drop = iconButton('trash', '이 글꼴을 목록에서 빼기', () => {
    const { name } = fonts.list.find((f) => f.id === s.o.font);
    fonts.remove(s.o.font);
    app.toast(`‘${name}’ 글꼴을 목록에서 뺐습니다. 글꼴 파일은 그대로 있습니다.`);
  });
  const update = () => {
    pick.build(options());
    pick.set(s.o.font);
    drop.disabled = !fonts.has(s.o.font);
  };
  update();
  const el = h(
    'div.fields',
    h('div.field', h('span.label', '글꼴'), pick.el),
    h('div.field', h('button.btn.small.wide', { type: 'button', title: '.ttf .otf .woff .woff2', onclick: () => app.run('font-add') }, '글꼴 파일 추가…'), drop),
    slider({ label: '크기', value: s.o.size, min: 6, max: 96, onInput: (size) => s.set({ size }) }).el,
    checkbox({ label: '굵게', value: s.o.bold, onChange: (bold) => s.set({ bold }) }).el,
    checkbox({ label: '기울임', value: s.o.italic, onChange: (italic) => s.set({ italic }) }).el,
    slider({ label: '획 굵기', value: 255 - s.o.threshold, min: 20, max: 235, onInput: (v) => s.set({ threshold: 255 - v }), title: '글자 가장자리를 어디까지 칠할지 정합니다' }).el,
    slider({ label: '글자 간격', value: s.o.spacing, min: -4, max: 16, onInput: (spacing) => s.set({ spacing }) }).el,
    slider({ label: '줄 간격', value: s.o.line, min: 80, max: 250, onInput: (line) => s.set({ line }) }).el,
    h('p.note', '캔버스 위 입력 칸에 글자를 쓰고, 글자를 끌어 자리를 옮깁니다. 색은 그리기 색을 따릅니다.'),
  );
  return { el, update };
}

export function toolpropPalette(app) {
  const body = h('div.scroll.toolprop');
  let fields = new Map();
  let panel = null;
  let stroke = null;

  const title = (text) => app.layout?.setTitle('toolprop', `도구 속성 [${text}]`);

  const build = () => {
    fields = new Map();
    stroke = null;
    const { session, sub } = app;
    if (session) {
      if (panel?.session !== session) {
        panel = session instanceof TransformSession ? transformPanel(app, session) : session instanceof TextSession ? textPanel(app, session) : null;
        if (panel) panel.session = session;
        fill(body, panel?.el);
        title(session.title);
      }
      return;
    }
    panel = null;
    if (hasStroke(sub)) {
      stroke = h('canvas.stroke-head');
      drawHead();
    }
    for (const key of sub.show) fields.set(key, makeField(app, key));
    fill(
      body,
      stroke,
      h('div.fields', [...fields.values()].map((f) => f.el), sub.note ? h('p.note', sub.note) : null),
    );
    title(sub.name);
  };

  const drawHead = () => {
    if (stroke) drawStrokePreview(stroke, app.sub, app.params, 92, 17, inkColor());
  };

  app.on('tool', build);
  app.on('params', (key) => {
    if (key === null) build();
    else {
      fields.get(key)?.set(app.params[key]);
      drawHead();
    }
  });
  app.on('session', () => (app.session && panel?.session === app.session ? panel.update() : build()));
  app.on('settings', (p) => p && 'theme' in p && !app.session && build());
  build();

  return {
    id: 'toolprop',
    title: '도구 속성',
    icon: 'property',
    el: h('div.column-palette', body),
    menu: () => [{ label: '처음 설정으로 되돌리기', icon: 'reset', run: () => app.resetParams() }],
  };
}
