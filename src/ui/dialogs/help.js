// 단축키 목록과 프로그램 정보

import { h } from '../dom.js';
import { openDialog } from '../dialog.js';
import { keyLabel, toolKeyId } from '../../commands/keymap.js';
import { APP_NAME } from '../../name.js';

const CLOSE = [{ label: '닫기', value: true, primary: true }];

const table = (rows) => h('table.keys', rows.map(([key, label]) => h('tr', h('th', h('kbd', key)), h('td', label))));

export function shortcutsDialog(app) {
  const tools = app.groups.map((g) => [app.keymap.keysOf(toolKeyId(g.id)).map(keyLabel).join(', '), g.name]).filter(([key]) => key);
  const mouse = [
    ['휠', '확대/축소'],
    ['가운데 버튼 끌기 · Space', '화면 이동'],
    ['Ctrl+Space', '확대 (Alt를 더하면 축소)'],
    ['Shift+Space', '화면 회전'],
    ['Shift+Alt+위아래로 끌기', '확대/축소'],
    ['Alt 또는 오른쪽 클릭', '스포이트 (그리기 도구)'],
    ['Shift+클릭', '마지막 점에서 직선으로 잇기'],
    ['Ctrl+끌기', '레이어 이동'],
    ['방향키', '이동·선택 도구: 그림 옮기기 / 그 밖의 도구: 프레임과 레이어 이동'],
  ];
  return openDialog({
    title: '단축키 목록',
    width: 760,
    buttons: [
      {
        label: '단축키 바꾸기…',
        run: () => {
          setTimeout(() => app.run('shortcut-settings'));
          return true;
        },
      },
      ...CLOSE,
    ],
    body: h(
      'div.key-columns.scroll',
      h('section', h('h3', '도구'), table(tools)),
      h('section', h('h3', '그리기와 보기'), table(mouse)),
      app.commandGroups.map((g) => {
        const rows = g.list.filter((c) => c.keys.length).map((c) => [c.shortcut, c.note ? `${c.name} (${c.note})` : c.name]);
        return rows.length ? h('section', h('h3', g.name), table(rows)) : null;
      }),
    ),
  });
}

export function aboutDialog() {
  return openDialog({
    title: `${APP_NAME} 정보`,
    width: 380,
    buttons: CLOSE,
    body: [
      h('p.message', '레이어와 애니메이션 프레임을 갖춘 도트 그림 프로그램입니다.'),
      h('p.message.small', '화면 배치는 CLIP STUDIO PAINT에 익숙한 사람이 바로 쓸 수 있게 만들었습니다. CELSYS와는 관계가 없는 별개의 프로그램입니다.'),
      h('p.message.small', '그림은 이 컴퓨터에만 저장되고 어디로도 전송되지 않습니다.'),
    ],
  });
}
