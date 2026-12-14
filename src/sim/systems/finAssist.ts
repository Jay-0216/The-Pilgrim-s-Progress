// 핀 전투 보조(docs/COMBAT.md "핀이 돕는다"). 순수 TS, 무작위는 시드 RNG만.
// 같은 맵에서 주인공이 싸우고 있으면 핀이 다가와 쿨타임마다 돕는다:
//   도발(적 하나를 잠깐 자기 쪽으로 끌기 = 패턴 사이 빈틈) → 다가온 적 콕 찌르기(마무리는 못 함) → 가까이 오면 도망.
//   주인공 체력이 낮으면 주먹밥을 던져 회복. 위험(적 예고·공격 범위)에 들어가면 비명 지르며 도망치는 허당.
// step()이 NPC 이동 뒤에 부른다(핀 위치는 여기서 덮어쓴다). 컷신·대화·정지 틱에는 불리지 않는다.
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
import { findRoute } from './path';
import { TICKS_PER_SECOND } from './time';

/** 🔶 핀 보조 수치(틱 = 1/20초, 거리 = 타일) */
export const FIN_ASSIST = {
  npc: 'fin',
  /** 이 스토리 단계부터 돕는다(임시 최소 단계 beach_awake부터. 새 단계 설계 때 재정의). 스토리 없는 콘텐츠(테스트)는 늘 */
  fromStage: 'beach_awake',
  /** 같은 맵, 주인공과 이 거리 안이면 달려온다 */
  joinRange: 24,
  /** 주인공 뒤(적 반대쪽) 이 거리에 선다 */
  followDist: 2.4,
  /** 이동 속도(타일/초). 도망은 더 빠르다 */
  speed: 4.2,
  fleeSpeed: 5.2,
  /** 싸움이 끝나도 이만큼은 곁에 있다가 돌아간다 */
  linger: 60,
  taunt: { cooldown: 260, lure: 50, firstDelay: 40, range: 6 },
  poke: { cooldown: 70, damage: 4, reach: 1.5 },
  food: { cooldown: 520, hpBelow: 0.35, heal: 25, flight: 12 },
  flee: { ticks: 36, cooldown: 30 },
} as const;

/** 핀이 돕지 않는 상대(연습용 허수아비) */
const IGNORE_KINDS = new Set(['scarecrow', 'scarecrow_swing']);

const LINES = {
  join: ['내가 왔다! …조금 늦었지만!', '도와줄게! 뒤는 맡겨!', '스승님 등장이다!'],
  taunt: ['야! 이쪽이야, 그림자 녀석아!', '나를 잡아 봐라~ 메롱!', '여기 더 맛있는 핀이 있다!'],
  poke: ['에잇! 콕!', '받아라, 핀 찌르기!', '하앗! …맞았나?'],
  flee: ['으아아! 무서워!', '작전상 후퇴야!', '나 말고 저기! 저기 가!'],
  food: ['{hero}! 받아, 주먹밥!', '먹고 힘내! 내 간식이야!', '배고프면 못 싸워! 받아!'],
} as const;

export function createAssist(npc: Npc): AssistState {
  return { active: false, map: npc.map, x: npc.x, y: npc.y, linger: 0, cd: { taunt: FIN_ASSIST.taunt.firstDelay, poke: 0, food: 0 }, flee: 0, fleeCd: 0, toss: null, lure: null };
}

function random(state: { rngState: number }): number {
  const r = nextRandom(state.rngState);
  state.rngState = r.state;
  return r.value;
}

