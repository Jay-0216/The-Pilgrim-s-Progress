// 몬스터 상태 머신(데이터 주도): 대기 → 추적 → 패턴(예고 → 공격 → 빈틈) → 추적 …
// 정의는 src/content/monsters.json. 무작위는 ctx.rng(시드 RNG)만 쓴다.
import { nextRandom } from '../core/rng';
import { COUNTER } from './combatData';
import { PLAYER_RADIUS } from './combatData';
import { currentPattern, hitPlayer, monsterDef, startPattern, type CombatCtx } from './combatDamage';
import { areaHits, normalize, slide } from './combatGeom';
import type { Monster, MonsterDef, PatternDef } from './combatTypes';
import { isForcedFight } from './engage';
import { TICKS_PER_SECOND } from './time';
import { damageToPlayer, maxHpFor, stepTicks, tuningFor } from './difficulty';

export const DEATH_TICKS = 24;
/** 맴돌기 각속도(라디안/틱) */
const ORBIT_SPEED = 0.05;

export function createMonster(id: string, kind: string, map: string, x: number, y: number, hp: number): Monster {
  return {
    id, kind, map, x, y, spawnX: x, spawnY: y, hp,
    mode: 'idle', t: 0, phase: 0, pattern: null, stepIndex: 0, ax: 0, ay: 1, hits: [],
    cooldowns: {}, knock: { vx: 0, vy: 0, ticks: 0 }, orbit: 0, orbitDir: 1, target: null,
  };
}

function random(ctx: CombatCtx): number {
  const r = nextRandom(ctx.rng);
  ctx.rng = r.state;
  return r.value;
}

/** 이 몬스터가 이 플레이어에게 덤빌 수 있는가: 필수 싸움이거나 플레이어가 전투하기를 켰을 때만 */
const willFight = (ctx: CombatCtx, m: Monster, playerId: string): boolean =>
  isForcedFight(ctx.content, m) || ctx.combat.players[playerId]?.battle === true;

/** 같은 맵에서 쓰러지지 않은 가장 가까운(덤빌 수 있는) 플레이어 */
function nearestTarget(ctx: CombatCtx, m: Monster, range: number): string | null {
  let best: string | null = null;
  let bestDist = range;
  for (const p of Object.values(ctx.players)) {
    if (p.map !== m.map || ctx.combat.players[p.id]?.action.kind === 'down' || !willFight(ctx, m, p.id)) continue;
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d <= bestDist) {
      best = p.id;
      bestDist = d;
    }
  }
  return best;
}

function moveMonster(ctx: CombatCtx, def: MonsterDef, m: Monster, vx: number, vy: number): void {
  const map = ctx.content.maps[m.map];
  if (!map) return;
  const to = slide(map.tiles, m.x, m.y, vx, vy, Math.min(def.radius, 0.45), def.flying ?? false);
  m.x = to.x;
  m.y = to.y;
}

function moveToward(ctx: CombatCtx, def: MonsterDef, m: Monster, tx: number, ty: number, speedMul: number): number {
  const dist = Math.hypot(tx - m.x, ty - m.y);
  const stepLen = Math.min(dist, (def.speed * speedMul) / TICKS_PER_SECOND);
  const v = normalize(tx - m.x, ty - m.y);
  if (v && stepLen > 0) {
    moveMonster(ctx, def, m, v.x * stepLen, v.y * stepLen);
    m.ax = v.x;
    m.ay = v.y;
  }
  return dist;
}

/** flee: 한 번 달리는 틱 / 헐떡이며 쉬는 틱(쉬는 동안 따라잡아 때릴 수 있다) */
export const FLEE_RUN = 44;
export const FLEE_REST = 16;
export const FLEE_SEE = 8;

/**
 * 도망치는 몬스터(짐 든 들쥐): 플레이어가 가까우면 반대쪽으로 달아나고 FLEE_RUN틱마다 FLEE_REST틱 숨을 고른다.
 * 스폰 자리에서 멀어지면 되돌아오는 쪽으로 휜다. 막혀 달아날 수 없으면(구석) false를 돌려 보통 공격을 쓴다.
 * 달리는 중이면 true(이번 틱은 움직임으로 끝), 숨 고르는 중이거나 먼 곳이면 true(멈춤), 구석이면 false
 */
