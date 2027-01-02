// 사용자가 넣은 글꼴 파일. 브라우저 저장소(IndexedDB)에 두었다가 다음에 열 때 다시 쓴다.

export const FONT_FILES = ['.ttf', '.otf', '.woff', '.woff2'];

const DB = 'dotgongbang-fonts';
const STORE = 'fonts';
const PREFIX = 'file-';

/** 설정에 적힌 글꼴이 컴퓨터의 글꼴이 아니라 넣은 파일인지 */
export const isFontFile = (font) => font.startsWith(PREFIX);

function done(req) {
  return new Promise((ok, fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}

async function store(mode, fn) {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
  const db = await done(open);
  try {
    const tx = db.transaction(STORE, mode);
    // 용량이 모자라면 요청이 아니라 끝맺을 때 실패하기도 한다.
    const end = new Promise((ok, fail) => {
      tx.oncomplete = ok;
      tx.onabort = () => fail(tx.error);
    });
    const [out] = await Promise.all([done(fn(tx.objectStore(STORE))), end]);
    return out;
  } finally {
    db.close();
  }
}

async function makeFace(id, data) {
  try {
    return await new FontFace(id, data).load();
  } catch {
    throw new Error('읽을 수 없는 글꼴 파일입니다.');
  }
}

export class Fonts {
  constructor(app) {
    this.app = app;
    /** [{ id, name, face }] — id는 설정에 적는 이름이자 글꼴 이름(font-family) */
    this.list = [];
    this.loading = true;
    this.ready = this.restore();
  }

  has(id) {
    return this.list.some((f) => f.id === id);
  }

  async restore() {
    const kept = await store('readonly', (s) => s.getAll()).catch(() => []);
    await Promise.all(
      kept.map(async ({ id, name, data }) => {
        const face = await makeFace(id, data).catch(() => null);
        if (face && !this.has(id)) this.put({ id, name, face });
      }),
    );
    this.loading = false;
    this.app.emit('fonts');
  }

  put(font) {
    const old = this.list.find((f) => f.id === font.id);
    if (old) document.fonts.delete(old.face);
    document.fonts.add(font.face);
    this.list = [...this.list.filter((f) => f !== old), font].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }

  /** 이름이 같은 글꼴이 있으면 새 파일로 바꾼다. kept: 다음에 열 때도 남아 있는지 */
  async add(name, data) {
    await this.ready;
    const id = this.list.find((f) => f.name === name)?.id ?? `${PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    this.put({ id, name, face: await makeFace(id, data) });
    const kept = await store('readwrite', (s) => s.put({ id, name, data })).then(() => true, () => false);
    this.app.emit('fonts');
    return { id, kept };
  }

  async remove(id) {
    const font = this.list.find((f) => f.id === id);
    if (!font) return;
    document.fonts.delete(font.face);
    this.list = this.list.filter((f) => f !== font);
    this.app.emit('fonts');
    await store('readwrite', (s) => s.delete(id)).catch(() => {});
  }
}
