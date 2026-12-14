import type { MonsterDef } from '../systems/combatTypes';
import type { TileMap } from '../systems/movement';
import type { StoryCondition, StoryContent } from '../story/types';
import type { AvatarLook } from '../core/avatarTypes';
import type { CompanionsContent } from '../systems/companions';

/** NPC 대사·선택지 조건. 지금은 스토리 단계·플래그 조건(stage, stageAtLeast, stageBefore, flag, noFlag, flags)만 쓴다 */
export type Condition = StoryCondition;

export interface Choice {
  id: string;
  text: string;
  next?: string;
  /** 이 조건이 맞을 때만 보이고 고를 수 있다 */
  when?: Condition;
  /** 자리를 뜨는 선택지: 고르면 afterTalk로 이어 붙이지 않고 바로 끝낸다 */
  leave?: boolean;
}

export interface DialogueNode {
  lines: string[];
  choices?: Choice[];
}

export interface NpcDef {
  id: string;
  name: string;
  /** AI 대화 모드에서 프롬프트에 재사용 */
  persona: string;
  /** 대표 색(대화창 초상화 테두리 등 UI 강조) */
  color: string;
  /** 평소 서 있는 장소(places의 이름). 스토리가 hold로 다른 곳에 붙잡아 둘 수 있다 */
  home: string;
  entries: { node: string; priority: number; when?: Condition }[];
  /**
   * 대화가 자연스럽게 끝날 때(대사 끝·next 없는 선택지) 조건이 맞으면 이 노드로 이어 간다.
   * leave 선택지·대화 종료 명령은 잇지 않는다
   */
  afterTalk?: { node: string; when?: Condition };
  nodes: Record<string, DialogueNode>;
}

/** 이름 붙은 장소(타일 좌표). 장소 이름은 모든 맵에서 유일하다 */
export interface Place {
  map: string;
  x: number;
  y: number;
}

/** 문: (x, y) 칸을 밟으면 to 칸으로 옮겨진다 */
export interface Warp {
  x: number;
  y: number;
  to: Place;
}

/** 몬스터 스폰 지점(맵의 'spawns' 점 오브젝트, 속성 monster = 종류 id) */
export interface Spawn {
  x: number;
  y: number;
  monster: string;
  /** 이 스토리 단계부터 나타난다(속성 after). 없으면 처음부터. 스토리가 없는 콘텐츠(시스템 테스트)에서는 늘 열림 */
  after?: string;
}

/**
 * 맵 위 상호작용 사물(타일 단위 영역). kind별 규칙은 src/sim/systems/interact.ts.
 * hot 가까이 가면 뜨거움 · seat 앉기 · look 살펴보기
 */
export interface MapObject {
  id: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  props: Record<string, string | number | boolean>;
}

/** 타일 직사각형 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapDef {
  tiles: TileMap;
  warps: Warp[];
  /** 없으면 안전 지역(몬스터 없음) */
  spawns?: Spawn[];
  /** 없으면 상호작용 사물 없음 */
  objects?: MapObject[];
  /** 몬스터 소굴: 들어가면 싸움이 저절로 켜진다(Tiled zones 레이어 type 'den') */
  dens?: DenSpot[];
}

/** 소굴: 중심 칸(cx, cy)에서 r칸 안(칸 중심 기준) */
export interface DenSpot {
  section: string;
  cx: number;
  cy: number;
  r: number;
}

/** 아이템 분류. food = 회복(생명나무 잎 등), key = 중요(버릴 수 없음: 두루마리·열쇠 등) */
export type ItemCategory = 'food' | 'material' | 'tool' | 'key';

/** 아이템 정의(src/content/items.json). 아이콘은 public/assets/items/<id>.png */
export interface ItemDef {
  id: string;
  name: string;
  description: string;
  category: ItemCategory;
  /** food만: 썼을 때 회복량 */
  heal?: number;
}

/** 반응 대사 묶음: 하나를 결정적 RNG로 고른다 */
type Lines = string[];

/** 사물 상호작용 말풍선 문구(src/content/interactions.json). 규칙은 src/sim/systems/interact.ts */
export interface InteractTexts {
  hot: Lines;
  look: Record<string, Lines>;
}

/** 주인공 외모(고정). 그림은 public/assets/avatar/ 종이 인형 레이어를 합성한다 */
export interface AvatarCatalog {
  /** 피부·머리색 팔레트(색 3개: 기본·그늘·밝은 쪽) */
  skins: { id: string; name: string; colors?: string[] }[];
  hairStyles: { id: string; name: string }[];
  hairColors: { id: string; name: string; colors?: string[] }[];
  /** 옷·모자·신발 조각 이름(public/assets/avatar/<id>.png) */
  outfits: string[];
  /** 주인공 외모 */
  default: AvatarLook;
}

export interface GameContent {
  maps: Record<string, MapDef>;
  places: Record<string, Place>;
  npcs: Record<string, NpcDef>;
  /** 스토리 단계·이벤트. 없으면 이벤트 없음 */
  story?: StoryContent;
  /** 몬스터 종류 id → 정의(src/content/monsters.json) */
  monsters?: Record<string, MonsterDef>;
  /** 정의 순서가 정렬 순서(분류 안에서) */
  items: Record<string, ItemDef>;
  /** 없으면 기본 문구 */
  interactions?: InteractTexts;
  /** 주인공 외모. 없으면 기본 시트 */
  avatar?: AvatarCatalog;
  /** 동료 목록(src/content/companions.json). 없으면 동료 없음 */
  companions?: CompanionsContent;
}
