// 전투 상태·데이터 타입. 상태는 JSON 직렬화 가능해야 한다(저장 검증기: src/save/validate.ts).
// 시간 단위는 모두 틱(20Hz), 거리는 타일. 음식은 전투 상태에 없고 가방에 있다(src/sim/systems/food.ts).
import type { ItemStack } from '../core/types';

/** 판정 영역. 방향(aim)을 기준으로 놓인다 */
export type Area =
  /** 몸 앞 forward 타일 지점의 원 */
  | { shape: 'circle'; forward: number; radius: number }
  /** 몸에서 aim 방향으로 뻗은 직사각형(돌진 경로 예고 등) */
  | { shape: 'line'; length: number; width: number }
  /** 몸을 꼭짓점으로 한 부채꼴(angle = 전체 각도, 도) */
  | { shape: 'cone'; radius: number; angle: number }
  /** 몸에서 부채꼴로 퍼지는 직선 count갈래(spread = 양끝 갈래 사이 전체 각도, 도). 보스 그림자 창 */
  | { shape: 'fan'; count: number; spread: number; length: number; width: number };

/** 몬스터 패턴 한 단계: 예고 → 공격 → 빈틈 */
export interface PatternStep {
  kind: 'telegraph' | 'attack' | 'recover';
  ticks: number;
  /** 예고: 바닥에 그릴 위험 영역 */
  area?: Area;
  /** 공격: 이 단계 동안 켜지는 판정(단계마다 대상별 1회만 맞힘) */
  hitbox?: Area;
  damage?: number;
  knockback?: number;
  /** 이 단계 동안 aim 방향으로 이동(타일/초) */
  move?: number;
  /** 단계 시작 때 목표를 다시 조준 */
  reaim?: boolean;
  /** 이 단계 동안 바닥에 잠수(숨음): 보이지 않고 맞지 않는다 */
  vanish?: boolean;
  /** 단계 시작 때 목표 발밑으로 옮긴다(잠수 뒤 솟구치기) */
  warp?: 'target';
  /** 단계 시작 때 분신을 이만큼 만든다(진짜 포함 셋이면 2). 패턴이 끝나거나 맞아 끊기면 걷힌다 */
  decoys?: number;
}

export interface PatternDef {
  id: string;
  /** 목표와의 거리가 이 범위일 때만 고른다 */
  minRange: number;
  maxRange: number;
  /** 끝난 뒤 다시 쓰기까지(틱) */
  cooldown: number;
  weight?: number;
  steps: PatternStep[];
}

/** 페이즈: 체력 비율이 hpBelow 이하가 되면 들어간다(보스용, 첫 페이즈는 1) */
export interface PhaseDef {
  hpBelow: number;
  speedMul?: number;
  /** 페이즈에 들어가는 순간 바로 실행할 패턴(포효·대사 연출 등) */
  enter?: PatternDef;
  patterns: PatternDef[];
}

export interface MonsterDef {
  id: string;
  name: string;
  /** 구간 보스(Z3c): 처치하면 그 구간 보스 승리로 기록된다(src/sim/systems/territory.ts) */
  boss?: boolean;
  /** 이야기상 필수 싸움: 다가가면 전투하기가 저절로 켜지고 전투하기가 꺼져 있어도 먼저 덤빈다(src/sim/systems/engage.ts) */
  forced?: boolean;
  /** 그림 변형: 다른 몬스터 시트를 색·크기만 바꿔 쓴다(없으면 id의 시트). 렌더 전용 */
  look?: { sheet: string; tint?: number; scale?: number };
  /** 등에 지고 있는 짐 그림(public/assets 경로, 렌더 전용). 동료 부탁의 짐 든 들쥐 */
  carry?: string;
  maxHp: number;
  /** 몸 판정 반경 */
  radius: number;
  /** 추적 속도(타일/초) */
  speed: number;
  /** 이 거리 안에 플레이어가 오면 추적 */
  aggroRange: number;
  /** 스폰 지점에서 이만큼 멀어지면 포기하고 돌아감 */
  leashRange: number;
  /** walk: 다가감 / orbit: 목표 주위를 orbitRadius로 맴돎 / flee: 목표에서 도망(지치면 멈추고, 구석에 몰리면 문다) */
  movement: 'walk' | 'orbit' | 'flee';
  orbitRadius?: number;
  /** 공중: 벽 충돌 무시(맵 밖으로는 안 나감) */
  flying?: boolean;
  /** 피격 경직(틱). 예고·공격 중에는 경직되지 않는다(반격만 끊음) */
  hurtTicks: number;
  /** 넉백 저항 0~1 */
  weight: number;
  phases: PhaseDef[];
}

