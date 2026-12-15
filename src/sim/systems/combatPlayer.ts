// 플레이어 전투 동작: 명령 받기(콤보·구르기·돌진 베기·반격·음식)와 틱 진행.
import { AUTO_AIM, AUTO_BATTLE, COMBO, COMBO_WINDOW, COUNTER, DASH, HURT, PLAYER_MAX_HP, ROLL, type SwingDef } from './combatData';
import { EAT_TICKS, foodHeal, nextFood, takeOne } from './food';
import { hitMonster, type CombatCtx } from './combatDamage';
import { isForcedFight } from './engage';
import { areaHits, dirVec, normalize, slide, vecDir } from './combatGeom';
import type { Area, CombatAction, Monster, PlayerAction, PlayerCombat } from './combatTypes';
import type { Player } from '../core/types';
import type { DenSpot } from '../content/types';
import { relicsOf } from './relics';

export function idleAction(ax = 0, ay = 1): PlayerAction {
  return { kind: 'idle', t: 0, combo: 0, ax, ay, hits: [], buffered: false, flag: false };
}

export function createPlayerCombat(map: string): PlayerCombat {
  return {
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    action: idleAction(),
    invuln: 0,
    cooldowns: { roll: 0, dash: 0, counter: 0 },
    comboWindow: 0,
    nextCombo: 1,
    knock: { vx: 0, vy: 0, ticks: 0 },
    unlocked: { dash: false, counter: false },
    lastMap: map,
    battle: false,
    pinned: false,
    calm: 0,
    quiet: 0,
    quietFoes: [],
  };
}

/** 걷기 입력을 받아도 되는지(동작·넉백 중이 아님) */
export function canWalk(pc: PlayerCombat | undefined): boolean {
  return !pc || (pc.action.kind === 'idle' && pc.knock.ticks === 0);
}

const swingTotal = (s: SwingDef) => s.startup + s.active + s.recovery;

/** 1·2타 후딜 중에는 구르기·기술로 끊을 수 있다(3타는 못 끊음 = 큰 빈틈) */
function inCancelableRecovery(a: PlayerAction): boolean {
  if (a.kind !== 'attack' || a.combo >= 3) return false;
  const s = COMBO[a.combo - 1]!;
  return a.t >= s.startup + s.active;
}

/**
 * 자동 조준(키보드): facing에서 AUTO_AIM.angle 안, range 안의 가장 가까운 적(분신 자리 포함) 쪽 방향.
 * 없으면 facing 그대로. 숨은(잠수) 적과 쓰러진 적은 보지 않는다
 */
export function autoAim(ctx: CombatCtx, p: Player, facing: { x: number; y: number }, range: number): { x: number; y: number } {
  const cosHalf = Math.cos(((AUTO_AIM.angle / 2) * Math.PI) / 180);
  let best: { x: number; y: number } | null = null;
  let bestDist = range;
  for (const m of Object.values(ctx.combat.monsters)) {
    if (m.map !== p.map || m.mode === 'dead' || m.hidden) continue;
    const r = ctx.content.monsters?.[m.kind]?.radius ?? 0.4;
    for (const spot of [{ x: m.x, y: m.y }, ...(m.decoys ?? [])]) {
      const dx = spot.x - p.x;
      const dy = spot.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d === 0 || d - r > bestDist) continue;
      const v = { x: dx / d, y: dy / d };
      if (v.x * facing.x + v.y * facing.y < cosHalf) continue;
      best = v;
      bestDist = d - r;
    }
  }
  return best ?? facing;
}

export interface CombatInput {
  action: CombatAction;
  aim?: { x: number; y: number };
  move: { dx: number; dy: number };
}

/** 이 몬스터가 지금 나를 노리는 중인가 */
function targets(m: Monster, p: Player): boolean {
  return m.map === p.map && m.target === p.id && (m.mode === 'chase' || m.mode === 'pattern' || m.mode === 'hurt' || m.mode === 'stagger');
}