/** 핀이 주인공을 도울 수 있는 상황(스토리 단계·같은 맵·거리·대화 없음) */
function canHelp(state: WorldState, content: GameContent, fin: Npc, playerId: string): boolean {
  const p = state.players[playerId];
  if (!p || fin.map !== p.map || state.dialogues[playerId]) return false;
  if (content.story && !storyMatches({ stageAtLeast: FIN_ASSIST.fromStage }, state.story, content)) return false;
  return Math.hypot(fin.x - p.x, fin.y - p.y) <= FIN_ASSIST.joinRange;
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

function moveFin(content: GameContent, a: AssistState, tx: number, ty: number, speed: number): { moved: boolean; vx: number; vy: number } {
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
function releaseFin(content: GameContent, fin: Npc): Npc {
  if (fin.place === HOLD_HERE || !content.places[fin.place]) return { ...fin, path: [], moving: false };
  return { ...fin, path: findRoute(content, fin, placeCenter(content, fin.place)), moving: false };
}

/**
 * 한 틱의 핀 보조. world = 가구를 반영한 콘텐츠(충돌·길 찾기).
 * 첫 플레이어(정렬 순)만 돕는다(지금은 1인 게임).
 */
export function finAssistStep(state: WorldState, world: GameContent): WorldState {
  const fin = state.npcs[FIN_ASSIST.npc];
  const playerId = Object.keys(state.players).sort()[0];
  if (!fin || !playerId) return state;
  const prev = state.combat.assist?.[FIN_ASSIST.npc];
  const helpable = canHelp(state, world, fin, playerId);
  const pc = state.combat.players[playerId];
  if (!prev?.active && (!helpable || !pc || pc.action.kind === 'down' || threats(state.combat, state, playerId).length === 0)) {
    // 쉬는 중: 쿨타임만 흐른다(상태가 없으면 만들지 않는다)
    if (!prev) return state;
    const cd = { taunt: Math.max(0, prev.cd.taunt - 1), poke: Math.max(0, prev.cd.poke - 1), food: Math.max(0, prev.cd.food - 1) };
    return { ...state, combat: { ...state.combat, assist: { ...state.combat.assist, [FIN_ASSIST.npc]: { ...prev, cd } } } };
  }

  // 이 틱 전용 복사(stepCombat과 같은 방식)
  const combat = JSON.parse(JSON.stringify({ ...state.combat, events: [] })) as CombatState;
  const events = [...state.combat.events];
  combat.events = events;
  const rng = { rngState: state.rngState };
  let s: WorldState = state;
  const a: AssistState = prev && prev.map === fin.map ? (JSON.parse(JSON.stringify(prev)) as AssistState) : createAssist(fin);
  const p = state.players[playerId]!;
  const pick = (lines: readonly string[]) => lines[Math.floor(random(rng) * lines.length)]!;
  const bubble = (lines: readonly string[]) => {
    s = say(s, FIN_ASSIST.npc, pick(lines));
  };

  a.cd = { taunt: Math.max(0, a.cd.taunt - 1), poke: Math.max(0, a.cd.poke - 1), food: Math.max(0, a.cd.food - 1) };
  if (a.fleeCd > 0) a.fleeCd -= 1;
  const foes = helpable && pc && pc.action.kind !== 'down' ? threats(combat, state, playerId) : [];
  if (!a.active) {
    a.active = true;
    a.x = fin.x;
    a.y = fin.y;
    a.map = fin.map;
    bubble(LINES.join);
  }
  a.linger = foes.length > 0 ? FIN_ASSIST.linger : a.linger - 1;
  if (a.linger <= 0 || !helpable) {
    // 싸움 끝: 끌던 적을 놓고 원래 자리로 돌아간다
    for (const m of Object.values(combat.monsters)) delete m.lure;
    const done: AssistState = { ...a, active: false, lure: null, toss: null, flee: 0 };
    const back = { ...s.npcs[FIN_ASSIST.npc]!, x: a.x, y: a.y };
    // 따라오는 중이면 일과로 돌아가지 않고 줄로(partyStep)
    const released = following(s, world).includes(FIN_ASSIST.npc) ? { ...back, path: [], moving: false } : releaseFin(world, back);
    const npcs = { ...s.npcs, [FIN_ASSIST.npc]: released };
    return { ...s, npcs, rngState: rng.rngState, combat: { ...combat, events, assist: { ...combat.assist, [FIN_ASSIST.npc]: done } } };
  }

  const ctx: CombatCtx = { content: world, players: s.players, combat, inventories: s.inventories, events, rng: rng.rngState };
  const nearest = foes.reduce<Monster | null>((best, m) => (!best || Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? m : best), null);

  // 끌고 있는 적: 핀 쪽으로 자리를 옮겨 준다. 너무 가까이 오면 콕 찌르고 도망
  let lured = a.lure ? combat.monsters[a.lure] : undefined;
  if (lured && (!lured.lure || lured.mode === 'dead')) {
    a.lure = null;
    lured = undefined;
  }
  if (lured?.lure) {
    lured.lure.x = a.x;
    lured.lure.y = a.y;
  }

  // 위험: 적의 예고·공격 범위 안이거나 끌던 적이 코앞이면 도망
  const danger = a.flee === 0 && a.fleeCd === 0 ? inDanger(world, combat, a.map, a.x, a.y) : null;
  const caught = lured && Math.hypot(lured.x - a.x, lured.y - a.y) < 1.0 ? lured : null;
  if (danger || caught) {
    if (caught && a.cd.poke === 0 && !caught.hidden) {
      poke(ctx, caught);
      a.cd.poke = FIN_ASSIST.poke.cooldown;
    }
    if (caught) {
      delete caught.lure;
      a.lure = null;
    }
    a.flee = FIN_ASSIST.flee.ticks;
    a.fleeCd = FIN_ASSIST.flee.cooldown;
    a.fleeFrom = { x: (danger ?? caught)!.x, y: (danger ?? caught)!.y };
    events.push({ type: 'assist', npc: FIN_ASSIST.npc, act: 'flee', x: a.x, y: a.y });
    if (!s.interact.bubbles[FIN_ASSIST.npc] || caught) bubble(LINES.flee);
  }

  let walk = { moved: false, vx: 0, vy: 0 };
  if (a.flee > 0) {
    a.flee -= 1;
    const from = a.fleeFrom ?? { x: p.x, y: p.y };
    const away = normalize(a.x - from.x, a.y - from.y) ?? { x: 0, y: 1 };
    walk = moveFin(world, a, a.x + away.x * 3, a.y + away.y * 3, FIN_ASSIST.fleeSpeed);
    if (a.flee === 0) delete a.fleeFrom;
  } else {
    // 주인공 뒤(가장 가까운 적의 반대쪽)에 선다. 끄는 중이면 그 자리에서 손짓
    if (!lured) {
      const back = nearest ? (normalize(p.x - nearest.x, p.y - nearest.y) ?? { x: 0, y: 1 }) : { x: 0, y: 1 };
      walk = moveFin(world, a, p.x + back.x * FIN_ASSIST.followDist, p.y + back.y * FIN_ASSIST.followDist, FIN_ASSIST.speed);
    }
    // 도발: 추적 중(패턴 사이)인 적 하나를 잠깐 끈다 = 주인공에게 빈틈
    if (!lured && a.cd.taunt === 0) {
      const target = foes.find((m) => m.mode === 'chase' && !m.hidden && !m.lure && Math.hypot(m.x - p.x, m.y - p.y) <= FIN_ASSIST.taunt.range);
      if (target) {
        target.lure = { x: a.x, y: a.y, ticks: FIN_ASSIST.taunt.lure };
        a.lure = target.id;
        a.cd.taunt = FIN_ASSIST.taunt.cooldown;
        events.push({ type: 'assist', npc: FIN_ASSIST.npc, act: 'taunt', x: a.x, y: a.y, tx: target.x, ty: target.y });
        bubble(LINES.taunt);
      }
    }
    // 찌르기: 손 닿는 적(끄는 적 포함). 쓰러뜨리지는 못한다
    if (a.cd.poke === 0) {
      const near = foes.find((m) => !m.hidden && Math.hypot(m.x - a.x, m.y - a.y) <= FIN_ASSIST.poke.reach + (world.monsters?.[m.kind]?.radius ?? 0.4));
      if (near) {
        poke(ctx, near);
        a.cd.poke = FIN_ASSIST.poke.cooldown;
        bubble(LINES.poke);
      }
    }
  }

  // 주먹밥 던지기: 체력이 낮으면. 날아가는 동안 맞아도 받는다
  if (a.toss) {
    a.toss.ticks -= 1;
    if (a.toss.ticks <= 0) {
      const me = combat.players[playerId];
      if (me && me.action.kind !== 'down') {
        const heal = Math.min(a.toss.heal, me.maxHp - me.hp);
        me.hp += heal;
        events.push({ type: 'assist', npc: FIN_ASSIST.npc, act: 'heal', x: p.x, y: p.y, amount: heal });
      }
      a.toss = null;
    }
  } else if (a.cd.food === 0 && pc && pc.action.kind !== 'down' && pc.hp > 0 && pc.hp <= pc.maxHp * FIN_ASSIST.food.hpBelow) {
    a.toss = { ticks: FIN_ASSIST.food.flight, heal: FIN_ASSIST.food.heal };
    a.cd.food = FIN_ASSIST.food.cooldown;
    events.push({ type: 'assist', npc: FIN_ASSIST.npc, act: 'toss', x: a.x, y: a.y, tx: p.x, ty: p.y });
    bubble(LINES.food);
  }

  const look = walk.moved ? vecDir(walk.vx, walk.vy, fin.dir) : nearest ? vecDir(nearest.x - a.x, nearest.y - a.y, fin.dir) : fin.dir;
  const npcs = { ...s.npcs, [FIN_ASSIST.npc]: { ...s.npcs[FIN_ASSIST.npc]!, map: a.map, x: a.x, y: a.y, dir: look, moving: walk.moved, path: [] } };
  return { ...s, npcs, rngState: rng.rngState, combat: { ...combat, events, assist: { ...combat.assist, [FIN_ASSIST.npc]: a } } };
}

/** 핀 찌르기: 약한 피해, 적을 쓰러뜨리지는 못한다(체력 1은 남김) */
function poke(ctx: CombatCtx, m: Monster): void {
  if (m.mode === 'dead' || m.hp <= 1) return;
  monsterDef(ctx, m.kind);
  const dmg = Math.min(FIN_ASSIST.poke.damage, m.hp - 1);
  const fin = ctx.combat.assist?.[FIN_ASSIST.npc];
  const v = fin ? normalize(m.x - fin.x, m.y - fin.y) : null;
  hitMonster(ctx, m, dmg, v?.x ?? 0, v?.y ?? 1, 0.2, false);
  ctx.events.push({ type: 'assist', npc: FIN_ASSIST.npc, act: 'poke', x: m.x, y: m.y, amount: dmg });
}

/** 핀이 지금 싸움을 돕는 중인지(말 걸기 막기·렌더용) */
export function assisting(state: WorldState, npcId: string): boolean {
  return state.combat.assist?.[npcId]?.active === true;
}

