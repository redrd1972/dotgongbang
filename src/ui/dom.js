// 화면 요소를 만드는 작은 도우미들

import { clamp, onNextFrame } from '../core/util.js';
import { icon } from './icons.js';

/** h('div.panel', {title, onclick}, 자식...) */
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props instanceof Node || typeof props === 'string' || typeof props === 'number' || Array.isArray(props)) {
    children.unshift(props);
  } else if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key in el && !key.includes('-') && key !== 'list' && key !== 'form' && key !== 'role') el[key] = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export function iconButton(name, title, onclick, props = {}) {
  const b = h('button.icon-btn', { type: 'button', title, 'aria-label': title, onclick, ...props }, icon(name));
  // 단추를 눌러도 캔버스 단축키가 계속 듣도록 초점을 뺏지 않는다.
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  return b;
}

/** 설명에 단축키가 들어가는 단추. 단축키를 바꾸면 설명도 따라 바뀐다. */
export function followKeys(app, el, title) {
  const sync = () => {
    el.title = title();
    el.setAttribute('aria-label', el.title);
  };
  app.on('keys', sync);
  sync();
  return el;
}

/** 명령을 부르는 아이콘 단추 */
export const commandButton = (app, id, name = app.command(id).icon) => followKeys(app, iconButton(name, '', () => app.run(id)), () => app.command(id).title);

/** 열린 그림이 있을 때만 쓸 수 있는 요소들. 없으면 흐리게 하고 누르지 못하게 한다. */
export function needsDoc(app, ...els) {
  const sync = () => {
    for (const el of els) el.inert = !app.doc;
  };
  app.on('docs', sync);
  sync();
}

export const setOn = (el, on) => {
  el.classList.toggle('on', Boolean(on));
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
};

/** 숫자 칸. Enter나 초점을 잃을 때 값이 확정된다. */
export function numberInput({ value, min = -Infinity, max = Infinity, step = 1, width = 44, digits = 0, label = '', onChange }) {
  const show = (v) => (digits ? Number(v).toFixed(digits) : String(Math.round(v)));
  let current = value;
  const input = h('input.num', {
    type: 'text',
    inputMode: 'decimal',
    spellcheck: false,
    value: show(value),
    style: { width: `${width}px` },
    'aria-label': label,
  });
  const apply = (v, emit = true) => {
    const n = Number(v);
    if (Number.isFinite(n)) {
      current = clamp(digits ? n : Math.round(n), min, max);
      if (emit) onChange?.(current);
    }
    input.value = show(current);
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('change', () => apply(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      apply(input.value);
      input.blur();
    } else if (e.key === 'Escape') {
      input.value = show(current);
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      apply(current + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1));
      e.preventDefault();
    } else return;
    e.stopPropagation();
  });
  return {
    el: input,
    get value() {
      return current;
    },
    set(v) {
      current = v;
      if (document.activeElement !== input) input.value = show(v);
    },
  };
}

/**
 * 클립스튜디오식 막대 슬라이더: 막대를 끌거나 숫자를 입력한다.
 * curve가 1보다 크면 작은 값 쪽을 더 세밀하게 고를 수 있다.
 */
