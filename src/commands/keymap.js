// 단축키 표: 기본값 위에 사용자가 바꾼 것을 얹는다. 화면을 모르는 계산만 한다.
//
// 키는 'Ctrl+Shift+KeyN'처럼 자판의 자리 이름(code)으로 적는다. 한글 입력 상태에서도 동작한다.

const KEY_NAMES = {
  BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/', Minus: '-', Equal: '=', Quote: "'", Semicolon: ';',
  Backslash: '\\', Backquote: '`', Delete: 'Del', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
};
const MODIFIERS = ['Ctrl', 'Shift', 'Alt'];

export const keyLabel = (key) =>
  key.split('+').map((part) => KEY_NAMES[part] ?? part.replace(/^(Key|Digit)/, '').replace(/^Numpad(\d)$/, 'Num $1')).join('+');

function normalize(key) {
  const parts = key.split('+');
  const code = parts.pop();
  return [...MODIFIERS.filter((m) => parts.includes(m)), code].join('+');
}

/** 도구도 단축키 표에서는 명령처럼 다룬다. */
export const toolKeyId = (groupId) => `tool:${groupId}`;

const held = (e) => [(e.ctrlKey || e.metaKey) && 'Ctrl', e.shiftKey && 'Shift', e.altKey && 'Alt'].filter(Boolean);

export const eventKey = (e) => [...held(e), e.code].join('+');

/** 아직 보조 키만 누르고 있으면 'Ctrl+Shift+' 같은 이름, 아니면 null */
export const heldLabel = (e) => (/^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/.test(e.code) ? held(e).map((m) => `${m}+`).join('') : null);

/** 단축키로 쓸 수 있는 키인지. Esc와 Space는 취소와 화면 이동에 쓰고, 한/영 같은 키는 프로그램에 온전히 전달되지 않는다. */
export const canBind = (key) =>
  /^(?:(?:Ctrl|Shift|Alt)\+)*[A-Z][A-Za-z0-9]*$/.test(key) &&
  !/(^|\+)(Ctrl|Escape|Space|CapsLock|NumLock|ScrollLock|PrintScreen|ContextMenu|Unidentified|Convert|NonConvert|KanaMode|Lang\d|(?:Control|Shift|Alt|Meta|OS)(?:Left|Right)?)$/.test(key);

export class Keymap {
  /**
   * entries: [{ id, keys, shared }] — shared끼리(도구)는 한 키를 함께 쓸 수 있고, 누를 때마다 돌아가며 고른다.
   * saved: 지난번에 바꾼 것 { id: [키…] }
   */
  constructor(entries, saved = {}) {
    this.entries = new Map(entries.map((e) => [e.id, { ...e, keys: e.keys.map(normalize) }]));
    this.custom = {};
    for (const [id, keys] of Object.entries(saved ?? {})) {
      if (this.entries.has(id) && Array.isArray(keys)) this.custom[id] = keys.filter((k) => typeof k === 'string' && canBind(k)).map(normalize);
    }
    this.build();
  }

  /** 바꾼 것이 기본값보다 먼저다. 이미 임자가 있는 기본 키는 빠진다. */
  build() {
    this.owners = new Map();
    this.keys = new Map();
    const all = [...this.entries.values()];
    for (const e of [...all.filter((x) => this.custom[x.id]), ...all.filter((x) => !this.custom[x.id])]) {
      this.keys.set(e.id, (this.custom[e.id] ?? e.keys).filter((key) => this.claim(key, e)));
    }
  }

  claim(key, entry) {
    const list = this.owners.get(key);
    if (list && !(entry.shared && this.entries.get(list[0]).shared)) return false;
    if (list) list.push(entry.id);
    else this.owners.set(key, [entry.id]);
    return true;
  }

  keysOf(id) {
    return this.keys.get(id) ?? [];
  }

  ownersOf(key) {
    return this.owners.get(key) ?? [];
  }

  isCustom(id) {
    return id in this.custom;
  }

  /** 이 키를 가져오면 키를 잃는 것들 */
  conflicts(id, key) {
    const { shared } = this.entries.get(id);
    return this.ownersOf(key).filter((o) => o !== id && !(shared && this.entries.get(o).shared));
  }

  set(id, keys) {
    const next = [...new Set(keys)];
    for (const key of next) {
      // 처음 단축키를 잃는 쪽은 build가 알아서 뺀다. 여기서는 사용자가 정해 둔 것만 고친다.
      for (const o of this.conflicts(id, key)) if (this.custom[o]) this.put(o, this.custom[o].filter((k) => k !== key));
    }
    this.put(id, next);
    this.build();
  }

  put(id, keys) {
    if (keys.join() === this.entries.get(id).keys.join()) delete this.custom[id];
    else this.custom[id] = keys;
  }

  reset(id) {
    delete this.custom[id];
    this.build();
  }

  resetAll() {
    this.custom = {};
    this.build();
  }
}
