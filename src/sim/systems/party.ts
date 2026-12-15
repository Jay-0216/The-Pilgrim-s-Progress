// 동료 따라오기. 합류한 동료는 주인공이 지나간 발자취를 따라 줄지어 온다.
// 발자취(party.trail)를 그대로 밟으므로 평소엔 길 찾기가 없다(틱당 비용 = 인원 × 몇 번의 충돌 검사).
// 평소 자리·붙잡기(holds)보다 우선한다. 컷신·대화·정지 틱에는 step()이 부르지 않아 컷신이 정한 자리를 지킨다.
// 동료가 싸움을 돕는 중이면 그 동료는 companionAssist에 맡긴다. 순수 TS, 난수 없음.
import type { GameContent } from '../content/types';
import type { Direction, Npc, WorldState } from '../core/types';
import type { PartyState } from '../core/sliceTypes';
import { bodyBox, boxBlocked } from './collision';
import { joined } from './companions';
import type { TileMap } from './movement';
import { findRoute } from './path';
import { moveNpc } from './schedule';
import { TICKS_PER_SECOND } from './time';

/** 🔶 줄 수치(거리 = 타일) */
export const PARTY = {
  /** 주인공 ↔ 첫 동료, 동료 사이 */
  firstGap: 1.6,
  gap: 1.2,
  /** 멈춰 섰을 때 서로(주인공 포함) 이보다 가까우면 빈 칸으로 비켜 선다 */
  sep: 1.0,
  /** 발자취를 남기는 간격·최대 개수(0.25 × 64 = 16칸) */
  trailStep: 0.25,
  trailMax: 64,
  /** 한 틱에 주인공이 이보다 멀리 움직였으면 순간이동(워프·컷신 배치)으로 본다 */
  jump: 2,
  /** 순간이동 뒤 이보다 멀리 남은 동료는 같이 옮긴다 */
  keepRange: 6,
  /** 이동 속도(타일/초). 뒤처지면 catchUp */
  speed: 7,
  catchUp: 9,
  /** 곧장 걸어갈 수 있는지 보는 최대 거리 */
  sight: 6,
  /** 화면 밖 판정(주인공 기준). 화면은 약 30×17칸 */
  offX: 16,
  offY: 10,
  /** 화면 밖에서 이보다 멀면 발자취 끝(주인공 가까운 화면 밖 근처)으로 옮긴다 */
  lost: 24,
  /** 막혔을 때 길을 다시 찾는 주기(틱, 동료마다 다른 틱) */
  repath: 10,
} as const;

/** 따라오는 동료의 Npc.place 값. 따라오기가 끝나면 평소 자리와 달라 다시 잡힌다 */
export const FOLLOW_PLACE = '@follow';

type Point = { x: number; y: number };

/** 지금 따라오는 동료(합류 순서) */
export function following(state: WorldState, content: GameContent): string[] {
  if (!content.companions) return [];
  return content.companions.order.filter((id) => joined(state, id) && state.npcs[id] !== undefined);
}

const hero = (state: WorldState) => state.players[Object.keys(state.players).sort()[0] ?? ''];

const BACK: Record<Direction, readonly [number, number]> = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] };

/** 새 발자취: 바라보는 반대쪽으로 막히기 전까지(워프 직후에도 동료가 뒤에 설 자리) */
function seedTrail(tiles: TileMap, p: { x: number; y: number; dir: Direction }): Point[] {
  const [vx, vy] = BACK[p.dir];
  const out: Point[] = [];
  for (let i = 1; i < PARTY.trailMax; i++) {
    const x = p.x + vx * PARTY.trailStep * i;
    const y = p.y + vy * PARTY.trailStep * i;
    if (boxBlocked(tiles, bodyBox(x, y))) break;
    out.push({ x, y });
  }
  return out;
}

/** 주인공에게서 발자취를 따라 d만큼 뒤의 자리. 발자취가 그만큼 안 되면 null */
function alongTrail(p: Point, trail: readonly Point[], d: number): { at: Point; index: number } | null {
  let prev: Point = p;
  let left = d;
  for (let i = 0; i < trail.length; i++) {
    const q = trail[i]!;
    const len = Math.hypot(q.x - prev.x, q.y - prev.y);
    if (len >= left && len > 0) return { at: { x: prev.x + ((q.x - prev.x) * left) / len, y: prev.y + ((q.y - prev.y) * left) / len }, index: i };
    left -= len;
    prev = q;
  }
  return null;
}

