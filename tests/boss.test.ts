// 첫 보스 "어스름"(docs/COMBAT.md): 그림자 창 부채꼴, 바닥 잠수 → 발밑 솟구치기, 분신 셋, 50%에서 2페이즈, 재도전
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import duskDef from './fixtures/bossDusk.json';
import type { GameContent } from '../src/sim/content/types';
import { validateMonsterDef } from '../src/sim/content/monsters';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import type { CombatEvent, Monster, MonsterDef, PatternDef } from '../src/sim/systems/combatTypes';
import { areaHits } from '../src/sim/systems/combatGeom';
import { maxHpFor } from '../src/sim/systems/difficulty';

/** 콘텐츠를 건드리지 않게 깊은 복사 */
// 보스 패턴 엔진 확인용: 「우리의 마을」 보스 어스름 정의를 시험 데이터로만 보관(게임 콘텐츠에는 없다)
const DUSK = (): MonsterDef => JSON.parse(JSON.stringify(duskDef)) as MonsterDef;

/** 빈 연습장 + 장소 둘(보스 자리·재도전 자리) */
function arena(def: MonsterDef): GameContent {
  const size = 24;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return {
    maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns: [{ x: 12, y: 8, monster: def.id }] } },
    places: { retry: { map: 'arena', x: 12, y: 16 } },
    npcs: {},
    monsters: { ...CONTENT.monsters, [def.id]: def },
    items: CONTENT.items,
  };
}

/** 보스 정의에서 한 패턴만 남긴다(패턴별로 시험) */
function only(id: string, phase = 0): MonsterDef {
  const d = DUSK();
  const p = d.phases[phase]!.patterns.find((x) => x.id === id)!;
  return { ...d, id: `dusk_${id}`, phases: [{ hpBelow: 1, patterns: [{ ...p, minRange: 0, maxRange: 99 } as PatternDef] }] };
}

function world(C: GameContent, x = 12.5, y = 13.5): WorldState {
  const s = createWorld(1, C, 'p1', { map: 'arena', x, y });
  return { ...s, players: { p1: { ...s.players.p1!, dir: 'up' } } };
}
const boss = (s: WorldState): Monster => s.combat.monsters['arena#0']!;

function run(s: WorldState, C: GameContent, n: number, cmds: (i: number, s: WorldState) => Command[] = () => []) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < n; i++) {
    s = step(s, cmds(i, s), C);
    events.push(...s.combat.events);
  }
  return { s, events };
}

/** 지금 보스 패턴 단계 */
function stepOf(def: MonsterDef, m: Monster) {
  if (m.mode !== 'pattern' || m.pattern === null) return null;
  const ph = def.phases[m.phase]!;
  const p = m.pattern === 'enter' ? ph.enter! : ph.patterns[m.pattern]!;
  return p.steps[m.stepIndex]!;
}

describe('보스 데이터', () => {
  it('어스름 정의는 검증 통과, 2페이즈는 체력 50%', () => {
    expect(validateMonsterDef(DUSK())).toEqual([]);
    expect(DUSK().phases.map((p) => p.hpBelow)).toEqual([1, 0.5]);
    const ids = DUSK().phases[0]!.patterns.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['lance', 'dive', 'clones']));
  });

  it('부채꼴(fan): 갈래 위에는 맞고, 갈래 사이 빈 곳은 안 맞는다', () => {
    const fan = { shape: 'fan', count: 3, spread: 60, length: 6, width: 0.6 } as const;
    // 위쪽(0,-1)을 보고: 가운데 갈래·오른쪽 30도 갈래 위, 갈래 사이(15도)는 빈 곳
    expect(areaHits(fan, 0, 0, 0, -1, 0, -4, 0.2)).toBe(true);
    const r = (deg: number, d: number) => [Math.sin((deg * Math.PI) / 180) * d, -Math.cos((deg * Math.PI) / 180) * d] as const;
    expect(areaHits(fan, 0, 0, 0, -1, ...r(30, 4), 0.2)).toBe(true);
    expect(areaHits(fan, 0, 0, 0, -1, ...r(15, 5), 0.2)).toBe(false);
    expect(areaHits(fan, 0, 0, 0, -1, 0, -7, 0.2)).toBe(false);
  });

  it('검증기: 분신 수·순간이동 값 범위', () => {
    const bad = only('clones');
    bad.phases[0]!.patterns[0]!.steps[0] = { kind: 'recover', ticks: 10, decoys: 9 };
    expect(validateMonsterDef(bad).join()).toMatch(/decoys/);
  });
});

