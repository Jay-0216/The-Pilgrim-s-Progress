// 동료 전투 보조(docs/COMBAT.md "동료가 함께 싸운다"). 순수 TS, 무작위는 시드 RNG만.
// 합류해 따라오는 동료(companions.json order)는 같은 맵에서 주인공이 싸우면 곁으로 와서 돕는다:
//   도발(적 하나를 잠깐 자기 쪽으로 끌기 = 패턴 사이 빈틈) → 손 닿는 적 치기 → 위험(예고·공격 범위)이면 물러서기.
//   주인공 체력이 낮으면 회복(소망의 격려 등). 동료마다 수치·대사는 companions.json assist.
// 우리의 마을의 핀 보조(finAssist)를 동료 일반으로 넓혔다. step()이 NPC 이동 뒤에 부른다(동료 위치는 여기서 덮어쓴다).
import type { GameContent } from '../content/types';
import type { Npc, WorldState } from '../core/types';
import { nextRandom } from '../core/rng';
import { storyMatches } from '../story/condition';
import { hitMonster, monsterDef, currentPattern, type CombatCtx } from './combatDamage';
import { areaHits, normalize, slide, vecDir } from './combatGeom';
import type { AssistState, CombatState, Monster } from './combatTypes';
import { say } from './interact';
import { HOLD_HERE, placeCenter } from './npc';
import { following } from './party';
import { joined } from './companions';
import { findRoute } from './path';
import { TICKS_PER_SECOND } from './time';

/** 동료 한 명의 보조 설정(companions.json assist.<id>). 거리 = 타일, 시간 = 틱(1/20초) */
export interface AssistDef {
  /** 이 스토리 단계부터 돕는다. 없으면 합류하자마자 */
  fromStage?: string;
  /** 치기: 피해·쿨타임·손 닿는 거리. finish false면 적을 쓰러뜨리지 못한다(체력 1 남김) */
  strike: { damage: number; cooldown: number; reach: number; finish: boolean };
  /** 도발(없으면 안 함) */
  taunt?: { cooldown: number; lure: number; range: number; firstDelay: number };
  /** 회복(없으면 안 함): 주인공 체력이 hpBelow 비율 이하이면 heal만큼 */
  heal?: { cooldown: number; hpBelow: number; heal: number };
  lines: { join: string[]; strike: string[]; flee: string[]; taunt?: string[]; heal?: string[] };
}

/** 🔶 모든 동료 공통 수치 */
export const ASSIST = {
  /** 같은 맵, 주인공과 이 거리 안이면 달려온다 */
  joinRange: 24,
  /** 주인공 뒤(적 반대쪽) 이 거리에 선다 */
  followDist: 2.0,
  speed: 4.6,
  fleeSpeed: 5.4,
  /** 싸움이 끝나도 이만큼은 곁에 있다가 줄로 돌아간다 */
  linger: 40,
  flee: { ticks: 24, cooldown: 40 },
  /** 회복이 날아가는 틱(그리는 쪽이 같은 길이로 그린다) */
  healFlight: 12,
} as const;

/** 동료가 돕지 않는 상대(연습용 허수아비) */
const IGNORE_KINDS = new Set(['scarecrow', 'scarecrow_swing']);

export function createAssist(npc: Npc, def: AssistDef): AssistState {
  return { active: false, map: npc.map, x: npc.x, y: npc.y, linger: 0, cd: { taunt: def.taunt?.firstDelay ?? 0, poke: 0, food: 0 }, flee: 0, fleeCd: 0, toss: null, lure: null };
}

function random(state: { rngState: number }): number {
  const r = nextRandom(state.rngState);
  state.rngState = r.state;
  return r.value;
}

/** 동료가 주인공을 도울 수 있는 상황(합류·스토리 단계·같은 맵·거리·대화 없음) */
function canHelp(state: WorldState, content: GameContent, id: string, def: AssistDef, npc: Npc, playerId: string): boolean {
  const p = state.players[playerId];
  if (!p || npc.map !== p.map || state.dialogues[playerId] || !joined(state, id)) return false;
  if (def.fromStage && content.story && !storyMatches({ stageAtLeast: def.fromStage }, state.story, content)) return false;
  return Math.hypot(npc.x - p.x, npc.y - p.y) <= ASSIST.joinRange;
}