function fleeStep(ctx: CombatCtx, def: MonsterDef, m: Monster, target: { x: number; y: number }, dist: number, speedMul: number): boolean {
  m.t += 1;
  if (dist > FLEE_SEE) return true;
  const cycle = (m.t - 1) % (FLEE_RUN + FLEE_REST);
  if (cycle >= FLEE_RUN) return dist > def.radius + PLAYER_RADIUS + 1.2;
  const away = normalize(m.x - target.x, m.y - target.y) ?? { x: 1, y: 0 };
  const fromSpawn = Math.hypot(m.x - m.spawnX, m.y - m.spawnY);
  const home = fromSpawn > 8 ? normalize(m.spawnX - m.x, m.spawnY - m.y) : null;
  const pull = home ? Math.min(2, (fromSpawn - 8) / 4) : 0;
  const base = normalize(away.x + (home?.x ?? 0) * pull, away.y + (home?.y ?? 0) * pull) ?? away;
  const len = (def.speed * speedMul) / TICKS_PER_SECOND;
  const tries = [0, 0.9, -0.9, 1.7, -1.7];
  for (const a of tries) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const vx = base.x * c - base.y * s;
    const vy = base.x * s + base.y * c;
    const bx = m.x;
    const by = m.y;
    moveMonster(ctx, def, m, vx * len, vy * len);
    if (Math.hypot(m.x - bx, m.y - by) > len * 0.4) {
      m.ax = vx;
      m.ay = vy;
      return true;
    }
  }
  return false;
}

/** 패턴 사이 쉬는 틱을 몬스터 쿨타임 표에 넣어 두는 키(패턴 id와 겹치지 않게) */
export const GAP_KEY = '~gap';

/** 쓸 수 있는 패턴 중 가중치로 하나 */
function pickPattern(ctx: CombatCtx, patterns: PatternDef[], m: Monster, dist: number): number | null {
  if ((m.cooldowns[GAP_KEY] ?? 0) > 0) return null;
  const ok = patterns
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => dist >= p.minRange && dist <= p.maxRange && (m.cooldowns[p.id] ?? 0) <= 0);
  if (ok.length === 0) return null;
  const total = ok.reduce((s, { p }) => s + (p.weight ?? 1), 0);
  let r = random(ctx) * total;
  for (const { p, i } of ok) {
    r -= p.weight ?? 1;
    if (r < 0) return i;
  }
  return ok[ok.length - 1]!.i;
}

/** 분신 자리: 목표를 둘러싼 원 위에 진짜 포함 n+1자리, 진짜는 그중 무작위 */
function placeDecoys(ctx: CombatCtx, m: Monster, n: number, tx: number, ty: number): void {
  const map = ctx.content.maps[m.map];
  const base = random(ctx) * Math.PI * 2;
  const r = 3;
  const spots: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const a = base + (i * Math.PI * 2) / (n + 1);
    let x = tx + Math.cos(a) * r;
    let y = ty + Math.sin(a) * r;
    if (map) {
      x = Math.min(map.tiles.width - 1.5, Math.max(1.5, x));
      y = Math.min(map.tiles.height - 1.5, Math.max(1.5, y));
    }
    spots.push({ x, y });
  }
  const real = Math.floor(random(ctx) * spots.length);
  m.x = spots[real]!.x;
  m.y = spots[real]!.y;
  m.decoys = spots.filter((_, i) => i !== real);
}

/** 분신·잠수를 걷는다(패턴이 끝나거나 끊겼을 때) */
export function clearTricks(m: Monster): void {
  delete m.decoys;
  delete m.hidden;
}