/** 필수 싸움(engage.ts)이 시작됐나: 나를 노리거나, 살아 있는 채 그 몬스터의 눈에 들 거리(보스는 aggroRange) */
function startsFight(ctx: CombatCtx, m: Monster, p: Player): boolean {
  if (m.map !== p.map || m.mode === 'dead' || !isForcedFight(ctx.content, m)) return false;
  const range = Math.max(AUTO_BATTLE.range, ctx.content.monsters?.[m.kind]?.boss ? (ctx.content.monsters[m.kind]!.aggroRange) : 0);
  return targets(m, p) || Math.hypot(m.x - p.x, m.y - p.y) <= range;
}

/** 사냥터(map.dens) 안에 있나: 칸 중심 기준 반지름 r(+margin) 안. 맵 칸 좌표는 정수, 캐릭터·몬스터 좌표는 칸 중심(+0.5) */
const inDen = (d: DenSpot, x: number, y: number, margin = 0) => Math.hypot(x - 0.5 - d.cx, y - 0.5 - d.cy) <= d.r + margin;

/** 사냥터 싸움: 내가 빈터 안에 있고, 같은 빈터 안(가장자리 한 칸 여유)에 살아 있는 몬스터. 빈터를 벗어나거나 다 잡으면 끝난다(DECISIONS NC7) */
function startsDenFight(ctx: CombatCtx, m: Monster, p: Player): boolean {
  if (m.map !== p.map || m.mode === 'dead') return false;
  return (ctx.content.maps[p.map]?.dens ?? []).some((d) => inDen(d, p.x, p.y) && inDen(d, m.x, m.y, 1));
}

/**
 * 다가가기 싸움(NC8): 필수 싸움이 아닌 야생 몬스터·지킴이 wildRange 칸 안에 다가서면 직접 켜지 않아도 싸움이 켜진다.
 * 덤빌 마음이 없는 몬스터(aggroRange 0, 허수아비 등)는 제외. 흙길 6칸 안엔 야생이 없어 길만 걸으면 안 켜진다
 */
function startsNearFight(ctx: CombatCtx, m: Monster, p: Player): boolean {
  if (m.map !== p.map || m.mode === 'dead') return false;
  const def = ctx.content.monsters?.[m.kind];
  if (!def || def.aggroRange <= 0) return false;
  return Math.hypot(m.x - p.x, m.y - p.y) <= AUTO_BATTLE.wildRange;
}

/** 지금 주변의 필수 싸움·사냥터 싸움·다가가기 싸움(잠수해 숨은 몬스터는 새로 켜는 데는 치지 않는다) */
const threats = (ctx: CombatCtx, p: Player) => Object.values(ctx.combat.monsters).filter((m) => !m.hidden && (startsFight(ctx, m, p) || startsDenFight(ctx, m, p) || startsNearFight(ctx, m, p)));

/**
 * 전투하기 모드(결정적). 저절로 켜지는 건 필수 싸움뿐이고, 싸움이 끝나 잠잠해진 지 calmTicks 지나 동작이 끝나면 끈다.
 * 직접 켠(고정) 모드는 안 끈다. 필수 싸움 중 직접 끄면(quiet) 잠시 다시 켜지 않는다. 컷신·대화 중엔 step이 전투를 안 부른다
 */
