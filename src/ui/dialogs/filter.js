// 결과를 바로 보면서 값을 정하는 필터 대화상자

import { checkbox, h, select, slider } from '../dom.js';
import { openDialog } from '../dialog.js';
import { filterCels } from '../../core/filters.js';
import { editableTargets } from '../../tools/move.js';
import { onNextFrame } from '../../core/util.js';

/**
 * fields: [{key, type:'slider'|'check'|'select', label, value, …}]
 * apply(px, w, h, values) → 새 픽셀
 */
export async function filterDialog(app, { title, fields, apply, note }) {
  const targets = editableTargets(app);
  if (!targets) return;
  const { doc } = app;
  app.stop();
  const ids = new Set(targets.map((l) => l.id));
  const { state, frame, picked } = doc;
  const values = Object.fromEntries(fields.map((f) => [f.key, f.value]));
  let all = false;
  let preview = true;

  const build = (everywhere) => filterCels(state, ids, everywhere ? null : frame, (px, w, ht) => apply(px, w, ht, values));
  const refresh = onNextFrame(() => {
    if (!alive) return;
    if (preview) doc.setPreview(build(false));
    else doc.clearPreview();
  });
  let alive = true;

  const set = (key) => (v) => {
    values[key] = v;
    refresh();
  };
  const controls = fields.map((f) => {
    if (f.type === 'slider') return slider({ label: f.label, value: f.value, min: f.min, max: f.max, numWidth: 42, onInput: set(f.key) }).el;
    if (f.type === 'check') return checkbox({ label: f.label, value: f.value, onChange: set(f.key) }).el;
    return h('div.field', h('span.label', f.label), select({ label: f.label, options: f.options, value: f.value, onChange: set(f.key) }).el);
  });
  refresh();
  const ok = await openDialog({
    title,
    width: 340,
    modal: false,
    body: h(
      'div.fields',
      controls,
      note && h('p.message.small', note()),
      h('div.split'),
      checkbox({ label: '미리보기', value: true, onChange: (v) => { preview = v; refresh(); } }).el,
      state.frames.length > 1 && checkbox({ label: '모든 프레임에 적용', value: false, onChange: (v) => (all = v) }).el,
    ),
  });
  alive = false;
  doc.clearPreview();
  if (ok) doc.commit(title, build(all), { picked });
}
