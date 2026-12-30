// 캔버스 둘레: 문서 탭, 상태 표시줄, 선택 범위 런처, 위쪽 커맨드 바

import { commandButton, fill, followKeys, h, iconButton, needsDoc, numberInput, setOn, slider, wheelSideways } from './dom.js';
import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { posToZoom, zoomToPos } from './palettes/navigator.js';
import { TextSession, TransformSession } from '../tools/sessions.js';
import { clamp, onNextFrame } from '../core/util.js';

// ── 문서 탭 ──────────────────────────────────────────────────────

export function docTabs(app) {
  const el = h('div.doc-tabs', { role: 'tablist', 'aria-label': '열린 그림' });
  const draw = () => {
    fill(
      el,
      app.docs.map((doc) => {
        const on = doc === app.doc;
        const tab = h(
          'div.doc-tab',
          { role: 'tab', tabIndex: 0, 'aria-selected': on ? 'true' : 'false', className: on ? 'doc-tab on' : 'doc-tab', title: `${doc.name} (${doc.w} × ${doc.h}px)` },
          h('span', doc.name),
          h('span.dirty', doc.modified ? '●' : ''),
          iconButton('close', '닫기', (e) => {
            e.stopPropagation();
            app.closeDoc(doc);
          }),
        );
        tab.addEventListener('click', () => app.activate(doc));
        tab.addEventListener('keydown', (e) => e.key === 'Enter' && app.activate(doc));
        tab.addEventListener('auxclick', (e) => e.button === 1 && app.closeDoc(doc));
        tab.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          app.activate(doc);
          openMenu([app.menuItem('file-save'), app.menuItem('file-save-as'), null, app.menuItem('file-close')], { x: e.clientX, y: e.clientY });
        });
        return tab;
      }),
      iconButton('plus', '신규', () => app.run('file-new')),
    );
  };
  app.on('docs', draw);
  app.on('state', draw);
  draw();
  return el;
}

// ── 상태 표시줄 ──────────────────────────────────────────────────

export function statusBar(app) {
  const { view } = app;
  const zoom = slider({ label: '확대율', value: 50, min: 0, max: 100, step: 0.5, number: false, onInput: (p) => app.doc && view.setZoom(posToZoom(p)) });
  const percent = numberInput({ value: 100, min: 6, max: 12800, width: 44, label: '확대율(%)', onChange: (v) => app.doc && view.setZoom(v / 100) });
  const angle = numberInput({ value: 0, min: -180, max: 180, digits: 1, width: 44, label: '회전 각도', onChange: (v) => app.doc && view.setRotation(v) });
  const size = h('span.cell');
  const frame = h('span.cell');
  const at = h('span.cell.at');
  const hint = h('span.hint');
  const run = (id) => () => app.run(id);
  const el = h(
    'div.status',
    iconButton('minus', '축소', run('zoom-out')),
    zoom.el,
    iconButton('plus', '확대', run('zoom-in')),
    percent.el,
    h('span.unit', '%'),
    commandButton(app, 'zoom-fit', 'fit'),
    h('span.bar'),
    icon('rotate'),
    angle.el,
    h('span.unit', '°'),
    iconButton('reset', '회전과 반전 되돌리기', run('view-reset')),
    h('span.bar'),
    size,
    frame,
    at,
    hint,
  );
  const sync = () => {
    const { doc } = app;
    if (!doc) {
      size.textContent = frame.textContent = at.textContent = '';
      return;
    }
    const v = doc.view;
    if (v.zoom) {
      zoom.set(zoomToPos(v.zoom));
      percent.set(v.zoom * 100);
    }
    angle.set(v.rot);
    size.textContent = `${doc.shown.w} × ${doc.shown.h}px`;
    const n = doc.state.frames.length;
    frame.textContent = n > 1 ? `프레임 ${doc.visibleFrame + 1} / ${n}` : '';
  };
  for (const type of ['docs', 'view', 'state', 'frame', 'play']) app.on(type, sync);
  app.on('pointer', (e) => {
    at.textContent = e && app.doc ? `X ${Math.floor(e.x)}  Y ${Math.floor(e.y)}` : '';
  });
  const showHint = () => {
    const sel = app.doc?.state.sel;
    hint.textContent = app.hint || (sel ? `선택 범위 ${sel.bounds.x1 - sel.bounds.x0} × ${sel.bounds.y1 - sel.bounds.y0}px` : '');
  };
  app.on('hint', showHint);
  app.on('state', showHint);
  app.on('docs', showHint);
  sync();
  needsDoc(app, el);
  return wheelSideways(el);
}

/** 열린 그림이 없을 때 캔버스 자리에 보이는 안내 */
export function welcome(app) {
  const start = (id, label) => {
    const cmd = app.command(id);
    return followKeys(app, h('button.btn', { type: 'button', onclick: () => app.run(id) }, icon(cmd.icon), label), () => cmd.title);
  };
  const el = h(
    'div.welcome',
    h('p', '열린 그림이 없습니다'),
    h('div.choices', start('file-new', '새로 만들기'), start('file-open', '열기'), start('sample', '예제 그림')),
    h('p.dim', 'PNG · GIF · Aseprite 파일은 이곳에 끌어다 놓아도 열립니다.'),
  );
  const sync = () => {
    el.hidden = Boolean(app.doc);
  };
  app.on('docs', sync);
  sync();
  return el;
}

// ── 선택 범위 런처와 확정 막대 ───────────────────────────────────