export type PlayerActionKind = 'idle' | 'attack' | 'roll' | 'dash' | 'counter' | 'counter_strike' | 'eat' | 'hurt' | 'down';

export interface PlayerAction {
  kind: PlayerActionKind;
  /** 이 동작을 시작하고 지난 틱 */
  t: number;
  /** 공격 콤보 단계(1~3) */
  combo: number;
  /** 동작 방향(단위 벡터) */
  ax: number;
  ay: number;
  /** 이 동작으로 이미 맞힌 몬스터 id */
  hits: string[];
  /** 다음 콤보 입력을 미리 받아 둠 */
  buffered: boolean;
  /** 구르기: 완벽 회피를 이미 냈는지 / 돌진: 맞혔는지 */
  flag: boolean;
  /** 미리 받아 둔 다음 콤보의 방향(마우스로 누른 경우만, 단위 벡터) */
  bx?: number;
  by?: number;
}

export interface Knock {
  vx: number;
  vy: number;
  ticks: number;
}

export interface PlayerCombat {
  hp: number;
  maxHp: number;
  action: PlayerAction;
  /** 남은 무적 틱 */
  invuln: number;
  /** 남은 쿨타임 틱 */
  cooldowns: { roll: number; dash: number; counter: number };
  /** 콤보를 이어 갈 수 있는 남은 틱(0이면 다음 공격은 1타) */
  comboWindow: number;
  /** 콤보 다음 단계 */
  nextCombo: number;
  knock: Knock;
  /** 핀에게 배운 기술(개발 중엔 dev_unlock으로 켬) */
  unlocked: { dash: boolean; counter: boolean };
  /** 지난 틱에 있던 맵(맵이 바뀌면 그 맵 몬스터를 리셋) */
  lastMap: string;
  /** 전투 모드(전투하기). 꺼져 있으면(생활 모드) 공격·돌진·반격이 안 나간다 */
  battle: boolean;
  /** 직접 켠(고정한) 전투 모드: 주변이 잠잠해져도 저절로 안 꺼진다 */
  pinned: boolean;
  /** 주변에 위협이 없던 연속 틱(자동 전투 모드를 끄는 데 쓴다) */
  calm: number;
  /** 직접 끈 뒤 자동 켜짐을 멈춘 남은 틱(0 = 멈추지 않음) */
  quiet: number;
  /** 끈 순간 주변에 있던 몬스터 id. 모두 물러나거나 쓰러지면 quiet가 일찍 풀린다 */
  quietFoes: string[];
}

export type MonsterMode = 'idle' | 'chase' | 'return' | 'pattern' | 'hurt' | 'stagger' | 'dead';

export interface Monster {
  id: string;
  kind: string;
  map: string;
  x: number;
  y: number;
  spawnX: number;
  spawnY: number;
  hp: number;
  mode: MonsterMode;
  /** 현재 모드(패턴이면 단계)에 들어와 지난 틱 */
  t: number;
  phase: number;
  /** 실행 중 패턴: 'enter'면 페이즈 진입 패턴, 아니면 페이즈 patterns의 인덱스 */
  pattern: number | 'enter' | null;
  stepIndex: number;
  ax: number;
  ay: number;
  /** 이번 공격 단계에서 이미 맞힌 플레이어 */
  hits: string[];
  /** 패턴 id → 남은 쿨타임 */
  cooldowns: Record<string, number>;
  knock: Knock;
  /** 맴돌기 각도(라디안)·방향 */
  orbit: number;
  orbitDir: number;
  target: string | null;
  /** 잠수 중(보이지 않고 맞지 않음). 보스 패턴 단계 vanish */
  hidden?: boolean;
  /** 쓰러진 날(큰 섬 몬스터의 다음 날 재등장·보스 승리 기록용, src/sim/systems/wildlife.ts) */
  diedDay?: number;
  /** 분신 자리(진짜는 x·y). 분신을 베면 사라진다 */
  decoys?: { x: number; y: number }[];
  /** 동료의 도발: 추적 중이면 패턴 대신 이 자리로 ticks 동안 걸어간다(src/sim/systems/companionAssist.ts) */
  lure?: { x: number; y: number; ticks: number };
}

