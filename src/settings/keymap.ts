// 키 재지정: 동작 → 키 두 칸(기본·보조). 키는 KeyboardEvent.code(자판 배열·한글 입력과 무관한 물리 키).
// 순수 TS(DOM·Phaser 없음). 게임은 src/game/input/keys.ts가 이 표로 입력을 읽는다.

export type ActionId =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'run'
  | 'interact'
  | 'talk'
  | 'bag'
  | 'menu'
  | 'pause'
  | 'stance'
  | 'attack'
  | 'roll'
  | 'dash'
  | 'counter'
  | 'eat';

export type KeyGroup = 'move' | 'world' | 'combat';

export interface ActionDef {
  id: ActionId;
  label: string;
  group: KeyGroup;
}

/** 설정 화면 표시 순서이기도 하다 */
export const ACTIONS: readonly ActionDef[] = [
  { id: 'up', label: '위로 이동', group: 'move' },
  { id: 'down', label: '아래로 이동', group: 'move' },
  { id: 'left', label: '왼쪽으로 이동', group: 'move' },
  { id: 'right', label: '오른쪽으로 이동', group: 'move' },
  { id: 'run', label: '달리기(누르는 동안)', group: 'move' },
  { id: 'interact', label: '말 걸기·조사', group: 'world' },
  { id: 'talk', label: '자유 대화(대화 중)', group: 'world' },
  { id: 'bag', label: '가방', group: 'world' },
  { id: 'menu', label: '메뉴(저장)', group: 'world' },
  { id: 'pause', label: '정지', group: 'world' },
  { id: 'stance', label: '전투하기(켜기·끄기. 몬스터 가까이 다가서면 저절로 켜짐)', group: 'combat' },
  { id: 'attack', label: '공격', group: 'combat' },
  { id: 'roll', label: '구르기', group: 'combat' },
  { id: 'dash', label: '돌진 베기', group: 'combat' },
  { id: 'counter', label: '반격', group: 'combat' },
  { id: 'eat', label: '먹기(빠른 음식)', group: 'combat' },
];

export const GROUP_LABEL: Record<KeyGroup, string> = { move: '이동', world: '생활', combat: '전투' };

export type KeySlots = readonly [string | null, string | null];
export type KeyMap = Readonly<Record<ActionId, KeySlots>>;

export const DEFAULT_KEYS: KeyMap = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  interact: ['KeyE', null],
  talk: ['KeyT', null],
  bag: ['KeyB', 'Tab'],
  menu: ['KeyM', null],
  pause: ['KeyP', null],
  // 전투(docs/COMBAT.md 조작): 키보드만이면 오른손 한 줄 J·K·L·; + H.
  // 마우스를 쓰면 좌클릭 공격·우클릭 돌진 베기·Space 구르기(고정, MOUSE_COMBAT)에 반격은 왼손 F(보조 칸)
  stance: ['KeyI', null],
  attack: ['KeyJ', null],
  roll: ['KeyK', null],
  dash: ['KeyL', null],
  counter: ['Semicolon', 'KeyF'],
  eat: ['KeyH', null],
};

/**
 * 바꿀 수 없는 전투 입력(설정 화면에 안내만): 마우스 버튼과 Space.
 * Space는 대화·컷신 중엔 넘기기, 그 밖(이동·전투)엔 구르기. 마우스 조준은 커서 방향
 */
export const MOUSE_COMBAT: readonly { input: string; action: ActionId }[] = [
  { input: '마우스 왼쪽', action: 'attack' },
  { input: '마우스 오른쪽', action: 'dash' },
  { input: 'Space', action: 'roll' },
];

/**
 * 설정 v1의 기본 키(조작 재배치 전). 저장된 키가 이 값 그대로면 새 기본값으로 옮긴다(settings.ts).
 * 사용자가 바꾼 키는 그대로 두고, 그래서 겹치면 설정 화면의 겹침 경고가 알려 준다
 */
export const V1_DEFAULTS: Readonly<Partial<Record<ActionId, KeySlots>>> = {
  dash: ['KeyU', null],
  counter: ['KeyI', null],
};

