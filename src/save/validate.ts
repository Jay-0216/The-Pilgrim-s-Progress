import { SCHEMA_VERSION, type WorldState } from '../sim/core/types';
import { BAG_CAPACITY, MAX_STACK } from '../sim/systems/inventory';
import { BODY_POSES } from '../sim/story/types';

/**
 * 현재 버전 WorldState 모양 검증. 오류 목록(경로: 이유)을 반환, 빈 배열이면 통과.
 * 최상위 필드는 엄격하게 본다: 슬라이스 레지스트리(SLICES)에 없는 키는 "모르는 필드"로 거부한다.
 * WorldState에 키를 추가하면 SLICES의 `satisfies Record<…>`가 컴파일 오류로 알려 준다(키 누락 불가능).
 */
const DIRS = ['down', 'left', 'right', 'up'];

type Check = (value: unknown, path: string, errors: string[]) => void;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const num =
  (opts: { int?: boolean; min?: number; max?: number } = {}): Check =>
  (v, path, errors) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return void errors.push(`${path}: 숫자가 아님`);
    if (opts.int && !Number.isInteger(v)) errors.push(`${path}: 정수가 아님`);
    if (opts.min !== undefined && v < opts.min) errors.push(`${path}: ${opts.min}보다 작음`);
    if (opts.max !== undefined && v > opts.max) errors.push(`${path}: ${opts.max}보다 큼`);
  };
const str: Check = (v, path, errors) => {
  if (typeof v !== 'string') errors.push(`${path}: 문자열이 아님`);
};
const bool: Check = (v, path, errors) => {
  if (typeof v !== 'boolean') errors.push(`${path}: true/false가 아님`);
};
const oneOf =
  (values: readonly string[]): Check =>
  (v, path, errors) => {
    if (typeof v !== 'string' || !values.includes(v)) errors.push(`${path}: 허용되지 않은 값`);
  };
const nullable =
  (check: Check): Check =>
  (v, path, errors) => {
    if (v !== null) check(v, path, errors);
  };
const shape =
  (fields: Record<string, Check>): Check =>
  (v, path, errors) => {
    if (!isObj(v)) return void errors.push(`${path}: 객체가 아님`);
    for (const [key, check] of Object.entries(fields)) check(v[key], `${path}.${key}`, errors);
  };
const list =
  (item: Check): Check =>
  (v, path, errors) => {
    if (!Array.isArray(v)) return void errors.push(`${path}: 배열이 아님`);
    v.forEach((x, i) => item(x, `${path}[${i}]`, errors));
  };
/** id 필드가 있으면 키와 같아야 한다 */
const record =
  (item: Check, idMatchesKey = false): Check =>
  (v, path, errors) => {
    if (!isObj(v)) return void errors.push(`${path}: 객체가 아님`);
    for (const [key, x] of Object.entries(v)) {
      item(x, `${path}.${key}`, errors);
      if (idMatchesKey && isObj(x) && x.id !== key) errors.push(`${path}.${key}.id: 키와 다름`);
    }
  };

const coord = num();
const optional =
  (check: Check): Check =>
  (v, path, errors) => {
    if (v !== undefined) check(v, path, errors);
  };
const ACTIONS = ['idle', 'attack', 'roll', 'dash', 'counter', 'counter_strike', 'eat', 'hurt', 'down'];
const MODES = ['idle', 'chase', 'return', 'pattern', 'hurt', 'stagger', 'dead'];
const tickCount = num({ int: true, min: 0 });
const knock = shape({ vx: num(), vy: num(), ticks: tickCount });
const strList = list(str);
const playerCombat = shape({
  hp: num({ min: 0 }),
  maxHp: num({ min: 1 }),
  action: shape({ kind: oneOf(ACTIONS), t: tickCount, combo: num({ int: true, min: 0, max: 3 }), ax: num(), ay: num(), hits: strList, buffered: bool, flag: bool, bx: optional(num()), by: optional(num()) }),
  invuln: tickCount,
  cooldowns: shape({ roll: tickCount, dash: tickCount, counter: tickCount }),
  comboWindow: tickCount,
  nextCombo: num({ int: true, min: 1, max: 3 }),
  knock,
  unlocked: shape({ dash: bool, counter: bool }),
  // v7부터 음식은 가방에만 있다(옛 전투 음식 칸이 남아 있으면 변환이 빠진 것)
  food: (v, path, errors) => {
    if (v !== undefined) errors.push(`${path}: 음식은 가방(inventories)에 있어야 함`);
  },
  lastMap: str,
  // 전투하기(전투 모드). 옛 저장엔 없다(reconcileCombat이 채움)
  battle: optional(bool),
  pinned: optional(bool),
  calm: optional(tickCount),
  quiet: optional(tickCount),
  quietFoes: optional(strList),
});
const monster = shape({
  id: str, kind: str, map: str, x: num(), y: num(), spawnX: num(), spawnY: num(), hp: num({ min: 0 }),
  mode: oneOf(MODES), t: tickCount, phase: num({ int: true, min: 0 }),
  pattern: (v, path, errors) => {
    if (v !== null && v !== 'enter') num({ int: true, min: 0 })(v, path, errors);
  },
  stepIndex: num({ int: true, min: 0 }), ax: num(), ay: num(), hits: strList,
  cooldowns: (v, path, errors) => record(tickCount)(v, path, errors),
  knock, orbit: num(), orbitDir: num(), target: nullable(str),
  hidden: optional(bool), diedDay: optional(num({ int: true, min: -1 })), decoys: optional(list(shape({ x: num(), y: num() }))),
  lure: optional(shape({ x: num(), y: num(), ticks: tickCount })),
});
/** 전투를 돕는 동료(src/sim/systems/companionAssist.ts) */
const assist = shape({
  active: bool, map: str, x: num(), y: num(), linger: num({ int: true }),
  cd: shape({ taunt: tickCount, poke: tickCount, food: tickCount }),
  flee: tickCount, fleeCd: tickCount, fleeFrom: optional(shape({ x: num(), y: num() })),
  toss: nullable(shape({ ticks: num({ int: true }), heal: num({ min: 0 }) })),
  lure: nullable(str),
});