/** 주인공을 노리는 살아 있는 적들(같은 맵, 연습 허수아비 제외) */
function threats(combat: CombatState, state: WorldState, playerId: string): Monster[] {
  const p = state.players[playerId]!;
  return Object.values(combat.monsters).filter(
    (m) => m.map === p.map && m.mode !== 'dead' && !IGNORE_KINDS.has(m.kind) && m.target === playerId && (m.mode === 'chase' || m.mode === 'pattern' || m.mode === 'hurt' || m.mode === 'stagger'),
  );
}

/** (x, y)가 어떤 적의 지금 예고·공격 범위 안인지 */
function inDanger(content: GameContent, combat: CombatState, map: string, x: number, y: number): Monster | null {
  for (const m of Object.values(combat.monsters)) {
    if (m.map !== map || m.mode !== 'pattern' || IGNORE_KINDS.has(m.kind)) continue;
    const def = content.monsters?.[m.kind];
    const step = def ? currentPattern(def, m)?.steps[m.stepIndex] : undefined;
    const area = step?.kind === 'telegraph' ? step.area : step?.kind === 'attack' ? step.hitbox : undefined;
    if (!area) continue;
    const origins = [{ x: m.x, y: m.y }, ...(m.decoys ?? [])];
    if (origins.some((o) => areaHits(area, o.x, o.y, m.ax, m.ay, x, y, 0.3))) return m;
  }
  return null;
}

function moveAlly(content: GameContent, a: AssistState, tx: number, ty: number, speed: number): { moved: boolean; vx: number; vy: number } {
  const map = content.maps[a.map];
  const v = normalize(tx - a.x, ty - a.y);
  const dist = Math.hypot(tx - a.x, ty - a.y);
  if (!map || !v || dist < 0.15) return { moved: false, vx: 0, vy: 0 };
  const len = Math.min(dist, speed / TICKS_PER_SECOND);
  const to = slide(map.tiles, a.x, a.y, v.x * len, v.y * len, 'body');
  const moved = to.x !== a.x || to.y !== a.y;
  a.x = to.x;
  a.y = to.y;
  return { moved, vx: v.x, vy: v.y };
}

/** 싸움이 끝나 돌아갈 때: 일과·붙잡힌 장소로 길을 다시 찾는다 */
function releaseAlly(content: GameContent, npc: Npc): Npc {
  if (npc.place === HOLD_HERE || !content.places[npc.place]) return { ...npc, path: [], moving: false };
  return { ...npc, path: findRoute(content, npc, placeCenter(content, npc.place)), moving: false };
}

/**
 * 한 틱의 동료 보조. world = 가구를 반영한 콘텐츠(충돌·길 찾기).
 * 첫 플레이어(정렬 순)만 돕는다(1인 게임). 동료는 합류 순서대로 하나씩 처리한다.
 */
export function companionAssistStep(state: WorldState, world: GameContent): WorldState {
  const defs = world.companions?.assist;
  if (!defs) return state;
  let s = state;
  for (const id of world.companions!.order) {
    const def = defs[id];
    if (def) s = assistOne(s, world, id, def);
  }
  return s;
}