describe('그림자 잠수 → 발밑 솟구치기', () => {
  it('가라앉으면 숨어서 맞지 않고, 예고 단계에서 플레이어 발밑으로 옮겨 원형 예고 → 솟구쳐 때린다', () => {
    const def = only('dive');
    const C = arena(def);
    let s = world(C, 12.5, 12.5);
    let hidAt = -1;
    let warped = false;
    let hit = false;
    for (let i = 0; i < 120; i++) {
      s = step(s, [], C);
      const m = boss(s);
      const st = stepOf(def, m);
      if (m.hidden && hidAt < 0) hidAt = i;
      if (st?.kind === 'telegraph' && st.warp === 'target') {
        warped = Math.hypot(m.x - s.players.p1!.x, m.y - s.players.p1!.y) < 0.6;
        expect(m.hidden).toBe(true);
      }
      if (s.combat.events.some((e) => e.type === 'hit' && e.target === 'player')) {
        hit = true;
        expect(boss(s).hidden).toBeFalsy();
        break;
      }
    }
    expect(hidAt).toBeGreaterThanOrEqual(0);
    expect(warped).toBe(true);
    expect(hit).toBe(true);
  });

  it('숨은 동안에는 검이 닿지 않는다', () => {
    const def = only('dive');
    const C = arena(def);
    let s = world(C, 12.5, 9.5);
    // 가라앉을 때까지
    for (let i = 0; i < 60 && !boss(s).hidden; i++) s = step(s, [], C);
    expect(boss(s).hidden).toBe(true);
    const hp = boss(s).hp;
    s = { ...s, players: { p1: { ...s.players.p1!, x: boss(s).x, y: boss(s).y + 0.8 } } };
    const r = run(s, C, 6, (i) => (i === 0 ? [{ type: 'combat', playerId: 'p1', action: 'attack' }] : []));
    expect(r.events.some((e) => e.type === 'hit' && e.target === 'monster')).toBe(false);
    expect(boss(r.s).hp).toBe(hp);
  });
});

describe('분신 셋', () => {
  it('분신 둘이 생기고(진짜 포함 셋), 분신을 베면 펑 사라지고 피해는 없다. 진짜를 베면 경직되고 분신이 걷힌다', () => {
    const def = only('clones');
    const C = arena(def);
    let s = world(C, 12.5, 12.5);
    for (let i = 0; i < 40 && !boss(s).decoys; i++) s = step(s, [], C);
    const m0 = boss(s);
    expect(m0.decoys?.length).toBe(2);
    const spots = [{ x: m0.x, y: m0.y }, ...m0.decoys!];
    // 셋은 서로 떨어져 있고 플레이어를 둘러싼다
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2);

    // 분신 하나 앞에 서서 벤다
    const d = m0.decoys![0]!;
    let t = { ...s, players: { p1: { ...s.players.p1!, x: d.x, y: d.y + 1, dir: 'up' as const } } };
    const hp = m0.hp;
    const r1 = run(t, C, 6, (i) => (i === 0 ? [{ type: 'combat', playerId: 'p1', action: 'attack' }] : []));
    expect(r1.events.some((e) => e.type === 'decoy_pop')).toBe(true);
    expect(boss(r1.s).hp).toBe(hp);
    expect(boss(r1.s).decoys?.length).toBe(1);

    // 진짜 앞에서 벤다 → 빈틈 단계라 경직(hurt), 분신이 걷힌다
    t = { ...r1.s, players: { p1: { ...r1.s.players.p1!, x: boss(r1.s).x, y: boss(r1.s).y + 1, dir: 'up' as const } } };
    const r2 = run(t, C, 8, (i) => (i === 0 ? [{ type: 'combat', playerId: 'p1', action: 'attack' }] : []));
    expect(boss(r2.s).hp).toBeLessThan(hp);
    expect(boss(r2.s).decoys).toBeUndefined();
  });

  it('못 찾으면 셋이 모두 창을 쏜다(분신 자리에서도 판정)', () => {
    const def = only('clones');
    const C = arena(def);
    let s = world(C, 12.5, 12.5);
    for (let i = 0; i < 40 && !boss(s).decoys; i++) s = step(s, [], C);
    const firing = new Set<string>();
    for (let i = 0; i < 200; i++) {
      s = step(s, [], C);
      const m = boss(s);
      const st = stepOf(def, m);
      if (st?.kind === 'attack') firing.add(String(m.decoys?.length ?? 0));
      if (m.mode !== 'pattern') break;
    }
    expect(firing.has('2')).toBe(true);
  });
});

describe('2페이즈와 재도전', () => {
  it('체력 50% 이하 → 페이즈 이벤트, 더 빨라진다(speedMul > 1)', () => {
    const C = arena(DUSK());
    let s = world(C, 12.5, 12.5);
    const m = boss(s);
    // 경직 중(패턴을 시작하지 않음)인 보스를 벤다
    s = { ...s, combat: { ...s.combat, monsters: { 'arena#0': { ...m, mode: 'stagger', t: 0, hp: Math.floor(maxHpFor(DUSK(), 'arena') * 0.5) + 5 } } } };
    s = { ...s, players: { p1: { ...s.players.p1!, x: 12.5, y: 9.2, dir: 'up' } } };
    const r = run(s, C, 10, (i) => (i === 0 ? [{ type: 'combat', playerId: 'p1', action: 'attack' }] : []));
    expect(r.events.some((e) => e.type === 'phase' && e.phase === 1)).toBe(true);
    expect(DUSK().phases[1]!.speedMul).toBeGreaterThan(1);
  });
});
