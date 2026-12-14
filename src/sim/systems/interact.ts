/**
 * 사물 상호작용 규칙(순수 함수). 맵의 'interactables' 사물(MapObject)과 플레이어 행동을 보고 상태를 바꾼다.
 *   seat   E로 앉기/일어나기. 앉아 있으면 움직임 입력으로도 일어난다
 *   look   E로 살펴보기(props.text = InteractTexts.look의 키, props.fx 렌더 효과)
 *   hot    가까이 가면 "앗 뜨거워!" + 살짝 밀려남(피해 없음)
 * 말풍선 문구는 콘텐츠(InteractTexts)에서 결정적 RNG로 고른다.
 */
import type { GameContent, InteractTexts, MapObject } from '../content/types';
import type { Bubble, Command, InteractState, Player, WorldState } from '../core/types';
import { nextRandom } from '../core/rng';
import { bodyBox, distanceToRect, overlaps } from './collision';
import { TICKS_PER_SECOND } from './time';

/** 발에서 사물 영역까지 이 거리 안이면 E로 쓸 수 있다 */
export const USE_RANGE = 0.75;
/** E로 쓰는 사물 종류 */
export const USABLE_KINDS: readonly string[] = ['seat', 'look'];
const PUSH_TICKS = 4;
const HOT_BUBBLE_COOLDOWN = 30;

const DEFAULT_TEXTS: InteractTexts = { hot: ['앗 뜨거워!'], look: {} };

export function emptyInteract(): InteractState {
  return { seated: {}, bubbles: {}, pushes: {}, cooldowns: {} };
}

const texts = (content: GameContent): InteractTexts => content.interactions ?? DEFAULT_TEXTS;
const objectsOn = (content: GameContent, map: string): MapObject[] => content.maps[map]?.objects ?? [];
const center = (o: MapObject) => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });

/** 말풍선 표시 시간: 글자 수에 비례(2~7초). 18자면 약 3.3초 */
export function bubbleTicks(text: string): number {
  return Math.round(Math.min(7, Math.max(2, 1.5 + text.length * 0.1)) * TICKS_PER_SECOND);
}

function pick(state: WorldState, lines: readonly string[]): { text: string; state: WorldState } {
  if (lines.length <= 1) return { text: lines[0] ?? '…', state };
  const r = nextRandom(state.rngState);
  return { text: lines[Math.floor(r.value * lines.length)]!, state: { ...state, rngState: r.state } };
}

function withInteract(state: WorldState, patch: Partial<InteractState>): WorldState {
  return { ...state, interact: { ...state.interact, ...patch } };
}

/** 머리 위 말풍선 하나(다른 시스템도 쓴다: 동료 전투 한마디 등) */
export function say(state: WorldState, who: string, text: string, fx?: string): WorldState {
  const bubble: Bubble = { text, until: state.tick + bubbleTicks(text), ...(fx ? { fx } : {}) };
  return withInteract(state, { bubbles: { ...state.interact.bubbles, [who]: bubble } });
}

function sayOne(state: WorldState, who: string, lines: readonly string[], fx?: string): WorldState {
  const p = pick(state, lines);
  return say(p.state, who, p.text, fx);
}

const cooling = (state: WorldState, key: string) => (state.interact.cooldowns[key] ?? -1) > state.tick;
const cool = (state: WorldState, key: string, ticks: number) =>
  withInteract(state, { cooldowns: { ...state.interact.cooldowns, [key]: state.tick + ticks } });

function setPlayer(state: WorldState, p: Player): WorldState {
  return { ...state, players: { ...state.players, [p.id]: p } };
}
function without<T>(rec: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _gone, ...rest } = rec;
  return rest;
}