export function updateAutoStance(ctx: CombatCtx, playerId: string): void {
  const pc = ctx.combat.players[playerId];
  const p = ctx.players[playerId];
  if (!pc || !p) return;
  if (pc.quiet > 0) {
    pc.quiet -= 1;
    const stillThere = pc.quietFoes.some((id) => {
      const m = ctx.combat.monsters[id];
      return !!m && (startsFight(ctx, m, p) || startsDenFight(ctx, m, p) || startsNearFight(ctx, m, p) || targets(m, p));
    });
    if (pc.quiet > 0 && stillThere) return;
    pc.quiet = 0;
    pc.quietFoes = [];
  }
  if (threats(ctx, p).length > 0 || pc.action.kind === 'down') {
    pc.calm = 0;
    if (!pc.battle) {
      pc.battle = true;
      // 머리 위 글자: 필수 싸움이면 「전투 시작!」, 사냥터 안이면 「사냥터!」, 그냥 가까이 다가선 거면 「전투 시작!」
      const mons = Object.values(ctx.combat.monsters).filter((m) => !m.hidden);
      const den = !mons.some((m) => startsFight(ctx, m, p)) && mons.some((m) => startsDenFight(ctx, m, p));
      ctx.events.push({ type: 'stance', playerId, on: true, auto: true, ...(den && pc.action.kind !== 'down' ? { den: true } : {}) });
    }
    return;
  }
  if (!pc.battle || pc.pinned) return;
  // 고른 싸움(습격 덤불 등)은 나를 노리는 적이 남아 있는 동안 유지
  // (멀리 벗어나 더는 닿지 못하는 적은 치지 않는다: 사냥터를 떠나면 꺼진다)
  if (Object.values(ctx.combat.monsters).some((m) => targets(m, p) && Math.hypot(m.x - p.x, m.y - p.y) <= AUTO_BATTLE.holdRange)) {
    pc.calm = 0;
    return;
  }
  pc.calm += 1;
  if (pc.calm >= AUTO_BATTLE.calmTicks && pc.action.kind === 'idle') {
    pc.battle = false;
    pc.calm = 0;
    ctx.events.push({ type: 'stance', playerId, on: false, auto: true });
  }
}

/** 전투하기 키: 켜져 있으면(자동이든 직접이든) 끄고 자동 켜짐을 잠시 멈춘다. 꺼져 있으면 직접 켠다(고정) */
function toggleStance(ctx: CombatCtx, playerId: string): void {
  const pc = ctx.combat.players[playerId]!;
  const on = !pc.battle;
  // 끄는 순간 이미 나를 노려 오던 놈도 포함: 안 그러면 물러나다 말고 4칸 안에 들어서는 순간 다시 켜진다
  const me = ctx.players[playerId]!;
  const foes = on ? [] : Object.values(ctx.combat.monsters).filter((m) => !m.hidden && (threats(ctx, me).includes(m) || targets(m, me))).map((m) => m.id);
  Object.assign(pc, { battle: on, pinned: on, calm: 0, quiet: foes.length > 0 ? AUTO_BATTLE.quietTicks : 0, quietFoes: foes });
  ctx.events.push({ type: 'stance', playerId, on, auto: false, ...(foes.length > 0 ? { quiet: true } : {}) });
}

/** 이번 틱의 전투 명령 적용 */
export function applyPlayerInput(ctx: CombatCtx, playerId: string, input: CombatInput): void {
  const pc = ctx.combat.players[playerId];
  const p = ctx.players[playerId];
  if (!pc || !p) return;
  const a = pc.action;
  const free = a.kind === 'idle' && pc.knock.ticks === 0;
  const deny = (reason: 'locked' | 'cooldown' | 'no_food' | 'full_hp' | 'life_mode' | 'burden') => void ctx.events.push({ type: 'denied', playerId, reason });

  // 방향: 마우스 조준(커서 방향) > 이동 입력(구르기만) > 바라보는 방향(+자동 조준)
  const mouseDir = () => (input.aim ? normalize(input.aim.x - p.x, input.aim.y - p.y) : null);
  const aimDir = (range: number) => mouseDir() ?? autoAim(ctx, p, dirVec(p.dir), range);
  const start = (kind: PlayerAction['kind'], dir: { x: number; y: number }, combo = 0) => {
    pc.action = { kind, t: 0, combo, ax: dir.x, ay: dir.y, hits: [], buffered: false, flag: false };
    ctx.players[playerId] = { ...p, dir: vecDir(dir.x, dir.y, p.dir), moving: false };
  };

  // 전투하기 켜고 끄기(동작 중에도 누를 수 있다)
  if (input.action === 'stance') return toggleStance(ctx, playerId);
  // 생활 모드: 공격 계열은 나가지 않는다(구르기·먹기는 그대로)
  if (!pc.battle && (input.action === 'attack' || input.action === 'dash' || input.action === 'counter')) return deny('life_mode');

  switch (input.action) {
    case 'attack':
      if (a.kind === 'attack') {
        if (a.combo < 3) {
          const m = mouseDir();
          pc.action = m ? { ...a, buffered: true, bx: m.x, by: m.y } : { ...a, buffered: true };
        }
      } else if (free) start('attack', aimDir(AUTO_AIM.range.attack), pc.comboWindow > 0 ? pc.nextCombo : 1);
      return;
    case 'roll': {
      if (!free && !inCancelableRecovery(a)) return;
      if (relicsOf(ctx.inventories[playerId], ctx.content).noRoll) return deny('burden');
      if (pc.cooldowns.roll > 0) return deny('cooldown');
      const dir = normalize(input.move.dx, input.move.dy) ?? dirVec(p.dir);
      start('roll', dir);
      pc.invuln = Math.max(pc.invuln, ROLL.invuln);
      pc.cooldowns.roll = ROLL.cooldown;
      pc.comboWindow = 0;
      return;
    }
    case 'dash':
    case 'counter': {
      const skill = input.action;
      if (!free && !inCancelableRecovery(a)) return;
      if (!pc.unlocked[skill]) return deny('locked');
      if (pc.cooldowns[skill] > 0) return deny('cooldown');
      start(skill, aimDir(skill === 'dash' ? AUTO_AIM.range.dash : AUTO_AIM.range.attack));
      pc.cooldowns[skill] = skill === 'dash' ? DASH.cooldown : COUNTER.cooldown;
      pc.comboWindow = 0;
      return;
    }
    case 'eat':
      if (!free) return;
      if (!nextFood(ctx.inventories[playerId], ctx.content)) return deny('no_food');
      if (pc.hp >= pc.maxHp) return deny('full_hp');
      start('eat', dirVec(p.dir));
      return;
  }
}