/** 줄의 n번째 자리(0부터 동료, 그 뒤 부하). 발자취가 짧으면: 이미 가까우면 null(그대로 선다), 멀면 끝 자리 */
function spotFor(p: Point, trail: readonly Point[], d: number, from: Point): { at: Point; index: number } | null {
  const hit = alongTrail(p, trail, d);
  if (hit) return hit;
  if (Math.hypot(from.x - p.x, from.y - p.y) <= d) return null;
  return trail.length > 0 ? { at: trail[trail.length - 1]!, index: trail.length - 1 } : { at: p, index: 0 };
}

/**
 * 줄 자리를 서로 겹치지 않게 비킨다. 발자취가 접혀(되돌아 걷기) 자리가 주인공·앞사람에게 붙으면(sep 안),
 * 그 둘레의 빈 칸(막힌 칸 아님)으로 옮긴다. 후보는 앞사람 반대쪽부터 45° 간격·반지름 순으로 고르는 결정적 순서라
 * 주인공이 서 있는 동안엔 자리가 바뀌지 않는다(떨림 없음). 곧게 걸을 땐 간격이 gap ≥ sep라 그대로다
 */
export function spreadSpot(tiles: TileMap, base: Point, taken: readonly Point[]): Point {
  let near: Point | null = null;
  let nd = Infinity;
  for (const t of taken) {
    const d = Math.hypot(base.x - t.x, base.y - t.y);
    if (d < nd) {
      nd = d;
      near = t;
    }
  }
  if (!near || nd >= PARTY.sep - 1e-6) return base;
  const away = nd < 1e-6 ? 0 : Math.atan2(base.y - near.y, base.x - near.x);
  for (const r of [PARTY.sep, PARTY.sep * 1.4, PARTY.sep * 1.9]) {
    for (let k = 0; k < 8; k++) {
      const a = away + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 4);
      const c = { x: Math.round((base.x + Math.cos(a) * r) * 100) / 100, y: Math.round((base.y + Math.sin(a) * r) * 100) / 100 };
      if (boxBlocked(tiles, bodyBox(c.x, c.y)) || !clearLine(tiles, base, c)) continue;
      if (taken.every((t) => Math.hypot(c.x - t.x, c.y - t.y) >= PARTY.sep - 1e-6)) return c;
    }
  }
  return base;
}

/**
 * 줄 전체의 자리(동료 n명). 자리가 없으면(발자취가 짧고 이미 가까움) null — 그 자리에 선 채로 두고 남의 자리 계산엔 지금 위치를 쓴다
 */
function lineSpots(state: WorldState, content: GameContent, ids: readonly string[]): ({ at: Point; index: number } | null)[] {
  const p = hero(state)!;
  const tiles = content.maps[p.map]!.tiles;
  const trail = state.party!.trail;
  const taken: Point[] = [p];
  const out: ({ at: Point; index: number } | null)[] = [];
  const place = (d: number, from: Point) => {
    const hit = spotFor(p, trail, d, from);
    if (!hit) {
      out.push(null);
      taken.push(from);
      return;
    }
    const at = spreadSpot(tiles, hit.at, taken);
    out.push({ at, index: hit.index });
    taken.push(at);
  };
  ids.forEach((id, i) => place(PARTY.firstGap + i * PARTY.gap, state.npcs[id] ?? p));
  return out;
}

/** 직선으로 걸어갈 수 있는가(발 상자를 0.25칸 간격으로 본다) */
export function clearLine(tiles: TileMap, a: Point, b: Point): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.ceil(len / 0.25);
  for (let i = 1; i <= n; i++) if (boxBlocked(tiles, bodyBox(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n))) return false;
  return true;
}

export const offScreen = (p: Point, q: Point): boolean => Math.abs(q.x - p.x) > PARTY.offX || Math.abs(q.y - p.y) > PARTY.offY;

function facing(dx: number, dy: number): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

function stepTo(n: Npc, to: Point, max: number): Npc {
  const dx = to.x - n.x;
  const dy = to.y - n.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { ...n, path: [], moving: false };
  const k = dist <= max ? 1 : max / dist;
  return { ...n, x: dist <= max ? to.x : n.x + dx * k, y: dist <= max ? to.y : n.y + dy * k, dir: facing(dx, dy), moving: true, path: [] };
}

