// 대화상자와 알림

import { h, iconButton, dragHandle } from './dom.js';

const stack = [];

export const dialogOpen = () => stack.length > 0;

/**
 * 대화상자를 띄우고 결과를 약속(Promise)으로 돌려준다.
 * buttons: [{label, value, primary, run}] — run이 false를 돌려주면 닫지 않는다.
 * 취소하면 null.
 */
export function openDialog({ title, body, buttons, width = 380, onOpen, modal = true }) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const close = (value) => {
      const i = stack.indexOf(entry);
      if (i < 0) return;
      stack.splice(i, 1);
      layer.remove();
      document.removeEventListener('keydown', onKey, true);
      if (before instanceof HTMLElement && before !== document.body) before.focus?.();
      resolve(value);
    };
    const list = buttons ?? [{ label: '확인', value: true, primary: true }, { label: '취소', value: null }];
    const press = async (b) => {
      const result = b.run ? await b.run() : undefined;
      if (result === false) return;
      close(result === undefined ? b.value : result);
    };
    const head = h('div.dialog-head', h('span', title), iconButton('close', '닫기', () => close(null)));
    const foot = h(
      'div.dialog-foot',
      list.map((b) => h('button.btn', { type: 'button', className: b.primary ? 'btn primary' : 'btn', onclick: () => press(b) }, b.label)),
    );
    const box = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: { width: `${width}px` } }, head, h('div.dialog-body', body), foot);
    const layer = h('div.dialog-layer', { className: modal ? 'dialog-layer' : 'dialog-layer clear' }, box);
    const moveTo = (left, top) => {
      box.style.position = 'fixed';
      box.style.margin = '0';
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    };
    dragHandle(head, {
      start: (e) => {
        if (e.target.closest('button')) return false;
        const r = box.getBoundingClientRect();
        return { dx: e.clientX - r.left, dy: e.clientY - r.top };
      },
      move: (e, c) => {
        moveTo(Math.min(window.innerWidth - 60, Math.max(60 - box.offsetWidth, e.clientX - c.dx)), Math.min(window.innerHeight - 30, Math.max(0, e.clientY - c.dy)));
      },
    });
    const onKey = (e) => {
      if (stack[stack.length - 1] !== entry) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(null);
      } else if (e.key === 'Enter' && !e.isComposing && !['TEXTAREA', 'BUTTON'].includes(e.target.tagName)) {
        e.preventDefault();
        e.stopPropagation();
        e.target.blur?.();
        const primary = list.find((b) => b.primary);
        if (primary) press(primary);
      }
    };
    const entry = { close };
    stack.push(entry);
    document.body.append(layer);
    // 결과를 보면서 고르는 창은 그림을 가리지 않게 왼쪽 팔레트 위에 띄운다.
    const stage = modal ? null : document.querySelector('.stage')?.getBoundingClientRect();
    if (stage) moveTo(Math.min(Math.max(46, stage.left - width + 90), Math.max(8, window.innerWidth - width - 8)), stage.top + 10);
    document.addEventListener('keydown', onKey, true);
    onOpen?.(box, close);
    const first = box.querySelector('.dialog-body input:not([type=checkbox]), .dialog-body select, .dialog-body textarea');
    (first ?? foot.querySelector('.primary') ?? foot.querySelector('button'))?.focus();
  });
}

export function confirmDialog(title, message, { ok = '확인', cancel = '취소' } = {}) {
  return openDialog({
    title,
    width: 360,
    body: h('p.message', message),
    buttons: [{ label: ok, value: true, primary: true }, { label: cancel, value: null }],
  });
}

export function promptDialog(title, label, value) {
  const input = h('input.text', { type: 'text', value, 'aria-label': label });
  return openDialog({
    title,
    width: 320,
    body: h('label.row', h('span', label), input),
    buttons: [{ label: '확인', primary: true, run: () => input.value }, { label: '취소', value: null }],
    onOpen: () => setTimeout(() => input.select(), 0),
  });
}

/** 대화상자의 '이름: 값' 한 줄 */
export const row = (label, ...controls) => h('div.row', h('span.row-label', label), h('div.row-controls', controls));

export function mountToasts(app, host) {
  const box = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
  host.append(box);
  app.on('toast', ({ message, kind }) => {
    for (const old of box.children) if (old.textContent === message) old.remove();
    const el = h('div.toast', { className: `toast ${kind}` }, message);
    box.append(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => el.classList.add('gone'), kind === 'error' ? 6000 : 2800);
    setTimeout(() => el.remove(), kind === 'error' ? 6400 : 3200);
  });
}