function runPattern(ctx: CombatCtx, def: MonsterDef, m: Monster, pattern: PatternDef): void {
  const step = pattern.steps[m.stepIndex];
  if (!step) return;
  if (m.t === 0) {
    m.hits = [];
    const target = m.target ? ctx.players[m.target] : undefined;
    if (step.vanish) m.hidden = true;
    else delete m.hidden;
    if (step.warp === 'target' && target && target.map === m.map) {
      m.x = target.x;
      m.y = target.y;
    }
    if (step.decoys && target && target.map === m.map) placeDecoys(ctx, m, step.decoys, target.x, target.y);
    if (step.reaim && target) {
      const v = normalize(target.x - m.x, target.y - m.y);
      if (v) {
        m.ax = v.x;
        m.ay = v.y;
      }
    }
    if (step.kind === 'telegraph') ctx.events.push({ type: 'telegraph', monsterId: m.id });
  }
  if (step.move) {
    const speedMul = def.phases[m.phase]!.speedMul ?? 1;
    const len = (step.move * speedMul) / TICKS_PER_SECOND;
    moveMonster(ctx, def, m, m.ax * len, m.ay * len);
  }
  if (step.kind === 'attack' && step.hitbox) {
    // 분신도 각자 자리에서 목표를 겨눠 같은 공격을 한다
    const origins = [{ x: m.x, y: m.y, ax: m.ax, ay: m.ay }, ...(m.decoys ?? []).map((d) => decoyAim(ctx, m, d))];
    for (const p of Object.values(ctx.players)) {
      if (p.map !== m.map || m.hits.includes(p.id)) continue;
      if (!origins.some((o) => areaHits(step.hitbox!, o.x, o.y, o.ax, o.ay, p.x, p.y, PLAYER_RADIUS))) continue;
      m.hits.push(p.id);
      hitPlayer(ctx, p.id, m, damageToPlayer(step.damage ?? 0, m.kind, m.map), step.knockback ?? 0);
      // 반격에 맞으면 패턴이 끊긴다
      if (m.mode !== 'pattern') return;
    }
  }
  m.t += 1;
  if (m.t >= stepTicks(step, m.kind, m.map)) {
    m.t = 0;
    m.stepIndex += 1;
    if (m.stepIndex >= pattern.steps.length) {
      clearTricks(m);
      m.cooldowns[pattern.id] = pattern.cooldown;
      // 패턴 사이 숨 고르기(난이도 표 gap): 이 동안은 다음 패턴을 고르지 않는다
      const gap = tuningFor(m.kind, m.map).gap;
      if (gap > 0) m.cooldowns[GAP_KEY] = gap;
      m.mode = 'chase';
      m.pattern = null;
      m.stepIndex = 0;
    }
  }
}

/** 분신 하나의 자리와 조준(목표를 본다). 렌더도 같은 식으로 그린다 */
export function decoyAim(ctx: CombatCtx, m: Monster, d: { x: number; y: number }): { x: number; y: number; ax: number; ay: number } {
  const target = m.target ? ctx.players[m.target] : undefined;
  const v = target ? normalize(target.x - d.x, target.y - d.y) : null;
  return { x: d.x, y: d.y, ax: v?.x ?? m.ax, ay: v?.y ?? m.ay };
}