/** 판정 영역 안의 같은 맵 몬스터를 한 번씩 맞힌다. 맞힌 수 반환 */
function strike(ctx: CombatCtx, playerId: string, area: Area, damage: number, knockback: number, heavy: boolean): number {
  const pc = ctx.combat.players[playerId]!;
  const p = ctx.players[playerId]!;
  const a = pc.action;
  let count = 0;
  for (const m of Object.values(ctx.combat.monsters)) {
    if (m.map !== p.map || m.mode === 'dead' || m.hidden || a.hits.includes(m.id)) continue;
    const r = ctx.content.monsters?.[m.kind]?.radius ?? 0.4;
    // 분신: 베면 펑 사라진다(피해 없음). 이번 휘두르기에 하나만
    const decoy = m.decoys?.findIndex((d) => areaHits(area, p.x, p.y, a.ax, a.ay, d.x, d.y, r)) ?? -1;
    if (decoy >= 0) {
      const d = m.decoys!.splice(decoy, 1)[0]!;
      if (m.decoys!.length === 0) delete m.decoys;
      ctx.events.push({ type: 'decoy_pop', monsterId: m.id, x: d.x, y: d.y });
      count++;
      continue;
    }
    if (!areaHits(area, p.x, p.y, a.ax, a.ay, m.x, m.y, r)) continue;
    a.hits.push(m.id);
    hitMonster(ctx, m, Math.max(1, Math.round(damage * (ctx.atkMul ?? 1) * relicsOf(ctx.inventories[playerId], ctx.content).attack)), a.ax, a.ay, knockback, heavy);
    count++;
  }
  return count;
}

function move(ctx: CombatCtx, playerId: string, vx: number, vy: number): void {
  const p = ctx.players[playerId]!;
  const map = ctx.content.maps[p.map];
  if (!map) return;
  const to = slide(map.tiles, p.x, p.y, vx, vy, 'body');
  ctx.players[playerId] = { ...p, ...to };
}

