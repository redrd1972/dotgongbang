// 표시 메뉴와 창 메뉴

import { APP_NAME } from '../name.js';
import { gridDialog, onionDialog, settingsDialog } from '../ui/dialogs/settings.js';
import { aboutDialog, shortcutsDialog } from '../ui/dialogs/help.js';
import { shortcutSettingsDialog } from '../ui/dialogs/shortcuts.js';

export function viewCommands(app) {
  const view = () => app.view;
  const setting = (id, label, icon, key, prop) => ({
    id, label, icon, key, global: true, session: 'keep', checked: () => app.settings[prop], run: () => app.toggleSetting(prop),
  });
  return [
    { id: 'zoom-in', label: '확대', icon: 'zoom-in', session: 'keep', key: ['Ctrl+Equal', 'Ctrl+NumpadAdd'], repeat: true, run: () => view().zoomStep(1) },
    { id: 'zoom-out', label: '축소', icon: 'zoom-out', session: 'keep', key: ['Ctrl+Minus', 'Ctrl+NumpadSubtract'], repeat: true, run: () => view().zoomStep(-1) },
    { id: 'zoom-100', label: '픽셀 등배 (100%)', icon: 'actual', session: 'keep', key: 'Ctrl+Alt+Digit0', run: () => view().setZoom(1) },
    { id: 'zoom-fit', label: '전체 표시', icon: 'fit', session: 'keep', key: ['Ctrl+Digit0', 'Ctrl+Numpad0'], run: () => view().fit() },
    { id: 'rotate-left', label: '왼쪽으로 회전', icon: 'undo', session: 'keep', key: 'Minus', repeat: true, run: () => view().setRotation(app.doc.view.rot - 15) },
    { id: 'rotate-right', label: '오른쪽으로 회전', icon: 'redo', session: 'keep', key: 'Equal', repeat: true, run: () => view().setRotation(app.doc.view.rot + 15) },
    { id: 'view-flip-h', label: '좌우 반전', note: '보는 화면만', icon: 'flip-h', key: 'KeyA', session: 'keep', checked: () => app.doc?.view.flipX, run: () => view().flipView('x') },
    { id: 'view-flip-v', label: '상하 반전', note: '보는 화면만', icon: 'flip-v', session: 'keep', checked: () => app.doc?.view.flipY, run: () => view().flipView('y') },
    { id: 'view-reset', label: '회전과 반전 되돌리기', icon: 'reset', session: 'keep', run: () => view().resetView() },
    setting('grid', '픽셀 그리드', 'grid', 'Ctrl+Quote', 'grid'),
    setting('tile-grid', '타일 그리드', 'tile-grid', 'Ctrl+Shift+Quote', 'tileGrid'),
    { id: 'grid-settings', label: '그리드 설정…', global: true, session: 'keep', run: () => gridDialog(app) },
    setting('wrap', '타일 모드 (이어 붙여 그리기)', 'tile', 'Shift+KeyT', 'wrap'),
    setting('sym-h', '좌우 대칭 그리기', 'sym-h', 'Shift+KeyX', 'symH'),
    setting('sym-v', '상하 대칭 그리기', 'sym-v', 'Shift+KeyY', 'symV'),
    {
      id: 'sym-center', label: '대칭축을 가운데로', enabled: () => app.settings.symH || app.settings.symV,
      run: () => {
        app.doc.symmetry = { x: app.doc.w / 2, y: app.doc.h / 2 };
        view().redrawOverlay();
      },
    },
    { id: 'onion-settings', label: '어니언 스킨 설정…', global: true, session: 'keep', run: () => onionDialog(app) },
    { id: 'palettes', label: '모든 팔레트 숨기기', key: 'Tab', global: true, session: 'keep', checked: () => app.layout.el.classList.contains('focus'), run: () => app.layout.el.classList.toggle('focus') },
    { id: 'theme', label: '밝은 화면 / 어두운 화면', icon: 'actual', global: true, session: 'keep', run: () => app.updateSettings({ theme: app.settings.theme === 'dark' ? 'light' : 'dark' }) },
    { id: 'wheel-shape', label: '컬러 서클 사각형 / 삼각형', icon: 'wheel-triangle', global: true, session: 'keep', run: () => app.updateSettings({ wheelShape: app.settings.wheelShape === 'triangle' ? 'square' : 'triangle' }) },
    { id: 'layout-reset', label: '팔레트 배치를 처음으로', icon: 'reset', global: true, session: 'keep', run: () => app.layout.reset() },
    { id: 'settings', label: '환경 설정…', icon: 'gear', key: 'Ctrl+KeyK', global: true, session: 'keep', run: () => settingsDialog(app) },
    { id: 'shortcuts', label: '단축키 목록…', icon: 'info', key: 'F1', global: true, session: 'keep', run: () => shortcutsDialog(app) },
    { id: 'shortcut-settings', label: '단축키 설정…', icon: 'gear', key: 'Ctrl+Shift+Alt+KeyK', global: true, session: 'keep', run: () => shortcutSettingsDialog(app) },
    { id: 'about', label: `${APP_NAME} 정보…`, global: true, session: 'keep', run: () => aboutDialog() },
  ];
}
