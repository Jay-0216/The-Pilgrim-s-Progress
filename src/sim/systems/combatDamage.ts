// 피해 처리: 플레이어 → 몬스터, 몬스터 → 플레이어(반격·무적 판정 포함).
// stepCombat 안에서만 부른다. ctx의 상태는 그 틱 전용 복사본이라 직접 바꾼다.
import type { GameContent } from '../content/types';
import type { Inventory, Player } from '../core/types';
import { COUNTER, HURT } from './combatData';
import { maxHpFor } from './difficulty';
import { isForcedFight } from './engage';
import { relicsOf } from './relics';
import type { CombatEvent, CombatState, Monster, MonsterDef, PatternDef } from './combatTypes';

export interface CombatCtx {
  content: GameContent;
  players: Record<string, Player>;
  combat: CombatState;
  /** 그 틱 전용 가방(음식 먹기·기절 손실이 바꾼다) */
  inventories: Record<string, Inventory>;
  events: CombatEvent[];
  rng: number;
  /** 성장(힘·몸놀림) 배율. 없으면 1 */
  atkMul?: number;
  rollMul?: number;
}

export function monsterDef(ctx: CombatCtx, kind: string): MonsterDef {
  const def = ctx.content.monsters?.[kind];
  if (!def) throw new Error(`몬스터 정의 없음: ${kind}`);
  return def;
}

/** 실행 중인 패턴 정의 */
export function currentPattern(def: MonsterDef, m: Monster): PatternDef | null {
  if (m.pattern === null) return null;
  const phase = def.phases[m.phase]!;
  return m.pattern === 'enter' ? (phase.enter ?? null) : (phase.patterns[m.pattern] ?? null);
}

/** 패턴 시작(목표 조준) */
export function startPattern(m: Monster, pattern: number | 'enter', ax: number, ay: number): void {
  m.mode = 'pattern';
  m.pattern = pattern;
  m.stepIndex = 0;
  m.t = 0;
  m.hits = [];
  m.ax = ax;
  m.ay = ay;
}

/** 예고·공격 중에는 경직·넉백이 없다(슈퍼아머). 반격만 끊는다 */
function armored(def: MonsterDef, m: Monster): boolean {
  if (m.mode !== 'pattern') return false;
  const step = currentPattern(def, m)?.steps[m.stepIndex];
  return step?.kind === 'telegraph' || step?.kind === 'attack';
}

/** 체력 비율이 다음 페이즈 기준 이하면 넘어간다 */
function checkPhase(ctx: CombatCtx, def: MonsterDef, m: Monster): void {
  let changed = false;
  while (m.phase + 1 < def.phases.length && m.hp / maxHpFor(def, m.map) <= def.phases[m.phase + 1]!.hpBelow) {
    m.phase += 1;
    changed = true;
    ctx.events.push({ type: 'phase', monsterId: m.id, phase: m.phase });
  }
  if (changed && def.phases[m.phase]!.enter) startPattern(m, 'enter', m.ax, m.ay);
  else if (changed && m.mode === 'pattern') {
    // 이전 페이즈 패턴 인덱스는 새 페이즈에서 의미가 없으니 끊는다
    m.mode = 'chase';
    m.pattern = null;
    m.t = 0;
  }
}

/**
 * 몬스터에게 피해. (kx, ky)는 넉백 방향(단위 벡터).
 * stagger > 0이면 슈퍼아머를 무시하고 그 틱만큼 경직(반격).
 */
