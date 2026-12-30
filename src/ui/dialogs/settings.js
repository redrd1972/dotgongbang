// 환경 설정, 그리드 설정, 어니언 스킨 설정. 바꾸는 즉시 화면에 반영된다.

import { checkbox, h, numberInput, select, slider } from '../dom.js';
import { confirmDialog, openDialog, row } from '../dialog.js';
import { DEFAULT_SETTINGS } from '../../app.js';

const CLOSE = [{ label: '닫기', value: true, primary: true }];

const color = (app, key, label) => {
  const input = h('input.color', { type: 'color', value: app.settings[key], 'aria-label': label });
  input.addEventListener('input', () => app.updateSettings({ [key]: input.value }));
  return input;
};
const check = (app, key, label, title) => checkbox({ label, title, value: app.settings[key], onChange: (v) => app.updateSettings({ [key]: v }) }).el;
const number = (app, key, label, min, max, width = 48) => numberInput({ value: app.settings[key], min, max, width, label, onChange: (v) => app.updateSettings({ [key]: v }) }).el;

export function gridDialog(app) {
  return openDialog({
    title: '그리드 설정',
    width: 340,
    modal: false,
    buttons: CLOSE,
    body: [
      row('픽셀 그리드', check(app, 'grid', '표시'), color(app, 'gridColor', '픽셀 그리드 색')),
      h('p.message.small', '픽셀 그리드는 600% 이상 확대했을 때 보입니다.'),
      row('타일 그리드', check(app, 'tileGrid', '표시'), color(app, 'tileColor', '타일 그리드 색')),
      row('타일 크기', number(app, 'tileW', '타일 폭', 2, 512), h('span', '×'), number(app, 'tileH', '타일 높이', 2, 512), h('span', 'px')),
    ],
  });
}

export function onionDialog(app) {
  const s = app.settings;
  return openDialog({
    title: '어니언 스킨 설정',
    width: 340,
    modal: false,
    buttons: CLOSE,
    body: [
      row('어니언 스킨', check(app, 'onion', '표시')),
      row('이전 프레임', number(app, 'onionPrev', '이전 프레임 수', 0, 8), h('span', '장'), color(app, 'onionPrevColor', '이전 프레임 색')),
      row('다음 프레임', number(app, 'onionNext', '다음 프레임 수', 0, 8), h('span', '장'), color(app, 'onionNextColor', '다음 프레임 색')),
      row('진하기', slider({ label: '진하기', value: s.onionOpacity, min: 5, max: 100, onInput: (v) => app.updateSettings({ onionOpacity: v }) }).el),
      row('색 입히기', check(app, 'onionTint', '이전·다음 프레임을 색으로 구분')),
      row('범위', check(app, 'onionLayerOnly', '편집 중인 레이어만')),
    ],
  });
}

export function settingsDialog(app) {
  const s = app.settings;
  const pick = (key, label, options) => select({ label, value: s[key], options, onChange: (v) => app.updateSettings({ [key]: v }) }).el;
  return openDialog({
    title: '환경 설정',
    width: 420,
    modal: false,
    buttons: [
      { label: '닫기', value: true, primary: true },
      {
        label: '처음 설정으로',
        run: async () => {
          const ok = await confirmDialog('처음 설정으로', '화면과 표시 설정을 처음 상태로 되돌릴까요? 그림과 컬러 세트는 그대로입니다.', { ok: '되돌리기' });
          if (!ok) return false;
          app.updateSettings(DEFAULT_SETTINGS);
          return true;
        },
      },
    ],
    body: [
      row('화면 색', pick('theme', '화면 색', [{ id: 'dark', name: '어둡게' }, { id: 'light', name: '밝게' }])),
      row('화면 농도', slider({ label: '화면 농도', value: s.density, min: 0, max: 100, onInput: (v) => app.updateSettings({ density: v }) }).el),
      row('투명 부분 무늬', pick('checker', '투명 부분 무늬', [{ id: 'light', name: '밝은 체크' }, { id: 'mid', name: '중간 체크' }, { id: 'dark', name: '어두운 체크' }])),
      row('마우스 휠', pick('wheel', '마우스 휠', [{ id: 'zoom', name: '확대/축소' }, { id: 'pan', name: '화면 이동 (Ctrl+휠로 확대)' }])),
      row('선택 범위', check(app, 'launcher', '선택 범위 런처 표시')),
      row('타임라인', check(app, 'timelineThumbs', '셀에 작은 그림 표시')),
    ],
  });
}
