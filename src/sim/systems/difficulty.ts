// 난이도 표(docs/COMBAT.md "난이도 곡선"). 순수 TS.
// 몬스터 패턴 모양은 src/content/monsters.json, 밸런스 배율은 여기 코드 표가 정한다:
//   최종 값 = monsters.json 기본값 × 지역 배율(REGION_DIFFICULTY) × 종류 배율(KIND_TUNING)
// 프롤로그(고향)는 쉽게, 뒤 마을로 갈수록 어렵게. 새 마을·새 몬스터는 표에 한 줄씩 더한다.
import type { GameContent } from '../content/types';
import type { Monster, MonsterDef, PatternStep } from './combatTypes';

export interface Tuning {
  /** 몬스터 최대 체력 배율 */
  hp: number;
  /** 몬스터가 주는 피해 배율 */
  damage: number;
  /** 예고(telegraph) 단계 길이 배율. 클수록 읽기 쉽다 */
  telegraph: number;
  /** 빈틈(recover) 단계 길이 배율. 클수록 때릴 틈이 길다 */
  recover: number;
  /** 패턴이 끝난 뒤 다음 패턴을 고르기까지 쉬는 틱(추적만 함) */
  gap: number;
}

export type RegionId = 'home' | 'ch1' | 'ch2' | 'ch3';

/** 🔶 지역(챕터)별 배율. home = 프롤로그 고향(쉽게) → 뒤로 갈수록 기본값 이상 */
export const REGION_DIFFICULTY: Readonly<Record<RegionId, Tuning>> = {
  home: { hp: 0.8, damage: 0.75, telegraph: 1.25, recover: 1.3, gap: 10 },
  ch1: { hp: 0.95, damage: 0.9, telegraph: 1.1, recover: 1.15, gap: 6 },
  ch2: { hp: 1, damage: 1, telegraph: 1, recover: 1, gap: 4 },
  ch3: { hp: 1.15, damage: 1.15, telegraph: 0.95, recover: 0.95, gap: 2 },
};

/** 맵 → 지역. 표에 없는 맵은 고향(지금 있는 맵은 모두 프롤로그) */
export const MAP_REGION: Readonly<Record<string, RegionId>> = {};
export const DEFAULT_REGION: RegionId = 'home';

/**
 * 🔶 종류별 추가 배율(지역 배율에 곱한다). 없는 칸은 1(gap은 0).
 * 어스름: 패턴만 알면 이기게 — 예고 더 길게·패턴 사이 빈틈↑(체력은 고향 배율만), 대신 한 방은 기본값 그대로(막무가내로는 지게).
 * 근거: tests/bossSim.test.ts 봇(실수 25%는 거의 다 이기고, 안 피하는 봇은 절반 이상 진다)
 */
export const KIND_TUNING: Readonly<Record<string, Partial<Tuning>>> = {
  dusk: { hp: 1.0, damage: 1.4, telegraph: 1.15, recover: 1.2, gap: 14 },
};

/** 플레이어가 받는 피해 배율(모든 지역 공통 기본 방어). 방어구가 생기면 여기에 곱한다 */
export const PLAYER_DAMAGE_TAKEN = 0.85;

export function regionOf(map: string): RegionId {
  return MAP_REGION[map] ?? DEFAULT_REGION;
}

/** 그 맵에 있는 그 종류 몬스터의 최종 배율 */
export function tuningFor(kind: string, map: string): Tuning {
  const r = REGION_DIFFICULTY[regionOf(map)];
  const k = KIND_TUNING[kind] ?? {};
  return {
    hp: r.hp * (k.hp ?? 1),
    damage: r.damage * (k.damage ?? 1),
    telegraph: r.telegraph * (k.telegraph ?? 1),
    recover: r.recover * (k.recover ?? 1),
    gap: r.gap + (k.gap ?? 0),
  };
}

/** 체력 999 같은 연습용(허수아비)은 배율을 받지 않는다 */
const fixedHp = (def: MonsterDef) => def.maxHp >= 999;

/** 최대 체력(배율 적용, 정수) */
export function maxHpFor(def: MonsterDef, map: string): number {
  if (fixedHp(def)) return def.maxHp;
  return Math.max(1, Math.round(def.maxHp * tuningFor(def.id, map).hp));
}

/** 몬스터 한 마리의 최대 체력. 정의가 없으면 0 */
export function monsterMaxHp(content: GameContent, m: Pick<Monster, 'kind' | 'map'>): number {
  const def = content.monsters?.[m.kind];
  return def ? maxHpFor(def, m.map) : 0;
}

/** 패턴 단계 길이(틱, 배율 적용). 공격 단계는 그대로(판정 길이는 바꾸지 않는다) */
export function stepTicks(step: PatternStep, kind: string, map: string): number {
  const t = tuningFor(kind, map);
  const mul = step.kind === 'telegraph' ? t.telegraph : step.kind === 'recover' ? t.recover : 1;
  return Math.max(1, Math.round(step.ticks * mul));
}

/** 몬스터 공격이 플레이어에게 주는 최종 피해(지역·종류 배율 × 플레이어 방어, 최소 1) */
export function damageToPlayer(base: number, kind: string, map: string): number {
  if (base <= 0) return 0;
  return Math.max(1, Math.round(base * tuningFor(kind, map).damage * PLAYER_DAMAGE_TAKEN));
}
