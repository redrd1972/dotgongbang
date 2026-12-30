// 파일 저장이 막힌 화면에서 그림을 건지는 창

import { h } from '../dom.js';
import { openDialog } from '../dialog.js';

/** picture: { data, type, project } — project면 레이어까지 들어 있는 PNG다. 없으면 까닭만 알린다. */
export async function blockedDialog(picture) {
  const why = 'claude.ai가 이 화면에서 파일 저장을 막았습니다. 로그인하지 않고 공개 링크로 열었을 때 주로 그렇습니다.';
  if (!picture) {
    return openDialog({
      title: '저장할 수 없습니다',
      width: 400,
      body: [h('p.message', why), h('p.message', '이 형식은 로그인한 뒤에 저장할 수 있습니다. 그리던 그림은 ‘저장’을 누르면 여기서도 꺼낼 수 있습니다.')],
      buttons: [{ label: '확인', value: true, primary: true }],
    });
  }
  const url = URL.createObjectURL(new Blob([picture.data], { type: picture.type }));
  try {
    return await openDialog({
      title: '그림을 직접 저장해 주세요',
      width: 420,
      body: [
        h('p.message', why),
        h('div.save-picture', h('img', { src: url, alt: '저장할 그림', draggable: true })),
        h('p.message', h('b', '그림을 오른쪽 클릭하고 ‘이미지를 다른 이름으로 저장’을 누르세요.')),
        picture.project && h('p.message.small', '이 PNG에는 레이어와 프레임이 모두 들어 있습니다. 나중에 ‘열기’로 열면 이어서 그릴 수 있습니다. 다른 프로그램에서 고쳐 저장하면 그림만 남습니다.'),
      ],
      buttons: [{ label: '닫기', value: true, primary: true }],
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