/** E 범위 안에서 가장 가까운 쓸 수 있는 사물. 앉아 있으면 그 의자 */
export function nearestUsable(state: WorldState, content: GameContent, playerId: string): MapObject | null {
  const p = state.players[playerId];
  if (!p) return null;
  const seat = state.interact.seated[playerId];
  if (seat) return objectsOn(content, p.map).find((o) => o.id === seat.object) ?? null;
  let best: MapObject | null = null;
  let bestDist = USE_RANGE;
  for (const o of objectsOn(content, p.map)) {
    if (!USABLE_KINDS.includes(o.kind)) continue;
    const d = distanceToRect(p.x, p.y, o);
    if (d <= bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/** 앉아 있으면 일어선다(앉은 자리 옆 원래 칸으로). 앉아 있지 않으면 그대로 */
export function standUp(state: WorldState, playerId: string): WorldState {
  const seat = state.interact.seated[playerId];
  const p = state.players[playerId];
  if (!seat || !p) return state;
  const stood = setPlayer(state, { ...p, x: seat.fromX, y: seat.fromY, moving: false });
  return withInteract(stood, { seated: without(state.interact.seated, playerId) });
}

function sitDown(state: WorldState, p: Player, o: MapObject): WorldState {
  const taken = Object.values(state.interact.seated).some((s) => s.object === o.id);
  if (taken) return state;
  const sx = typeof o.props.sx === 'number' ? o.props.sx : o.x + o.w / 2;
  const sy = typeof o.props.sy === 'number' ? o.props.sy : o.y + o.h / 2;
  const dir = o.props.dir === 'left' || o.props.dir === 'right' || o.props.dir === 'up' ? o.props.dir : 'down';
  const sat = setPlayer(state, { ...p, x: sx, y: sy, dir, moving: false });
  return withInteract(sat, { seated: { ...state.interact.seated, [p.id]: { object: o.id, fromX: p.x, fromY: p.y } } });
}

function use(state: WorldState, content: GameContent, playerId: string, objectId: string): WorldState {
  const p = state.players[playerId];
  if (!p || state.dialogues[playerId]) return state;
  if (state.interact.seated[playerId]) return standUp(state, playerId);
  const o = objectsOn(content, p.map).find((v) => v.id === objectId);
  if (!o || !USABLE_KINDS.includes(o.kind) || distanceToRect(p.x, p.y, o) > USE_RANGE) return state;
  if (o.kind === 'seat') return sitDown(state, p, o);
  const key = typeof o.props.text === 'string' ? o.props.text : '';
  const fx = typeof o.props.fx === 'string' ? o.props.fx : undefined;
  return sayOne(state, playerId, texts(content).look[key] ?? ['…'], fx);
}

export function applyInteractCommand(state: WorldState, command: Command, content: GameContent): WorldState {
  return command.type === 'use' ? use(state, content, command.playerId, command.objectId) : state;
}

/**
 * 앉아 있을 때 전투 키(공격·구르기·돌진·반격)는 일어나기만 하고 그 입력은 버린다. 먹기(H)는 앉은 채 그대로 둔다.
 * 돌려준 명령 목록으로 전투를 처리한다.
 */
export function standForCombat(state: WorldState, commands: readonly Command[]): { state: WorldState; commands: Command[] } {
  let s = state;
  const kept: Command[] = [];
  for (const c of commands) {
    if (c.type === 'combat' && c.action !== 'eat' && s.interact.seated[c.playerId]) {
      s = standUp(s, c.playerId);
      continue;
    }
    kept.push(c);
  }
  return { state: s, commands: kept };
}

/**
 * 이동 전에 입력을 고친다: 앉아 있으면 움직이지 않고(이동 입력이 있으면 일어남),
 * 밀려나는 중이면 입력 대신 미는 방향으로 걷는다.
 */
export function controlPlayers(
  state: WorldState,
  inputs: ReadonlyMap<string, { dx: number; dy: number }>,
): { state: WorldState; inputs: Map<string, { dx: number; dy: number }> } {
  let s = state;
  const out = new Map<string, { dx: number; dy: number }>();
  for (const id of Object.keys(state.players)) {
    const i = inputs.get(id) ?? { dx: 0, dy: 0 };
    if (s.interact.seated[id]) {
      if (i.dx !== 0 || i.dy !== 0) s = standUp(s, id);
      out.set(id, { dx: 0, dy: 0 });
      continue;
    }
    const push = s.interact.pushes[id];
    if (push) {
      out.set(id, { dx: push.dx, dy: push.dy });
      const pushes = push.ticks > 1 ? { ...s.interact.pushes, [id]: { ...push, ticks: push.ticks - 1 } } : without(s.interact.pushes, id);
      s = withInteract(s, { pushes });
      continue;
    }
    out.set(id, i);
  }
  return { state: s, inputs: out };
}

function touchHot(state: WorldState, content: GameContent, p: Player): WorldState {
  if (state.interact.seated[p.id] || state.interact.pushes[p.id]) return state;
  const box = bodyBox(p.x, p.y);
  const hot = objectsOn(content, p.map).find((o) => o.kind === 'hot' && overlaps(box, o));
  if (!hot) return state;
  const c = center(hot);
  let dx = p.x - c.x;
  let dy = p.y - c.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) [dx, dy] = [0, 1];
  else [dx, dy] = [dx / len, dy / len];
  let s = withInteract(state, { pushes: { ...state.interact.pushes, [p.id]: { dx, dy, ticks: PUSH_TICKS } } });
  const key = `hot:${p.id}`;
  if (!cooling(s, key)) s = cool(sayOne(s, p.id, texts(content).hot), key, HOT_BUBBLE_COOLDOWN);
  return s;
}

/** 이동이 끝난 뒤의 반응: 지난 말풍선·쿨다운 정리, 밀려난 동안 방향 유지, 뜨거운 곳 닿기 */
export function reactInteractions(prev: WorldState, next: WorldState, content: GameContent): WorldState {
  const live = <T>(rec: Record<string, T>, alive: (v: T) => boolean) =>
    Object.fromEntries(Object.entries(rec).filter(([, v]) => alive(v)));
  let s = withInteract(next, {
    bubbles: live(next.interact.bubbles, (b) => b.until > next.tick),
    cooldowns: live(next.interact.cooldowns, (c) => c > next.tick),
  });
  for (const id of Object.keys(s.players)) {
    const before = prev.players[id];
    let p = s.players[id]!;
    if (before && prev.interact.pushes[id]) {
      p = { ...p, dir: before.dir };
      s = setPlayer(s, p);
    }
    s = touchHot(s, content, p);
  }
  return s;
}

/** 불러온 저장을 지금 콘텐츠와 맞춘다: 없어진 의자에 앉아 있으면 일으키고, 진행 중이던 밀려남은 버린다 */
export function reconcileInteract(state: WorldState, content: GameContent): { state: WorldState; notes: string[] } {
  const notes: string[] = [];
  let s = withInteract(state, { pushes: {} });
  for (const [pid, seat] of Object.entries(state.interact.seated)) {
    const p = state.players[pid];
    const ok = p && objectsOn(content, p.map).some((o) => o.id === seat.object && o.kind === 'seat');
    if (ok) continue;
    s = p ? standUp(s, pid) : withInteract(s, { seated: without(s.interact.seated, pid) });
    notes.push(`${pid}: 없어진 의자에서 일어남`);
  }
  return { state: s, notes };
}
