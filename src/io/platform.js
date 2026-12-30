// 파일을 고르고 저장하는 방법. 브라우저가 할 수 있는 가장 나은 방법을 쓴다.

/** 저장 대화상자를 쓸 수 있는지(크롬·엣지) */
const canPick = () => typeof window.showSaveFilePicker === 'function' && window.self === window.top;

const cancelled = (e) => e?.name === 'AbortError';

/** 파일 고르기. [{file, handle}] — 취소하면 빈 목록 */
export async function pickFiles({ accept, description = '파일', multiple = true }) {
  if (typeof window.showOpenFilePicker === 'function' && window.self === window.top) {
    try {
      const handles = await window.showOpenFilePicker({ multiple, types: [{ description, accept: { 'application/octet-stream': accept } }] });
      return Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle })));
    } catch (e) {
      if (cancelled(e)) return [];
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = accept.join(',');
    input.style.display = 'none';
    const done = (list) => {
      input.remove();
      resolve(list);
    };
    input.addEventListener('change', () => done([...input.files].map((file) => ({ file, handle: null }))));
    input.addEventListener('cancel', () => done([]));
    document.body.append(input);
    input.click();
  });
}

async function writeHandle(handle, bytes) {
  const out = await handle.createWritable();
  await out.write(bytes);
  await out.close();
}

const canWrite = async (handle) => {
  try {
    return (await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted' || (await handle.requestPermission?.({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
};

/** claude.ai가 파일 저장을 막은 화면(로그인하지 않고 공개 링크로 연 때 등). data는 저장하려던 내용이다. */
export class SaveBlocked extends Error {
  constructor(data) {
    super('이 화면에서는 파일을 저장할 수 없습니다.');
    this.data = data;
  }
}

/** claude.ai가 주는 저장 기능. 줄 수 없으면 null이고, 답이 없을 때도 마냥 기다리지 않는다. */
function frameDownloads(ms) {
  const asked = window.claude.use('downloads').catch(() => null);
  return Promise.race([asked, new Promise((r) => setTimeout(r, ms, null))]);
}

/** 첫 답은 늦게 올 수 있어 프로그램을 열 때 미리 물어 둔다. */
export function prepareSaving() {
  if (window.claude?.use) frameDownloads(0);
}

const FRAME_ERRORS = {
  rate_limited: '저장 창이 이미 열려 있거나 너무 자주 저장했습니다. 잠시 뒤에 다시 해 주세요.',
  too_large: '파일이 너무 커서 저장할 수 없습니다.',
};

/** claude.ai 안에서 열렸을 때의 저장. 내려받기 링크가 막혀 있어 그쪽에서 주는 방법을 쓴다. */
async function saveInFrame(name, data) {
  const downloads = await frameDownloads(5000);
  if (!downloads) throw new SaveBlocked(data);
  // 정해진 확장자만 받아 주므로 프로젝트(ZIP)와 팔레트(글자)에는 알맞은 확장자를 덧붙인다.
  const filename = /\.(png|gif|zip|json|txt)$/i.test(name) ? name : name + (/\.gpl$/i.test(name) ? '.txt' : '.zip');
  try {
    await downloads.save({ filename, data: new Blob([data]) });
  } catch (e) {
    if (e?.code === 'declined') return null;
    if (FRAME_ERRORS[e?.code]) throw new Error(FRAME_ERRORS[e.code]);
    console.warn(e);
    throw new SaveBlocked(data);
  }
  return { handle: null, name: filename };
}

/**
 * 파일로 저장한다. bytes 대신 () => Promise<bytes> 를 넘기면 저장할 곳을 고른 뒤에 만든다.
 * handle: 전에 저장한 파일. 옮겨졌거나 쓸 수 없으면 onLost를 부르고 저장할 곳을 다시 묻는다.
 * 돌려주는 값: { handle, name } — 내려받기로 저장했으면 handle이 null, 취소하면 전체가 null
 */
export async function saveFile(name, bytes, { description = '파일', handle = null, onLost } = {}) {
  let data = null;
  const make = async () => (data ??= typeof bytes === 'function' ? await bytes() : bytes);
  /** 쓰기에 실패하면 false. 이때의 AbortError는 취소가 아니라 브라우저가 쓰기를 막은 것이다. */
  const write = async (to) => {
    const content = await make();
    try {
      await writeHandle(to, content);
      return true;
    } catch (e) {
      console.warn(e);
      return false;
    }
  };
  if (handle) {
    if ((await canWrite(handle)) && (await write(handle))) return { handle, name: handle.name };
    onLost?.();
  }
  if (canPick()) {
    let picked = null;
    try {
      const ext = name.slice(name.lastIndexOf('.'));
      picked = await window.showSaveFilePicker({ suggestedName: name, types: [{ description, accept: { 'application/octet-stream': [ext] } }] });
    } catch (e) {
      if (cancelled(e)) return null;
      console.warn(e);
    }
    if (picked && (await write(picked))) return { handle: picked, name: picked.name };
    // 저장 대화상자를 쓸 수 없거나 고른 곳에 쓰지 못하면 내려받기로 넘어간다.
  }
  await make();
  if (window.claude?.use) return saveInFrame(name, data);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return { handle: null, name };
}