export function hitMonster(
  ctx: CombatCtx,
  m: Monster,
  damage: number,
  kx: number,
  ky: number,
  knockback: number,
  heavy: boolean,
  stagger = 0,
): void {
  if (m.mode === 'dead') return;
  const def = monsterDef(ctx, m.kind);
  m.hp = Math.max(0, m.hp - damage);
  ctx.events.push({ type: 'hit', target: 'monster', id: m.id, damage, x: m.x, y: m.y, heavy });
  if (m.hp === 0) {
    m.mode = 'dead';
    m.t = 0;
    m.pattern = null;
    m.knock = { vx: kx * 0.15, vy: ky * 0.15, ticks: 4 };
    ctx.events.push({ type: 'monster_dead', monsterId: m.id });
    return;
  }
  const phaseBefore = m.phase;
  checkPhase(ctx, def, m);
  if (stagger > 0) {
    if (m.phase === phaseBefore || !def.phases[m.phase]!.enter) {
      m.mode = 'stagger';
      m.t = 0;
      m.pattern = null;
    }
  } else if (armored(def, m) || m.phase !== phaseBefore) return;
  else {
    m.mode = 'hurt';
    m.t = 0;
    m.pattern = null;
  }
  const push = (knockback * (1 - def.weight)) / HURT.knockTicks;
  m.knock = { vx: kx * push, vy: ky * push, ticks: HURT.knockTicks };
}

/**
 * 몬스터 공격이 플레이어에게 닿음. 반환: 실제로 피해를 줬는지.
 * 반격 자세 → 막고 반격 / 무적(구르기) → 완벽 회피 / 그 외 피해·경직·넉백, 0이 되면 쓰러짐.
 */
export function hitPlayer(ctx: CombatCtx, playerId: string, m: Monster, damage: number, knockback: number): boolean {
  const pc = ctx.combat.players[playerId];
  const p = ctx.players[playerId];
  if (!pc || !p || pc.action.kind === 'down') return false;
  const a = pc.action;

  if (a.kind === 'counter' && a.t < COUNTER.window) {
    const kx = m.x - p.x;
    const ky = m.y - p.y;
    const len = Math.hypot(kx, ky) || 1;
    pc.action = { ...a, kind: 'counter_strike', t: 0, ax: kx / len, ay: ky / len, hits: [m.id] };
    pc.invuln = COUNTER.strikeTicks;
    ctx.events.push({ type: 'counter', playerId, monsterId: m.id });
    hitMonster(ctx, m, COUNTER.damage, kx / len, ky / len, 0.8, true, COUNTER.stagger);
    return false;
  }
  if (pc.invuln > 0) {
    if (a.kind === 'roll' && !a.flag) {
      pc.action = { ...a, flag: true };
      ctx.events.push({ type: 'perfect_dodge', playerId });
    }
    return false;
  }

  // 갑옷 등 지닌 물건이 피해를 줄인다(최소 1)
  const taken = damage > 0 ? Math.max(1, Math.round(damage * relicsOf(ctx.inventories[playerId], ctx.content).damageTaken)) : 0;
  pc.hp = Math.max(0, pc.hp - taken);
  ctx.events.push({ type: 'hit', target: 'player', id: playerId, damage: taken, x: p.x, y: p.y, heavy: taken >= 15 });
  // 필수 싸움에서 맞으면 직접 꺼 둔 상태라도 전투 모드를 켠다(안전). 야생 몬스터는 전투하기를 끄면 더 덤비지 않는다
  if (isForcedFight(ctx.content, m)) Object.assign(pc, { quiet: 0, quietFoes: [], calm: 0 });
  if (!pc.battle && isForcedFight(ctx.content, m)) {
    pc.battle = true;
    ctx.events.push({ type: 'stance', playerId, on: true, auto: true });
  }
  let kx = p.x - m.x;
  let ky = p.y - m.y;
  const len = Math.hypot(kx, ky);
  if (len === 0) {
    kx = m.ax;
    ky = m.ay;
  } else {
    kx /= len;
    ky /= len;
  }
  const base = { combo: 0, ax: -kx, ay: -ky, hits: [], buffered: false, flag: false };
  if (pc.hp === 0) {
    pc.action = { ...base, kind: 'down', t: 0 };
    pc.invuln = 0;
    pc.knock = { vx: kx * 0.12, vy: ky * 0.12, ticks: HURT.knockTicks };
    ctx.events.push({ type: 'down', playerId });
    return true;
  }
  pc.action = { ...base, kind: 'hurt', t: 0 };
  pc.invuln = HURT.invuln;
  pc.comboWindow = 0;
  const push = knockback / HURT.knockTicks;
  pc.knock = { vx: kx * push, vy: ky * push, ticks: HURT.knockTicks };
  return true;
}
