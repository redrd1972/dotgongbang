// 자동 저장과 복구. 저장하지 않은 그림을 브라우저 저장소(IndexedDB)에 따로 남겨 둔다.

import { saveProject } from './project.js';

const DB = 'dotgongbang';
const STORE = 'autosave';
const EVERY = 5000;

function request(req) {
  return new Promise((ok, fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}

async function store(mode, fn) {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
  const db = await request(open);
  try {
    return await request(fn(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
}

const lockName = (session) => `dotgongbang-${session}`;

/**
 * 그 창이 끝났는지. patience(ms)를 주면 끝나기를 그만큼 기다려 본다.
 * 여러 창이 함께 확인해도 서로 막지 않도록 공유 잠금으로 물어본다.
 */
async function hasEnded(session, patience = 0) {
  if (!navigator.locks) return true;
  const how = patience ? { signal: AbortSignal.timeout(patience) } : { ifAvailable: true };
  return navigator.locks.request(lockName(session), { mode: 'shared', ...how }, (lock) => Boolean(lock)).catch(() => false);
}

export class Autosave {
  constructor(app) {
    this.app = app;
    this.session = `s${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    this.kept = new Map();
    this.timer = 0;
    this.saving = null;
    this.hold();
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) this.hold();
    });
    app.on('state', () => this.later());
    app.on('docs', () => this.later());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.now();
    });
  }

  /**
   * 이 창이 살아 있는 동안 잠금을 쥐고 있어, 다른 창이 남의 그림을 복구하려 들지 않게 한다.
   * 창이 닫힐 때 스스로 놓는다. 브라우저에 맡기면 컴퓨터가 바쁠 때 수십 초씩 늦게 풀린다.
   */
  hold() {
    const closing = () => new Promise((release) => window.addEventListener('pagehide', release, { once: true }));
    navigator.locks?.request(lockName(this.session), closing).catch(() => {});
  }

  /** 바뀐 뒤 5초 안에 한 번 저장한다. 쉬지 않고 그려도 뒤로 밀리지 않는다. */
  later() {
    this.timer ||= setTimeout(() => this.now(), EVERY);
  }

  /** 기다리던 자동 저장을 바로 한다. 앞의 저장이 아직 끝나지 않았으면 그 뒤에 이어서 한다. */
  now() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = 0;
    this.saving = Promise.resolve(this.saving).then(() => this.save()).catch((e) => this.warn(e));
  }

  /** 자동 저장이 안 되는 곳이면 한 번만 알린다. */
  warn(e) {
    if (this.warned) return;
    this.warned = true;
    console.warn(e);
    this.app.toast('자동 저장을 할 수 없습니다. 그림을 직접 저장해 주세요.', 'error');
  }

  async save() {
    const open = new Set(this.app.docs);
    for (const doc of this.app.docs) {
      if (!doc.modified) {
        await this.drop(doc);
        continue;
      }
      if (this.kept.get(doc) === doc.state) continue;
      const { state } = doc;
      const data = await saveProject(doc, null, { preview: false });
      await store('readwrite', (s) => s.put({ id: `${this.session}-${doc.id}`, session: this.session, name: doc.name, time: Date.now(), w: state.w, h: state.h, frames: state.frames.length, data }));
      this.kept.set(doc, state);
    }
    for (const doc of [...this.kept.keys()]) if (!open.has(doc)) await this.drop(doc);
  }

  /** 저장했거나 닫은 그림의 자동 저장본을 지운다. */
  async drop(doc) {
    if (!this.kept.has(doc)) return;
    this.kept.delete(doc);
    await store('readwrite', (s) => s.delete(`${this.session}-${doc.id}`));
  }

  /**
   * 지난번에 저장하지 못하고 끝난 그림들.
   * 방금 닫은 창은 아직 끝나는 중일 수 있으므로, patience(ms)를 주면 하나도 없을 때 그만큼 기다려 본다.
   */
  async leftovers(patience = 0) {
    const look = async () => {
      const others = (await store('readonly', (s) => s.getAll())).filter((e) => e.session !== this.session);
      const sessions = [...new Set(others.map((e) => e.session))];
      const ended = await Promise.all(sessions.map((s) => hasEnded(s)));
      return { sessions, list: others.filter((e) => ended[sessions.indexOf(e.session)]) };
    };
    try {
      let { sessions, list } = await look();
      if (!list.length && patience) {
        await Promise.any(sessions.map(async (s) => (await hasEnded(s, patience)) || Promise.reject(new Error(s))));
        ({ list } = await look());
      }
      return list.sort((a, b) => b.time - a.time);
    } catch {
      return [];
    }
  }

  async remove(id) {
    await store('readwrite', (s) => s.delete(id)).catch(() => {});
  }
}