export function slider({ label, value, min = 0, max = 100, step = 1, curve = 1, digits = 0, numWidth = 38, onInput, onChange, title, gradient, number = true }) {
  const toPos = (v) => ((v - min) / (max - min)) ** (1 / curve);
  const toVal = (p) => {
    const v = min + (max - min) * clamp(p, 0, 1) ** curve;
    return clamp(Math.round(v / step) * step, min, max);
  };
  let current = value;
  const bar = h('div.fill');
  const knob = h('div.knob');
  const track = h('div.track', { tabIndex: 0, role: 'slider', 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max }, bar, knob);
  if (gradient) track.classList.add('gradient');
  const num = numberInput({ value, min, max, step, digits, width: numWidth, label, onChange: (v) => commit(v) });
  const row = h('div.slider', { title }, label && number ? h('span.label', label) : null, track, number ? num.el : null);

  const paint = () => {
    const p = toPos(current) * 100;
    bar.style.width = `${p}%`;
    knob.style.left = `${p}%`;
    track.setAttribute('aria-valuenow', current);
    num.set(current);
  };
  const live = (v) => {
    if (v === current) return;
    current = v;
    paint();
    onInput?.(v);
  };
  const commit = (v) => {
    current = v;
    paint();
    onInput?.(v);
    onChange?.(v);
  };
  const at = (e) => {
    const r = track.getBoundingClientRect();
    return toVal((e.clientX - r.left) / r.width);
  };
  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    track.classList.add('drag');
    live(at(e));
  });
  track.addEventListener('pointermove', (e) => {
    if (track.classList.contains('drag')) live(at(e));
  });
  const end = () => {
    if (!track.classList.contains('drag')) return;
    track.classList.remove('drag');
    onChange?.(current);
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    commit(clamp(current + d * step * (e.shiftKey ? 10 : 1), min, max));
  });
  row.addEventListener(
    'wheel',
    (e) => {
      if (document.activeElement !== num.el && !e.ctrlKey) return;
      e.preventDefault();
      commit(clamp(current + (e.deltaY < 0 ? step : -step), min, max));
    },
    { passive: false },
  );
  paint();
  return {
    el: row,
    track,
    get value() {
      return current;
    },
    set(v) {
      current = v;
      paint();
    },
    background(css) {
      track.style.background = css;
    },
  };
}

export function select({ options, value, onChange, label, title }) {
  const el = h('select.select', { title: title ?? label, 'aria-label': label });
  const build = (list) => {
    el.replaceChildren();
    for (const o of list) el.append(o ? h('option', { value: o.id }, o.name) : document.createElement('hr'));
  };
  build(options);
  el.value = value;
  el.addEventListener('change', () => {
    onChange?.(el.value);
    el.blur();
  });
  return { el, set: (v) => (el.value = v), build };
}

export function checkbox({ label, value, onChange, title }) {
  const box = h('input', { type: 'checkbox', checked: value });
  box.addEventListener('change', () => {
    onChange?.(box.checked);
    box.blur();
  });
  return { el: h('label.check', { title }, box, h('span', label)), box, set: (v) => (box.checked = v), get value() { return box.checked; } };
}

/** 아이콘 여러 개 가운데 하나 고르기 */
export function iconChoice({ options, value, onChange, label }) {
  const buttons = new Map();
  const row = h('div.choice', { role: 'group', 'aria-label': label });
  for (const o of options) {
    const b = iconButton(o.icon, o.name, () => {
      set(o.id);
      onChange?.(o.id);
    });
    buttons.set(o.id, b);
    row.append(b);
  }
  const set = (v) => buttons.forEach((b, id) => setOn(b, id === v));
  set(value);
  return { el: row, set };
}

/** CSS 크기에 맞춘 고해상도 캔버스 */
export function fitCanvas(canvas, w, h2) {
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h2 * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h2}px`;
  }
  return dpr;
}

/** 픽셀 배열을 캔버스로 */
export function pixelsToCanvas(px, w, h2, canvas = document.createElement('canvas')) {
  canvas.width = w;
  canvas.height = h2;
  const data = new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.byteLength), w, h2);
  canvas.getContext('2d').putImageData(data, 0, 0);
  return canvas;
}

/** 요소를 끌 때의 공통 처리 */
export function dragHandle(el, { start, move, end }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const ctx = start?.(e);
    if (ctx === false) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const onMove = (ev) => move(ev, ctx);
    const onEnd = (ev) => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
      end?.(ev, ctx);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
  });
}

/** 좁아서 넘친 단추 줄을 마우스 휠로 옆으로 밀 수 있게 한다. */
export function wheelSideways(el) {
  el.addEventListener('wheel', (e) => {
    if (e.ctrlKey || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft += e.deltaY + e.deltaX;
    e.preventDefault();
  }, { passive: false });
  return el;
}

/** 화면에 보일 때만 다시 그리는 팔레트용. 돌려준 함수를 부르면 다음 화면 갱신 때 draw를 한 번 실행한다. */
export function whenShown(el, draw) {
  const run = onNextFrame(() => {
    if (el.isConnected && el.offsetWidth > 0) draw();
  });
  // 탭이 바뀌어 다시 나타나거나 크기가 달라지면 새로 그린다.
  new ResizeObserver(run).observe(el);
  return run;
}
