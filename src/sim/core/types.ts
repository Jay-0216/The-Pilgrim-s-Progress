import type { StoryCommand, StoryState } from '../story/types';
import type { CombatAction, CombatState } from '../systems/combatTypes';
import type { PartyState } from './sliceTypes';

export type Direction = 'down' | 'left' | 'right' | 'up';

/** 경로 한 걸음. map이 있으면 그 맵의 (x, y)로 순간이동(문 통과) */
export interface PathStep {
  x: number;
  y: number;
  map?: string;
}

export interface Player {
  id: string;
  /** 지금 있는 맵 id */
  map: string;
  /** 타일 좌표(소수 허용). 발 위치 기준. */
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
}

export interface Npc {
  id: string;
  map: string;
  x: number;
  y: number;
  dir: Direction;
  moving: boolean;
  /** 향하고 있거나 머무는 장소 */
  place: string;
  /** 남은 경로(타일 중심 좌표) */
  path: PathStep[];
}

export interface Dialogue {
  npcId: string;
  nodeId: string;
  lineIndex: number;
}

/** 가방 한 칸: 같은 종류는 한 칸에 쌓는다 */
export interface ItemStack {
  id: string;
  count: number;
}

/** 플레이어 가방. 규칙은 src/sim/systems/inventory.ts */
export interface Inventory {
  /** 칸 순서대로. 종류당 한 칸, 최대 BAG_CAPACITY칸 */
  items: ItemStack[];
  /** 빠른 회복 아이템(H로 쓸 것) id. 없으면 지정 안 함 → 회복량이 가장 작은 것부터(src/sim/systems/food.ts) */
  quickFood?: string;
}

/** 머리 위 짧은 말풍선(대화창과 별개). until 틱이 지나면 사라진다 */
export interface Bubble {
  text: string;
  until: number;
  /** 렌더 효과 이름(예: splash) */
  fx?: string;
}

/** 사물 상호작용 상태(src/sim/systems/interact.ts). 키는 플레이어·NPC id */
export interface InteractState {
  /** playerId → 앉아 있는 의자와 앉기 전 위치(일어나면 돌아감) */
  seated: Record<string, { object: string; fromX: number; fromY: number }>;
  /** 캐릭터 id → 말풍선 */
  bubbles: Record<string, Bubble>;
  /** playerId → 밀려나는 중(남은 틱 동안 입력 대신 이 방향으로 이동) */
  pushes: Record<string, { dx: number; dy: number; ticks: number }>;
  /** 이름 → 이 틱까지 같은 반응을 다시 하지 않음 */
  cooldowns: Record<string, number>;
}

/** 저장 스키마 버전(천로역정 새 저장 형식 v1) */
export const SCHEMA_VERSION = 1;

export interface WorldState {
  schemaVersion: typeof SCHEMA_VERSION;
  seed: number;
  rngState: number;
  /** 진행한 틱 수(한 틱 = 50ms). 정지·컷신 중에는 늘지 않는다 */
  tick: number;
  /** true면 시간·시뮬 정지(대화·메뉴 중) */
  paused: boolean;
  players: Record<string, Player>;
  npcs: Record<string, Npc>;
  /** playerId → 진행 중인 대화. 대화가 없으면 키 없음 */
  dialogues: Record<string, Dialogue>;
  /** 스토리 진행(단계·플래그·실행한 이벤트·진행 중 컷신·주인공 이름) */
  story: StoryState;
  /** 전투: 플레이어 체력·동작, 몬스터, 이 틱의 연출 이벤트(src/sim/systems/combat*) */
  combat: CombatState;
  /** playerId → 가방 */
  inventories: Record<string, Inventory>;
  /** 사물 상호작용(앉기·말풍선·밀려남) */
  interact: InteractState;
  /** 동료 따라오기 발자취. 따라오는 동료가 없으면 키 없음 */
  party?: PartyState;
  /** playerId → 졸음(마법의 땅, src/sim/systems/drowse.ts). 졸린 맵 밖이면 키 없음 */
  drowse?: Record<string, number>;
}

export type Command =
  /** run: 달리기 키를 누르고 있음(속도 RUN_SPEED_MULTIPLIER배). 없으면 걷기 */
  | { type: 'move'; playerId: string; dx: number; dy: number; run?: boolean }
  | { type: 'set_paused'; paused: boolean }
  | { type: 'talk'; playerId: string; npcId: string }
  // nodeId(/lineIndex)가 현재 상태와 다르면 무시 → 연타가 다음 줄에 적용되지 않는다
  | { type: 'advance'; playerId: string; nodeId: string; lineIndex: number }
  | { type: 'choose'; playerId: string; nodeId: string; choiceId: string }
  | { type: 'end_talk'; playerId: string }
  | StoryCommand
  // 전투 입력. aim(타일 좌표)은 마우스 조작용, 없으면 바라보는 방향
  | { type: 'combat'; playerId: string; action: CombatAction; aim?: { x: number; y: number } }
  // 개발용: 돌진 베기·반격 해금
  | { type: 'dev_unlock_skills'; playerId: string }
  // 가방. 정지 중(가방 열림)에도 처리된다. gain_item은 이벤트가 내는 명령(플레이어 입력으로 받지 않음)
  | { type: 'gain_item'; playerId: string; itemId: string; count: number }
  | { type: 'drop_item'; playerId: string; itemId: string; count: number }
  | { type: 'use_item'; playerId: string; itemId: string }
  | { type: 'sort_items'; playerId: string }
  // 빠른 회복 아이템 지정(가방에 있는 것만). null이면 해제
  | { type: 'set_quick_food'; playerId: string; itemId: string | null }
  // 사물 사용(E). 앉아 있으면 일어난다. 범위·종류 검사는 sim이 한다
  | { type: 'use'; playerId: string; objectId: string };