function assistOne(state: WorldState, world: GameContent, id: string, def: AssistDef): WorldState {
  const ally = state.npcs[id];
  const playerId = Object.keys(state.players).sort()[0];
  if (!ally || !playerId) return state;
  const prev = state.combat.assist?.[id];
  const helpable = canHelp(state, world, id, def, ally, playerId);
  const pc = state.combat.players[playerId];
  if (!prev?.active && (!helpable || !pc || pc.action.kind === 'down' || threats(state.combat, state, playerId).length === 0)) {
    // 쉬는 중: 쿨타임만 흐른다(상태가 없으면 만들지 않는다)
    if (!prev) return state;
    const cd = { taunt: Math.max(0, prev.cd.taunt - 1), poke: Math.max(0, prev.cd.poke - 1), food: Math.max(0, prev.cd.food - 1) };
    return { ...state, combat: { ...state.combat, assist: { ...state.combat.assist, [id]: { ...prev, cd } } } };
  }

  // 이 틱 전용 복사(stepCombat과 같은 방식)
  const combat = JSON.parse(JSON.stringify({ ...state.combat, events: [] })) as CombatState;
  const events = [...state.combat.events];
  combat.events = events;
  const rng = { rngState: state.rngState };
  let s: WorldState = state;
  const a: AssistState = prev && prev.map === ally.map ? (JSON.parse(JSON.stringify(prev)) as AssistState) : createAssist(ally, def);
  const p = state.players[playerId]!;
  const pick = (lines: readonly string[]) => lines[Math.floor(random(rng) * lines.length)]!;
  const bubble = (lines: readonly string[] | undefined) => {
    if (lines && lines.length > 0) s = say(s, id, pick(lines));
  };

  a.cd = { taunt: Math.max(0, a.cd.taunt - 1), poke: Math.max(0, a.cd.poke - 1), food: Math.max(0, a.cd.food - 1) };
  if (a.fleeCd > 0) a.fleeCd -= 1;
  const foes = helpable && pc && pc.action.kind !== 'down' ? threats(combat, state, playerId) : [];
  if (!a.active) {
    a.active = true;
    a.x = ally.x;
    a.y = ally.y;
    a.map = ally.map;
    bubble(def.lines.join);
  }
  a.linger = foes.length > 0 ? ASSIST.linger : a.linger - 1;
  if (a.linger <= 0 || !helpable) {
    // 싸움 끝: 끌던 적을 놓고 줄로(따라오는 중) 또는 원래 자리로 돌아간다
    for (const m of Object.values(combat.monsters)) if (a.lure === m.id) delete m.lure;
    const done: AssistState = { ...a, active: false, lure: null, toss: null, flee: 0 };
    const back = { ...s.npcs[id]!, x: a.x, y: a.y };
    const released = following(s, world).includes(id) ? { ...back, path: [], moving: false } : releaseAlly(world, back);
    const npcs = { ...s.npcs, [id]: released };
    return { ...s, npcs, rngState: rng.rngState, combat: { ...combat, events, assist: { ...combat.assist, [id]: done } } };
  }

  const ctx: CombatCtx = { content: world, players: s.players, combat, inventories: s.inventories, events, rng: rng.rngState };
  const nearest = foes.reduce<Monster | null>((best, m) => (!best || Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? m : best), null);

  // 끌고 있는 적: 동료 쪽으로 자리를 옮겨 준다. 너무 가까이 오면 치고 물러선다
  let lured = a.lure ? combat.monsters[a.lure] : undefined;
  if (lured && (!lured.lure || lured.mode === 'dead')) {
    a.lure = null;
    lured = undefined;
  }
  if (lured?.lure) {
    lured.lure.x = a.x;
    lured.lure.y = a.y;
  }

  // 위험: 적의 예고·공격 범위 안이거나 끌던 적이 코앞이면 물러선다
  const danger = a.flee === 0 && a.fleeCd === 0 ? inDanger(world, combat, a.map, a.x, a.y) : null;
  const caught = lured && Math.hypot(lured.x - a.x, lured.y - a.y) < 1.0 ? lured : null;
  if (danger || caught) {
    if (caught && a.cd.poke === 0 && !caught.hidden) {
      strike(ctx, id, def, caught);
      a.cd.poke = def.strike.cooldown;
    }
    if (caught) {
      delete caught.lure;
      a.lure = null;
    }
    a.flee = ASSIST.flee.ticks;
    a.fleeCd = ASSIST.flee.cooldown;
    a.fleeFrom = { x: (danger ?? caught)!.x, y: (danger ?? caught)!.y };
    events.push({ type: 'assist', npc: id, act: 'flee', x: a.x, y: a.y });
    if (!s.interact.bubbles[id] || caught) bubble(def.lines.flee);
  }

  let walk = { moved: false, vx: 0, vy: 0 };
  if (a.flee > 0) {
    a.flee -= 1;
    const from = a.fleeFrom ?? { x: p.x, y: p.y };
    const away = normalize(a.x - from.x, a.y - from.y) ?? { x: 0, y: 1 };
    walk = moveAlly(world, a, a.x + away.x * 3, a.y + away.y * 3, ASSIST.fleeSpeed);
    if (a.flee === 0) delete a.fleeFrom;
  } else {
    // 싸우는 동료는 가장 가까운 적 옆으로, 아니면 주인공 뒤(적 반대쪽)에 선다. 끄는 중이면 그 자리에서 손짓
    if (!lured) {
      const fighter = def.strike.finish && nearest;
      const target = fighter
        ? (() => {
            const v = normalize(a.x - nearest.x, a.y - nearest.y) ?? { x: 0, y: 1 };
            const reach = def.strike.reach * 0.8 + (world.monsters?.[nearest.kind]?.radius ?? 0.4);
            return { x: nearest.x + v.x * reach, y: nearest.y + v.y * reach };
          })()
        : (() => {
            const back = nearest ? (normalize(p.x - nearest.x, p.y - nearest.y) ?? { x: 0, y: 1 }) : { x: 0, y: 1 };
            return { x: p.x + back.x * ASSIST.followDist, y: p.y + back.y * ASSIST.followDist };
          })();
      walk = moveAlly(world, a, target.x, target.y, ASSIST.speed);
    }
    // 도발: 추적 중(패턴 사이)인 적 하나를 잠깐 끈다 = 주인공에게 빈틈
    if (def.taunt && !lured && a.cd.taunt === 0) {
      const target = foes.find((m) => m.mode === 'chase' && !m.hidden && !m.lure && Math.hypot(m.x - p.x, m.y - p.y) <= def.taunt!.range);
      if (target) {
        target.lure = { x: a.x, y: a.y, ticks: def.taunt.lure };
        a.lure = target.id;
        a.cd.taunt = def.taunt.cooldown;
        events.push({ type: 'assist', npc: id, act: 'taunt', x: a.x, y: a.y, tx: target.x, ty: target.y });
        bubble(def.lines.taunt);
      }
    }
    // 치기: 손 닿는 적(끄는 적 포함)
    if (a.cd.poke === 0) {
      const near = foes.find((m) => !m.hidden && Math.hypot(m.x - a.x, m.y - a.y) <= def.strike.reach + (world.monsters?.[m.kind]?.radius ?? 0.4));
      if (near) {
        strike(ctx, id, def, near);
        a.cd.poke = def.strike.cooldown;
        if (random(rng) < 0.35) bubble(def.lines.strike);
      }
    }
  }

  // 회복: 체력이 낮으면. 날아가는 동안 맞아도 받는다
  if (a.toss) {
    a.toss.ticks -= 1;
    if (a.toss.ticks <= 0) {
      const me = combat.players[playerId];
      if (me && me.action.kind !== 'down') {
        const heal = Math.min(a.toss.heal, me.maxHp - me.hp);
        me.hp += heal;
        events.push({ type: 'assist', npc: id, act: 'heal', x: p.x, y: p.y, amount: heal });
      }
      a.toss = null;
    }
  } else if (def.heal && a.cd.food === 0 && pc && pc.action.kind !== 'down' && pc.hp > 0 && pc.hp <= pc.maxHp * def.heal.hpBelow) {
    a.toss = { ticks: ASSIST.healFlight, heal: def.heal.heal };
    a.cd.food = def.heal.cooldown;
    events.push({ type: 'assist', npc: id, act: 'toss', x: a.x, y: a.y, tx: p.x, ty: p.y });
    bubble(def.lines.heal);
  }

  const look = walk.moved ? vecDir(walk.vx, walk.vy, ally.dir) : nearest ? vecDir(nearest.x - a.x, nearest.y - a.y, ally.dir) : ally.dir;
  const npcs = { ...s.npcs, [id]: { ...s.npcs[id]!, map: a.map, x: a.x, y: a.y, dir: look, moving: walk.moved, path: [] } };
  return { ...s, npcs, rngState: rng.rngState, combat: { ...combat, events, assist: { ...combat.assist, [id]: a } } };
}

/** 동료 치기. finish가 아니면 적을 쓰러뜨리지 못한다(체력 1은 남김) */
function strike(ctx: CombatCtx, id: string, def: AssistDef, m: Monster): void {
  if (m.mode === 'dead' || (!def.strike.finish && m.hp <= 1)) return;
  monsterDef(ctx, m.kind);
  const dmg = def.strike.finish ? def.strike.damage : Math.min(def.strike.damage, m.hp - 1);
  const me = ctx.combat.assist?.[id];
  const v = me ? normalize(m.x - me.x, m.y - me.y) : null;
  hitMonster(ctx, m, dmg, v?.x ?? 0, v?.y ?? 1, 0.3, false);
  ctx.events.push({ type: 'assist', npc: id, act: 'poke', x: m.x, y: m.y, amount: dmg });
}

/** 동료가 지금 싸움을 돕는 중인지(말 걸기 막기·렌더용) */
export function assisting(state: WorldState, npcId: string): boolean {
  return state.combat.assist?.[npcId]?.active === true;
}