/**
 * 바꿀 수 없는 키: 창 닫기(Esc)·확인(Enter/Space)·대화 선택지(1~4)·가방 탭(1~6)·창 이동(방향키 대신 쓰는 Home/End 등은 허용).
 * 메뉴·대화창 안의 조작은 이 키들로 고정이라 게임 동작에 쓰면 겹친다.
 */
const RESERVED = new Set(['Escape', 'Enter', 'NumpadEnter', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6', 'MetaLeft', 'MetaRight', 'ContextMenu']);

export function isReserved(code: string): boolean {
  return RESERVED.has(code) || /^F\d+$/.test(code);
}

/**
 * 키 이벤트의 물리 키. 일부 키보드는 오른쪽 Shift를 code 없이(빈 값) 보내서 그대로 쓰면 무시된다.
 * 왼쪽 Shift는 code가 정상으로 오므로 code 없는 Shift(keyCode 16)는 오른쪽으로 본다.
 */
export function physicalCode(e: { code: string; key: string; keyCode?: number }): string {
  if (e.code) return e.code;
  return e.key === 'Shift' || e.keyCode === 16 ? 'ShiftRight' : '';
}

/** KeyboardEvent.code 모양인지(글자·숫자만) */
export function isKeyCode(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z][A-Za-z0-9]{1,24}$/.test(v);
}

/** 그 키를 쓰는 동작들(표 순서) */
export function actionsFor(keys: KeyMap, code: string): ActionId[] {
  return ACTIONS.filter((a) => keys[a.id].includes(code)).map((a) => a.id);
}

/** 두 동작 이상에 걸린 키 */
export function findConflicts(keys: KeyMap): { code: string; actions: ActionId[] }[] {
  const codes = [...new Set(ACTIONS.flatMap((a) => keys[a.id]).filter((c): c is string => c !== null))];
  return codes.map((code) => ({ code, actions: actionsFor(keys, code) })).filter((c) => c.actions.length > 1);
}

export type RebindResult = { ok: true; keys: KeyMap; conflicts: ActionId[] } | { ok: false; reason: 'reserved' };

/**
 * 동작의 칸(0 기본, 1 보조)에 키를 넣는다(null = 비우기). 다른 동작과 겹쳐도 넣고 conflicts로 알린다
 * (경고를 보고 사용자가 고친다). 같은 동작의 다른 칸에 있던 키면 그 칸을 비운다.
 */
export function rebind(keys: KeyMap, action: ActionId, slot: 0 | 1, code: string | null): RebindResult {
  if (code !== null && isReserved(code)) return { ok: false, reason: 'reserved' };
  const cur = [...keys[action]] as [string | null, string | null];
  if (code !== null && cur[1 - slot] === code) cur[1 - slot] = null;
  cur[slot] = code;
  const next = { ...keys, [action]: cur as KeySlots } as KeyMap;
  const conflicts = code === null ? [] : actionsFor(next, code).filter((a) => a !== action);
  return { ok: true, keys: next, conflicts };
}

const NAMED: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ShiftLeft: '왼쪽 Shift',
  ShiftRight: '오른쪽 Shift',
  ControlLeft: '왼쪽 Ctrl',
  ControlRight: '오른쪽 Ctrl',
  AltLeft: '왼쪽 Alt',
  AltRight: '오른쪽 Alt',
  CapsLock: 'Caps Lock',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  Insert: 'Insert',
  Lang1: '한/영',
  Lang2: '한자',
};

/** 화면에 보일 키 이름 */
export function keyLabel(code: string | null | undefined): string {
  if (!code) return '—';
  if (NAMED[code]) return NAMED[code];
  const m = /^(?:Key|Digit)(.)$/.exec(code);
  if (m) return m[1]!;
  const n = /^Numpad(.+)$/.exec(code);
  if (n) return `숫자패드 ${n[1]}`;
  return code;
}

/** 동작의 대표 키 이름(안내 문구용). 기본 칸이 비었으면 보조 칸 */
export function actionKeyLabel(keys: KeyMap, action: ActionId): string {
  const [a, b] = keys[action];
  return keyLabel(a ?? b);
}