const pathStep = shape({ x: coord, y: coord, map: optional(str) });

const character = { id: str, map: str, x: coord, y: coord, dir: oneOf(DIRS), moving: bool };

/** 가방 칸: 종류당 한 칸, 칸 수 제한 */
const bagItems: Check = (v, path, errors) => {
  list(shape({ id: str, count: num({ int: true, min: 1, max: MAX_STACK }) }))(v, path, errors);
  if (!Array.isArray(v)) return;
  if (v.length > BAG_CAPACITY) errors.push(`${path}: ${BAG_CAPACITY}칸 초과`);
  const ids = v.map((x) => (isObj(x) ? x.id : undefined));
  if (new Set(ids).size !== ids.length) errors.push(`${path}: 같은 아이템 칸 중복`);
};
const inventory = shape({ items: bagItems, quickFood: optional(str) });

/**
 * 슬라이스 레지스트리(10-D): 최상위 키(schemaVersion 제외) → 그 슬라이스의 검증기.
 * 새 시스템은 자기 항목 하나만 더하면 된다. create는 sim/core/step.ts createWorld, reconcile은 save/format.ts에 있다.
 */
const SLICES = {
  seed: num({ int: true }),
  rngState: num({ int: true, min: 0, max: 0xffffffff }),
  tick: num({ int: true, min: 0 }),
  paused: bool,
  players: record(shape(character), true),
  npcs: record(shape({ ...character, place: str, path: list(pathStep) }), true),
  dialogues: record(shape({ npcId: str, nodeId: str, lineIndex: num({ int: true, min: 0 }) })),
  story: shape({
    stage: str,
    flags: record(bool),
    done: list(str),
    heroName: nullable(str),
    holds: record(str),
    music: optional(str),
    cutscene: nullable(
      shape({
        eventId: str,
        index: num({ int: true, min: 0 }),
        timer: num({ int: true, min: -1 }),
        playerId: str,
        screen: oneOf(['clear', 'black']),
        poses: optional(record(oneOf(BODY_POSES))),
        focus: optional(str),
        // 대답 고르기 진행
        picked: optional(num({ int: true, min: 0 })),
        line: optional(num({ int: true, min: 0 })),
      }),
    ),
  }),
  // events는 렌더용 일회성이라 배열인지만 본다(읽을 때 비운다)
  combat: shape({ players: record(playerCombat), monsters: record(monster, true), events: list(() => {}), assist: optional(record(assist)) }),
  inventories: record(inventory),
  interact: shape({
    seated: record(shape({ object: str, fromX: coord, fromY: coord })),
    bubbles: record(shape({ text: str, until: num({ int: true }), fx: optional(str) })),
    pushes: record(shape({ dx: coord, dy: coord, ticks: num({ int: true, min: 0 }) })),
    cooldowns: record(num({ int: true })),
  }),
  party: optional(shape({ map: str, trail: list(shape({ x: coord, y: coord })) })),
  drowse: optional(record(num({ min: 0 }))),
} satisfies Record<Exclude<keyof WorldState, 'schemaVersion'>, Check>;

const TOP_KEYS: readonly string[] = ['schemaVersion', ...Object.keys(SLICES)];
const worldState = shape(SLICES);

export function validateWorldState(value: unknown): string[] {
  const errors: string[] = [];
  if (!isObj(value)) return ['state: 객체가 아님'];
  if (value.schemaVersion !== SCHEMA_VERSION) errors.push(`state.schemaVersion: ${SCHEMA_VERSION}이 아님`);
  for (const key of Object.keys(value)) if (!TOP_KEYS.includes(key)) errors.push(`state.${key}: 모르는 필드`);
  worldState(value, 'state', errors);
  return errors;
}
