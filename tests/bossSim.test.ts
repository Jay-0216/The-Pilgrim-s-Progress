// 보스 자동 전투 시뮬(docs/COMBAT.md "난이도 곡선"): 기본 플레이(베기·구르기·음식)만으로 어스름을 이길 수 있는지.
// 봇 규칙 = 사람이 패턴을 익혔을 때 하는 것: 바닥 예고가 내 자리를 덮으면 끝나기 직전에 구른다, 아니면 다가가 벤다,
// 체력이 낮고 보스가 쉬는 틈이면 H로 먹는다. 분신은 진짜(그림자 단서)를 노린다. 돌진 베기·반격은 쓰지 않는다.
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import duskDef from './fixtures/bossDusk.json';
import type { GameContent } from '../src/sim/content/types';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, WorldState } from '../src/sim/core/types';
import { currentPattern } from '../src/sim/systems/combatDamage';
import { areaHits, normalize } from '../src/sim/systems/combatGeom';
import { decoyAim } from '../src/sim/systems/combatMonsters';
import type { Monster, MonsterDef } from '../src/sim/systems/combatTypes';
import { stepTicks } from '../src/sim/systems/difficulty';

// 보스 패턴 엔진 확인용: 「우리의 마을」 보스 어스름 정의를 시험 데이터로만 보관(게임 콘텐츠에는 없다)
const DUSK = (): MonsterDef => JSON.parse(JSON.stringify(duskDef)) as MonsterDef;

/** 광장 크기쯤의 빈 연습장 */
function arena(def: MonsterDef): GameContent {
  const size = 26;
  const blocked = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => x === 0 || y === 0 || x === size - 1 || y === size - 1));
  return {
    maps: { arena: { tiles: { width: size, height: size, blocked }, warps: [], spawns: [{ x: 13, y: 9, monster: def.id }] } },
    places: {},
    npcs: {},
    monsters: { ...CONTENT.monsters, [def.id]: def },
    items: CONTENT.items,
  };
}

const P = 'p1';
const boss = (s: WorldState): Monster => s.combat.monsters['arena#0']!;

/** 보스(또는 분신)의 지금 위험 영역이 (x, y)를 덮는지. 남은 틱도 돌려준다 */
function danger(C: GameContent, s: WorldState, x: number, y: number): { left: number } | null {
  const m = boss(s);
  const def = C.monsters![m.kind]!;
  if (m.mode !== 'pattern') return null;
  const st = currentPattern(def, m)?.steps[m.stepIndex];
  if (!st) return null;
  const area = st.kind === 'telegraph' ? st.area : st.kind === 'attack' ? st.hitbox : undefined;
  if (!area) return null;
  const ctx = { players: s.players } as Parameters<typeof decoyAim>[0];
  const origins = [{ x: m.x, y: m.y, ax: m.ax, ay: m.ay }, ...(m.decoys ?? []).map((d) => decoyAim(ctx, m, d))];
  // 넉넉히(몸 반경 + 여유 0.25) 본다
  if (!origins.some((o) => areaHits(area, o.x, o.y, o.ax, o.ay, x, y, 0.55))) return null;
  return { left: st.kind === 'attack' ? 0 : stepTicks(st, m.kind, m.map) - m.t };
}

interface BotResult {
  won: boolean;
  ticks: number;
  hp: number;
  downs: number;
}

/**
 * 봇 한 판. dodge=false면 구르기를 안 하는 "막무가내" 봇.
 * miss: 사람처럼 예고 몇 번에 한 번은 못 보고 맞는 비율(예고 단계마다 굴림, 결정적 LCG)
 */