/** 전투를 돕는 동료 상태. src/sim/systems/companionAssist.ts */
export interface AssistState {
  /** 지금 싸움을 돕는 중(이동을 이 상태가 맡는다) */
  active: boolean;
  map: string;
  x: number;
  y: number;
  /** 싸움이 끝난 뒤 곁에 남아 있는 틱 */
  linger: number;
  cd: { taunt: number; poke: number; food: number };
  /** 도망 중 남은 틱, 다음 도망까지 틱, 도망치는 기준점 */
  flee: number;
  fleeCd: number;
  fleeFrom?: { x: number; y: number };
  /** 던진 주먹밥(날아가는 중) */
  toss: { ticks: number; heal: number } | null;
  /** 끌고 있는 몬스터 id */
  lure: string | null;
}

/** 렌더용 일회성 이벤트. 이 틱에 생긴 것만 담긴다 */
export type CombatEvent =
  | { type: 'swing'; playerId: string; combo: number }
  | { type: 'hit'; target: 'monster' | 'player'; id: string; damage: number; x: number; y: number; heavy: boolean }
  | { type: 'perfect_dodge'; playerId: string }
  | { type: 'counter'; playerId: string; monsterId: string }
  | { type: 'whiff'; playerId: string; action: 'dash' | 'counter' }
  | { type: 'telegraph'; monsterId: string }
  | { type: 'monster_dead'; monsterId: string }
  | { type: 'phase'; monsterId: string; phase: number }
  | { type: 'eat'; playerId: string; heal: number; itemId: string }
  | { type: 'down'; playerId: string }
  /** lost: 기절로 잃은 음식(가방 칸별) */
  | { type: 'wake'; playerId: string; lost: ItemStack[] }
  | { type: 'denied'; playerId: string; reason: 'locked' | 'cooldown' | 'no_food' | 'full_hp' | 'life_mode' | 'burden' }
  /** 전투 모드가 바뀜. auto = 몬스터가 다가와 저절로/잠잠해져 저절로, 아니면 직접 누름 */
  /** quiet: 직접 꺼서 자동 켜짐을 잠시 멈춤 */
  | { type: 'stance'; playerId: string; on: boolean; auto: boolean; quiet?: boolean; den?: boolean }
  /** 방어전·보스전에서 쓰러져 재도전 지점에서 다시 섬(옛 규칙, src/sim/_archive/prologue.legacy.ts) */
  | { type: 'retry'; playerId: string; tries: number }
  /** 분신을 베어 사라짐 */
  | { type: 'decoy_pop'; monsterId: string; x: number; y: number }
  /** 싸움 보상: 닢·아이템을 받았다(쓰러뜨린 자리 위에 보여 준다). clear = 습격을 막아 낸 보상 */
  | { type: 'loot'; playerId: string; x: number; y: number; nip: number; items: ItemStack[]; boss?: boolean; clear?: boolean }
  /** 핀 보조: 도발·찌르기·도망·주먹밥 던짐(toss)·받아서 회복(heal). (tx, ty) = 던진 곳·끈 적 */
  | { type: 'assist'; npc: string; act: 'taunt' | 'poke' | 'flee' | 'toss' | 'heal'; x: number; y: number; tx?: number; ty?: number; amount?: number };

export interface CombatState {
  players: Record<string, PlayerCombat>;
  monsters: Record<string, Monster>;
  events: CombatEvent[];
  /** 전투를 돕는 NPC(핀). 없으면 아직 도운 적 없음 */
  assist?: Record<string, AssistState>;
}

/** stance = 전투하기(전투 모드) 켜고 끄기 */
export type CombatAction = 'attack' | 'roll' | 'dash' | 'counter' | 'eat' | 'stance';