export function launcher(app) {
  const { view } = app;
  const el = h('div.launcher', { role: 'toolbar', 'aria-label': '선택 범위 런처' });
  el.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('textarea, input, select')) e.preventDefault();
  });
  let kind = null;
  let textarea = null;

  const button = (id) => {
    const cmd = app.command(id);
    return iconButton(cmd.icon, cmd.title, () => app.run(id));
  };

  const buildSelection = () =>
    fill(
      el,
      button('deselect'),
      button('select-invert'),
      button('grow-1'),
      button('shrink-1'),
      h('span.bar'),
      button('clear'),
      button('clear-outside'),
      button('copy-paste'),
      button('cut-paste'),
      button('transform'),
      button('flip-layer-h'),
      button('fill'),
      button('crop-selection'),
      h('span.bar'),
      iconButton('more', '그 밖의 작업', (e) =>
        openMenu(
          ['select-grow', 'select-shrink', 'select-border', null, 'copy', 'cut', 'copy-merged', null, 'show-launcher'].map((id) => id && app.menuItem(id)),
          { rect: e.currentTarget.getBoundingClientRect() },
        ),
      ),
    );

  const buildSession = (s) => {
    const parts = [];
    textarea = null;
    if (s instanceof TextSession) {
      textarea = h('textarea', { rows: 2, spellcheck: false, placeholder: '글자를 입력하세요', 'aria-label': '텍스트', value: s.text });
      textarea.addEventListener('input', () => s.set({ text: textarea.value }));
      textarea.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (e.key === 'Escape') s.cancel();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) s.commit();
      });
      parts.push(textarea);
    }
    if (s instanceof TransformSession) {
      parts.push(
        iconButton('flip-h', '좌우 반전', () => s.flip('x')),
        iconButton('flip-v', '상하 반전', () => s.flip('y')),
        iconButton('rotate', '시계 방향으로 90° 회전', () => s.setAngle(s.angle + 90)),
        iconButton('reset', '처음 상태로', () => s.reset()),
        h('span.bar'),
      );
    }
    fill(
      el,
      parts,
      h('button.btn.primary', { type: 'button', onclick: () => s.commit() }, icon('check'), '확정'),
      h('button.btn', { type: 'button', onclick: () => s.cancel() }, icon('close'), '취소'),
    );
    el.classList.toggle('with-text', Boolean(textarea));
    if (textarea) setTimeout(() => textarea?.focus(), 0);
  };

  const place = () => {
    const { doc, session } = app;
    const sel = doc?.shown.sel;
    const want = session ?? (sel && app.settings.launcher && app.settings.showSelection && !doc.playing ? 'selection' : null);
    if (want !== kind) {
      kind = want;
      el.classList.remove('with-text');
      if (kind === 'selection') buildSelection();
      else if (kind) buildSession(session);
    }
    // 끌고 있는 동안에는 그림을 가리지 않게 감춘다.
    const busy = Boolean(view.active) && !(session instanceof TextSession);
    el.style.display = kind ? 'flex' : 'none';
    el.style.visibility = busy ? 'hidden' : '';
    if (!kind || busy) return;
    const b = sel?.bounds;
    const pts = (session ? session.corners() : [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]).map((p) => view.toScreen(...p));
    const left = Math.min(...pts.map((p) => p[0]));
    const right = Math.max(...pts.map((p) => p[0]));
    const top = Math.min(...pts.map((p) => p[1]));
    const bottom = Math.max(...pts.map((p) => p[1]));
    const { width, height } = view.size;
    const w = el.offsetWidth;
    const ht = el.offsetHeight;
    const gap = session ? 18 : 10;
    let y = bottom + gap;
    // 아래에 자리가 없으면 위로, 위에도 없으면 화면 아래쪽에 붙인다.
    if (y + ht > height - 4) y = top - gap - ht >= 4 ? top - gap - ht : height - ht - 6;
    el.style.left = `${Math.round(clamp((left + right) / 2 - w / 2, 4, Math.max(4, width - w - 4)))}px`;
    el.style.top = `${Math.round(clamp(y, 4, Math.max(4, height - ht - 4)))}px`;
  };

  const schedule = onNextFrame(place);
  for (const type of ['docs', 'state', 'pixels', 'view', 'session', 'settings', 'play', 'active']) app.on(type, schedule);
  app.on('pressed', schedule);
  app.on('keys', () => {
    // 단추 설명에 든 단축키를 고치려고 다시 만든다.
    if (kind === 'selection') kind = null;
    schedule();
  });
  app.on('session-place', () => {
    schedule();
    textarea?.focus();
  });
  el.style.display = 'none';
  return el;
}

// ── 커맨드 바 ────────────────────────────────────────────────────

const BAR = [
  ['file-new', 'file-open', 'file-save', 'export'],
  ['undo', 'redo'],
  ['clear', 'clear-outside', 'fill', 'transform'],
  ['deselect', 'select-invert', 'show-selection'],
  ['grid', 'tile-grid', 'wrap', 'sym-h', 'sym-v'],
  ['onion', 'play'],
];

export function commandBar(app) {
  const buttons = [];
  const make = (id) => {
    const cmd = app.command(id);
    const b = commandButton(app, id);
    buttons.push({ b, cmd });
    return b;
  };
  const el = h('div.command-bar', { role: 'toolbar', 'aria-label': '커맨드 바' }, BAR.map((group, i) => [i > 0 && h('span.bar'), group.map(make)]), h('span.space'), ['shortcuts', 'settings'].map(make));
  const sync = onNextFrame(() => {
    for (const { b, cmd } of buttons) {
      b.disabled = !cmd.enabled();
      if (cmd.checked) setOn(b, cmd.checked());
    }
  });
  for (const type of ['docs', 'state', 'settings', 'play', 'session', 'active']) app.on(type, sync);
  sync();
  return wheelSideways(el);
}