export function updateMonster(ctx: CombatCtx, m: Monster): void {
  const def = monsterDef(ctx, m.kind);
  // 패턴 밖(맞아서 끊김·쓰러짐)이면 분신·잠수를 걷는다
  if (m.mode !== 'pattern' && (m.decoys || m.hidden)) clearTricks(m);
  for (const k of Object.keys(m.cooldowns)) m.cooldowns[k] = Math.max(0, m.cooldowns[k]! - 1);
  if (m.knock.ticks > 0) {
    moveMonster(ctx, def, m, m.knock.vx, m.knock.vy);
    m.knock = { ...m.knock, ticks: m.knock.ticks - 1 };
  }
  const phase = def.phases[m.phase]!;
  const speedMul = phase.speedMul ?? 1;

  switch (m.mode) {
    case 'dead':
      delete m.lure;
      m.t += 1;
      return;
    case 'hurt':
    case 'stagger':
      m.t += 1;
      if (m.t >= (m.mode === 'hurt' ? def.hurtTicks : COUNTER.stagger)) {
        m.mode = 'chase';
        m.t = 0;
      }
      return;
    case 'pattern': {
      const pattern = currentPattern(def, m);
      if (!pattern) {
        m.mode = 'chase';
        m.pattern = null;
        return;
      }
      runPattern(ctx, def, m, pattern);
      return;
    }
    case 'idle': {
      m.target = nearestTarget(ctx, m, def.aggroRange);
      if (m.target) {
        m.mode = 'chase';
        m.t = 0;
        m.orbitDir = random(ctx) < 0.5 ? -1 : 1;
        const p = ctx.players[m.target]!;
        m.orbit = Math.atan2(m.y - p.y, m.x - p.x);
        return;
      }
      if (def.movement === 'orbit') {
        // 스폰 지점 주위를 천천히 맴돈다
        m.orbit += ORBIT_SPEED * 0.5 * m.orbitDir;
        const r = (def.orbitRadius ?? 2) * 0.5;
        moveToward(ctx, def, m, m.spawnX + Math.cos(m.orbit) * r, m.spawnY + Math.sin(m.orbit) * r, 0.4);
      }
      m.t += 1;
      return;
    }
    case 'return': {
      const d = moveToward(ctx, def, m, m.spawnX, m.spawnY, 1);
      if (d < 0.1) {
        m.mode = 'idle';
        m.t = 0;
        m.hp = maxHpFor(def, m.map);
        m.phase = 0;
      }
      return;
    }
    case 'chase': {
      const target = m.target ? ctx.players[m.target] : undefined;
      const fromSpawn = Math.hypot(m.x - m.spawnX, m.y - m.spawnY);
      if (!target || target.map !== m.map || ctx.combat.players[target.id]?.action.kind === 'down' || fromSpawn > def.leashRange || !willFight(ctx, m, target.id)) {
        m.mode = 'return';
        m.target = null;
        m.t = 0;
        return;
      }
      // 핀에게 끌려가는 중: 패턴을 쓰지 않고 그쪽으로 걷는다(주인공에게 빈틈)
      if (m.lure) {
        moveToward(ctx, def, m, m.lure.x, m.lure.y, speedMul);
        m.lure.ticks -= 1;
        if (m.lure.ticks <= 0) delete m.lure;
        m.t += 1;
        return;
      }
      const dist = Math.hypot(target.x - m.x, target.y - m.y);
      if (def.movement === 'flee' && fleeStep(ctx, def, m, target, dist, speedMul)) return;
      const chosen = pickPattern(ctx, phase.patterns, m, dist);
      if (chosen !== null) {
        const v = normalize(target.x - m.x, target.y - m.y) ?? { x: m.ax, y: m.ay };
        startPattern(m, chosen, v.x, v.y);
        runPattern(ctx, def, m, phase.patterns[chosen]!);
        return;
      }
      if (def.movement === 'orbit') {
        m.orbit += ORBIT_SPEED * m.orbitDir * speedMul;
        const r = def.orbitRadius ?? 2;
        moveToward(ctx, def, m, target.x + Math.cos(m.orbit) * r, target.y + Math.sin(m.orbit) * r, speedMul);
        // 몸은 목표를 본다
        const v = normalize(target.x - m.x, target.y - m.y);
        if (v) {
          m.ax = v.x;
          m.ay = v.y;
        }
      } else {
        // 가장 짧은 패턴 사거리 안쪽까지 다가간다
        const stop = Math.max(def.radius + PLAYER_RADIUS, Math.min(...phase.patterns.map((p) => p.maxRange)) * 0.8);
        if (dist > stop) moveToward(ctx, def, m, target.x, target.y, speedMul);
        else {
          const v = normalize(target.x - m.x, target.y - m.y);
          if (v) {
            m.ax = v.x;
            m.ay = v.y;
          }
        }
      }
      m.t += 1;
      return;
    }
  }
}