export function fight(seed: number, dodge = true, miss = 0.25, maxTicks = 20 * 60 * 4): BotResult {
  const C = arena(DUSK());
  let s = createWorld(seed, C, P, { map: 'arena', x: 13.5, y: 15.5 });
  s = { ...s, players: { [P]: { ...s.players[P]!, dir: 'up' } } };
  let downs = 0;
  let r = seed * 7919 + 17;
  const rand = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  let seen = '';
  let ignoring = false;
  for (let i = 0; i < maxTicks; i++) {
    const m = boss(s);
    // 새 예고 단계마다 이번엔 놓칠지 정한다
    const key = m.mode === 'pattern' ? `${m.pattern}:${m.stepIndex}:${m.phase}` : '';
    if (key !== seen) {
      seen = key;
      ignoring = rand() < miss;
    }
    if (m.mode === 'dead') return { won: true, ticks: i, hp: s.combat.players[P]!.hp, downs };
    const pc = s.combat.players[P]!;
    const p = s.players[P]!;
    if (pc.action.kind === 'down') {
      downs++;
      return { won: false, ticks: i, hp: 0, downs };
    }
    const cmds: Command[] = [];
    // 반응 시간: 예고가 뜨고 0.3초는 지나야 알아챈다
    const d = dodge && !ignoring && !(m.mode === 'pattern' && m.t < 6 && m.stepIndex === 0) ? danger(C, s, p.x, p.y) : null;
    const v = normalize(m.x - p.x, m.y - p.y) ?? { x: 0, y: -1 };
    const dist = Math.hypot(m.x - p.x, m.y - p.y);
    if (d && d.left <= 3 && pc.cooldowns.roll === 0) {
      // 옆으로(보스 방향에 수직) 구른다. 벽 쪽이면 반대로
      const side = (i >> 4) % 2 === 0 ? 1 : -1;
      let rx = -v.y * side;
      let ry = v.x * side;
      if (p.x + rx * 3 < 1.5 || p.x + rx * 3 > 24.5 || p.y + ry * 3 < 1.5 || p.y + ry * 3 > 24.5) {
        rx = -rx;
        ry = -ry;
      }
      cmds.push({ type: 'move', playerId: P, dx: Math.sign(rx) * (Math.abs(rx) > 0.38 ? 1 : 0), dy: Math.sign(ry) * (Math.abs(ry) > 0.38 ? 1 : 0) });
      cmds.push({ type: 'combat', playerId: P, action: 'roll' });
    } else if (d && dodge) {
      // 예고 안: 끝나기 직전까지 기다리며 바깥쪽으로 걷는다
      cmds.push({ type: 'move', playerId: P, dx: -Math.sign(v.y) || 1, dy: Math.sign(v.x) });
    } else if (pc.hp < pc.maxHp * 0.45 && (m.mode === 'chase' || m.mode === 'stagger' || m.mode === 'hurt') && dist > 2.5) {
      cmds.push({ type: 'combat', playerId: P, action: 'eat' });
    } else if (m.hidden) {
      // 잠수 중: 제자리(예고 원이 뜨면 위에서 구른다)
    } else if (dist > 1.3) {
      cmds.push({ type: 'move', playerId: P, dx: Math.abs(v.x) > 0.38 ? Math.sign(v.x) : 0, dy: Math.abs(v.y) > 0.38 ? Math.sign(v.y) : 0 });
    } else {
      cmds.push({ type: 'combat', playerId: P, action: 'attack' });
    }
    s = step(s, cmds, C);
  }
  return { won: false, ticks: maxTicks, hp: s.combat.players[P]!.hp, downs };
}

describe('어스름 자동 전투(기본 플레이로 이길 수 있는가)', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const results = seeds.map((seed) => fight(seed));

  it('패턴을 읽는 봇(베기·구르기·음식, 예고 4번에 1번은 놓침)은 거의 다 이긴다', () => {
    const wins = results.filter((r) => r.won).length;
    expect(wins, JSON.stringify(results)).toBeGreaterThanOrEqual(9);
  });

  it('이긴 판은 1분 안팎(지루하게 길지 않다)', () => {
    for (const r of results.filter((x) => x.won)) expect(r.ticks).toBeLessThan(20 * 90);
  });

  it('피하지 않는 막무가내 봇은 절반 넘게 진다(패턴을 알아야 이긴다)', () => {
    const blind = seeds.map((seed) => fight(seed, false));
    const wins = blind.filter((r) => r.won).length;
    expect(wins, JSON.stringify(blind)).toBeLessThanOrEqual(5);
  });
});
