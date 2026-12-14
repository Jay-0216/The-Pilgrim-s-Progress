// 플레이어 전투 수치표(틱 = 1/20초, 거리 = 타일). 몬스터 수치는 src/content/monsters.json.
// 손맛 조정은 여기와 monsters.json만 고친다. 구현 수치 요약은 docs/COMBAT.md.
import type { Area } from './combatTypes';

/** 🔶 시작 체력 */
export const PLAYER_MAX_HP = 120;
/** 플레이어 몸 판정 반경(이동 충돌 박스와 같음) */
export const PLAYER_RADIUS = 0.3;

export interface SwingDef {
  /** 휘두르기 전(선딜) */
  startup: number;
  /** 판정이 켜진 틱 수 */
  active: number;
  /** 후딜(빈틈) */
  recovery: number;
  /** 후딜 몇 틱부터 다음 콤보로 끊을 수 있는지 */
  cancelAfter: number;
  hitbox: Area;
  damage: number;
  knockback: number;
  /** 선딜 동안 앞으로 내딛는 거리(타일/틱) */
  lunge: number;
  heavy: boolean;
}

/** 검 3단 콤보. 마지막 타는 강하지만 빈틈이 크다. 🔶 피해 12/12/30(완화 전 10/10/24) */
export const COMBO: readonly SwingDef[] = [
  { startup: 2, active: 2, recovery: 5, cancelAfter: 2, hitbox: { shape: 'circle', forward: 0.75, radius: 0.75 }, damage: 12, knockback: 0.25, lunge: 0.06, heavy: false },
  { startup: 2, active: 2, recovery: 5, cancelAfter: 2, hitbox: { shape: 'circle', forward: 0.75, radius: 0.75 }, damage: 12, knockback: 0.25, lunge: 0.06, heavy: false },
  { startup: 5, active: 3, recovery: 13, cancelAfter: 99, hitbox: { shape: 'circle', forward: 0.85, radius: 0.95 }, damage: 30, knockback: 0.9, lunge: 0.1, heavy: true },
];
/** 한 타가 끝난 뒤 다음 단계로 이어 갈 수 있는 시간 */
export const COMBO_WINDOW = 8;

export const ROLL = { ticks: 8, invuln: 5, speed: 0.3, cooldown: 16 } as const;

/** 돌진 베기: 파고들며 벤다. 맞히면 후딜이 짧고, 헛치면 길다 */
export const DASH = {
  startup: 3,
  active: 6,
  speed: 0.42,
  hitbox: { shape: 'circle', forward: 0.3, radius: 0.8 } as Area,
  damage: 32,
  knockback: 0.7,
  recoveryHit: 5,
  recoveryWhiff: 12,
  cooldown: 80,
} as const;

/**
 * 반격: 자세를 잡은 window 틱 안에 적 공격이 닿으면 막고 큰 피해 + 적 경직.
 * 아무것도 안 닿으면 whiff 틱 동안 빈틈.
 */
export const COUNTER = {
  window: 7,
  whiff: 10,
  strikeTicks: 10,
  damage: 50,
  stagger: 36,
  cooldown: 120,
} as const;

/**
 * 🔶 자동 조준(키보드): 바라보는 방향 기준 angle(도, 양쪽 합) 안, range 타일 안의 가장 가까운 적 쪽으로 방향을 돌린다.
 * 마우스 조준(커서 방향)에는 쓰지 않는다. 돌진 베기는 파고드는 거리만큼 더 멀리 본다
 */
export const AUTO_AIM = { angle: 140, range: { attack: 2.6, dash: 4.2 } } as const;

/**
 * 🔶 필수 싸움(engage.ts)의 자동 전투 모드: 필수 몬스터가 range 타일(보스는 aggroRange) 안이거나 나를 노리면 켜지고,
 * 끝난 뒤 calmTicks(5초)가 지나면 꺼진다. 직접 켠(고정) 전투 모드는 안 꺼진다. 야생 몬스터는 저절로 켜지 않는다.
 * 필수 싸움 중 직접 끄면 그때 주변에 있던 필수 몬스터가 다 물러나거나 quietTicks(20초)가 지날 때까지 저절로 안 켜진다(맞으면 켜짐)
 */
export const AUTO_BATTLE = { range: 5, calmTicks: 100, quietTicks: 400, holdRange: 16, wildRange: 4 } as const;
// wildRange: 필수가 아닌 야생 몬스터·지킴이 가까이(이 칸 안) 다가서면 직접 켜지 않아도 싸움이 켜진다(DECISIONS NC8).
// 흙길에서 이 범위 안에는 야생이 없다(ROAD_CLEAR 6칸 > 길 폭 걷는 땅 3칸 + wildRange 4칸 - 여유, tests/combatApproach.test.ts)

/** 피격: 경직·무적·넉백 */
export const HURT = { stun: 6, invuln: 16, knockTicks: 4 } as const;

/** 기절: 쓰러진 채 down 틱 → 다시 일어남 */
export const DOWN_TICKS = 40;
/** 기절하면 회복 아이템의 이 비율(내림)을 잃는다 */
export const FAINT_LOSS_RATIO = 0.1;
/** 기절하면 깨어나는 장소 이름(places). 맵에 없으면 쓰러진 자리에서 일어난다. 구간별 체크포인트는 스토리 설계 때 정한다 */
export const RESPAWN_PLACE = 'respawn';

// 음식 수치·규칙은 food.ts(인벤토리로 옮기기 쉽게 분리)