/** 동작 한 틱 진행. 끝나면 idle로 */
export function advancePlayer(ctx: CombatCtx, playerId: string): void {
  const pc = ctx.combat.players[playerId];
  if (!pc || !ctx.players[playerId]) return;
  pc.cooldowns = {
    roll: Math.max(0, pc.cooldowns.roll - 1),
    dash: Math.max(0, pc.cooldowns.dash - 1),
    counter: Math.max(0, pc.cooldowns.counter - 1),
  };
  if (pc.invuln > 0) pc.invuln -= 1;
  if (pc.action.kind === 'idle' && pc.comboWindow > 0) pc.comboWindow -= 1;
  if (pc.knock.ticks > 0) {
    move(ctx, playerId, pc.knock.vx, pc.knock.vy);
    pc.knock = { ...pc.knock, ticks: pc.knock.ticks - 1 };
  }

  const a = pc.action;
  const t = a.t;
  const toIdle = () => {
    pc.action = idleAction(a.ax, a.ay);
  };
  switch (a.kind) {
    case 'idle':
      return;
    case 'attack': {
      const s = COMBO[a.combo - 1]!;
      if (t < s.startup) move(ctx, playerId, a.ax * s.lunge, a.ay * s.lunge);
      if (t === s.startup) ctx.events.push({ type: 'swing', playerId, combo: a.combo });
      if (t >= s.startup && t < s.startup + s.active) strike(ctx, playerId, s.hitbox, s.damage, s.knockback, s.heavy);
      const next = a.combo < 3 ? a.combo + 1 : 1;
      if (a.buffered && a.combo < 3 && t >= s.startup + s.active + s.cancelAfter) {
        // 다음 타: 마우스로 눌렀으면 그때 커서 방향, 아니면 지금 바라보는 방향(이동 키로 돌린 방향)+자동 조준
        const me = ctx.players[playerId]!;
        const d = a.bx !== undefined && a.by !== undefined ? { x: a.bx, y: a.by } : autoAim(ctx, me, dirVec(me.dir), AUTO_AIM.range.attack);
        pc.action = { kind: 'attack', t: 0, combo: next, ax: d.x, ay: d.y, hits: [], buffered: false, flag: false };
        ctx.players[playerId] = { ...me, dir: vecDir(d.x, d.y, me.dir) };
        // 다음 타의 첫 틱(앞으로 내딛기)을 이번 틱에 바로 시작하지 않는다: 한 틱 쉬어 리듬을 만든다
        return;
      }
      if (t + 1 >= swingTotal(s)) {
        toIdle();
        pc.comboWindow = COMBO_WINDOW;
        pc.nextCombo = next;
        return;
      }
      break;
    }
    case 'roll':
      move(ctx, playerId, a.ax * ROLL.speed * (ctx.rollMul ?? 1), a.ay * ROLL.speed * (ctx.rollMul ?? 1));
      if (t + 1 >= ROLL.ticks) return toIdle();
      break;
    case 'dash': {
      const activeEnd = DASH.startup + DASH.active;
      if (t >= DASH.startup && t < activeEnd) {
        move(ctx, playerId, a.ax * DASH.speed, a.ay * DASH.speed);
        if (strike(ctx, playerId, DASH.hitbox, DASH.damage, DASH.knockback, true) > 0) pc.action = { ...pc.action, flag: true };
      }
      if (t === activeEnd && !pc.action.flag) ctx.events.push({ type: 'whiff', playerId, action: 'dash' });
      if (t + 1 >= activeEnd + (pc.action.flag ? DASH.recoveryHit : DASH.recoveryWhiff)) return toIdle();
      break;
    }
    case 'counter':
      if (t === COUNTER.window) ctx.events.push({ type: 'whiff', playerId, action: 'counter' });
      if (t + 1 >= COUNTER.window + COUNTER.whiff) return toIdle();
      break;
    case 'counter_strike':
      if (t + 1 >= COUNTER.strikeTicks) return toIdle();
      break;
    case 'eat':
      if (t + 1 >= EAT_TICKS) {
        // 다 먹은 순간 가방에서 다시 고른다(먹는 도중 가방이 바뀌었을 수 있음)
        const inv = ctx.inventories[playerId];
        const itemId = nextFood(inv, ctx.content);
        if (inv && itemId) {
          const heal = Math.min(foodHeal(ctx.content, itemId), pc.maxHp - pc.hp);
          pc.hp += heal;
          ctx.inventories[playerId] = takeOne(inv, itemId);
          ctx.events.push({ type: 'eat', playerId, heal, itemId });
        }
        return toIdle();
      }
      break;
    case 'hurt':
      if (t + 1 >= HURT.stun) return toIdle();
      break;
    case 'down':
      break; // 기상은 combat.ts가 처리
  }
  pc.action = { ...pc.action, t: t + 1 };
}