const put = (n: Npc, map: string, at: Point, dir: Direction = n.dir): Npc => ({ ...n, map, x: at.x, y: at.y, dir, moving: false, path: [] });

/**
 * 동료 한 명을 goal로 한 틱. 곧장 → 발자취(trail, goal보다 뒤쪽 점) → 길 찾기 순서.
 * 순간이동은 화면 밖에 있을 때만(맵이 다르면 화면에 없으므로 바로).
 */
function walkTo(content: GameContent, n: Npc, map: string, goal: Point, p: Point, trail: readonly Point[], from: number, mayPath: boolean): Npc {
  if (n.map !== map) return put(n, map, goal);
  const tiles = content.maps[map]!.tiles;
  const lag = Math.hypot(goal.x - n.x, goal.y - n.y);
  const max = (lag > 1.5 ? PARTY.catchUp : PARTY.speed) / TICKS_PER_SECOND;
  if (lag <= max || (lag <= PARTY.sight && clearLine(tiles, n, goal))) return stepTo(n, goal, max);
  for (let i = from; i < trail.length; i++) {
    const q = trail[i]!;
    const d = Math.hypot(q.x - n.x, q.y - n.y);
    if (d > 0.05 && d <= PARTY.sight && clearLine(tiles, n, q)) return stepTo(n, q, max);
  }
  if (n.path.length > 0) return moveNpc(n, TICKS_PER_SECOND, max * TICKS_PER_SECOND);
  const hidden = offScreen(p, n);
  if (hidden && lag > PARTY.lost) return put(n, map, trail[trail.length - 1] ?? goal);
  if (!mayPath) return { ...n, moving: false };
  const path = findRoute(content, n, { map, x: goal.x, y: goal.y });
  if (path.length > 0) return moveNpc({ ...n, path }, TICKS_PER_SECOND, max * TICKS_PER_SECOND);
  return hidden ? put(n, map, goal) : { ...n, moving: false };
}

/** 한 틱: 발자취를 남기고 동료를 줄로. step()이 주인공·NPC 이동 뒤, 동료 전투 보조 앞에서 부른다 */
export function partyStep(state: WorldState, content: GameContent): WorldState {
  const ids = following(state, content);
  const p = hero(state);
  const tiles = p ? content.maps[p.map]?.tiles : undefined;
  if (ids.length === 0 || !p || !tiles) {
    if (!state.party) return state;
    const { party: _gone, ...rest } = state;
    return rest;
  }

  const old = state.party;
  const head = old?.trail[0];
  const jumped = !!old && (old.map !== p.map || (!!head && Math.hypot(head.x - p.x, head.y - p.y) > PARTY.jump));
  let party: PartyState;
  if (!old || jumped) party = { map: p.map, trail: [{ x: p.x, y: p.y }, ...seedTrail(tiles, p)] };
  else if (!head || Math.hypot(head.x - p.x, head.y - p.y) >= PARTY.trailStep) party = { map: p.map, trail: [{ x: p.x, y: p.y }, ...old.trail].slice(0, PARTY.trailMax) };
  else party = old;

  const npcs = { ...state.npcs };
  const spots = lineSpots({ ...state, party }, content, ids);
  ids.forEach((id, i) => {
    // 싸움을 돕는 중인 동료는 그쪽이 움직인다
    if (state.combat.assist?.[id]?.active) return;
    let n = npcs[id]!;
    if (n.place !== FOLLOW_PLACE) n = { ...n, place: FOLLOW_PLACE, path: [] };
    const mayPath = state.tick % PARTY.repath === i % PARTY.repath;
    const d = PARTY.firstGap + i * PARTY.gap;
    // 주인공이 순간이동했으면 멀리 남은 동료는 같이 옮긴다(화면이 바뀌는 순간)
    if (jumped && (n.map !== p.map || Math.hypot(n.x - p.x, n.y - p.y) > PARTY.keepRange)) {
      npcs[id] = put(n, p.map, alongTrail(p, party.trail, d)?.at ?? party.trail[party.trail.length - 1]!, p.dir);
      return;
    }
    const spot = spots[i];
    npcs[id] = n.map === p.map && !spot ? { ...n, moving: false, path: [] } : walkTo(content, n, p.map, spot?.at ?? p, p, party.trail, spot?.index ?? 0, mayPath);
  });
  return { ...state, npcs, party };
}
