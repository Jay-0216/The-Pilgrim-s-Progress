import type { Direction } from '../core/types';

/** 연출 재생 요청(`play`)이 가리킬 수 있는 연출 id. 실제 연출은 게임 레이어가 그린다 */
// 우리의 마을의 오프닝·꿈·여정 연출은 걷어냈다. 천로역정 컷신 6개(설계 4단계)는 2단계 이후 여기에 더한다
export const CINEMATICS: readonly string[] = [];
export type CinematicId = string;

/**
 * 컷신·스토리 이벤트가 요청할 수 있는 배경 음악 키(게임 레이어 src/game/audio가 실제 소리를 정한다).
 * 곡 이름은 아직 우리의 마을 것이다(소리는 절차 합성이라 그대로 쓴다). `auto` = 요청 해제(맵·전투로 자동 선택), `none` = 무음. 곡을 추가하면 여기와 src/game/audio/music/songs.ts를 같이 고친다.
 */
export const MUSIC_KEYS = ['auto', 'none', 'village_day', 'village_night', 'interior', 'beach', 'forest_edge', 'battle', 'boss', 'festival', 'raid', 'departure', 'title'] as const;
export type MusicKey = (typeof MUSIC_KEYS)[number];

/** 대사 화자: NPC id 또는 주인공 */
export const HERO_SPEAKER = 'hero';

/** 스토리가 해금하는 전투 기술 */
export type SkillId = 'dash' | 'counter';

/**
 * 컷신 액션 화이트리스트. 이 목록에 없는 type은 콘텐츠 검증에서 거부된다.
 * 시간이 걸리는 액션(대기·페이드·대사 등)은 끝날 때까지 다음 액션으로 넘어가지 않는다.
 */
export type CutsceneAction = CutsceneActionBody & {
  /** 이 조건이 안 맞으면 이 액션은 건너뛴다(앞 밤에 고른 대답이 되돌아오는 대사 등). say·narrate·set_flag 같은 즉시 액션에 쓴다 */
  when?: StoryCondition;
};

type CutsceneActionBody =
  /** 대사. text의 {hero}는 주인공 이름, {hero|이라}는 이름+받침에 맞는 조사, {gender|총각|아가씨}는 성별 호칭으로 바뀐다(src/sim/story/text.ts). 진행 명령을 기다린다 */
  | { type: 'say'; speaker: string; text: string }
  /** 화자 없는 내레이션. 진행 명령을 기다린다 */
  | { type: 'narrate'; text: string }
  /** NPC를 장소로 걷게 한다. wait면 도착할 때까지 기다린다. 길이 없으면 순간이동 */
  | { type: 'npc_move'; npc: string; to: string; wait?: boolean }
  | { type: 'npc_face'; npc: string; dir: Direction }
  /** NPC를 장소로 순간이동 */
  | { type: 'npc_warp'; npc: string; to: string; dir?: Direction }
  /** 주인공을 장소로 순간이동 */
  | { type: 'player_warp'; to: string; dir?: Direction }
  | { type: 'player_face'; dir: Direction }
  /** 화면을 검게(black) 또는 원래대로(clear). ms 동안 기다린다(0이면 즉시) */
  | { type: 'fade'; to: 'black' | 'clear'; ms: number }
  | { type: 'wait'; ms: number }
  | { type: 'set_flag'; flag: string; value?: boolean }
  | { type: 'set_stage'; stage: string }
  /** 이름 입력을 요청하고 유효한 이름이 들어올 때까지 기다린다. 이미 이름이 있으면 건너뛴다 */
  | { type: 'ask_name' }
  /** 게임 레이어에 연출 재생을 요청하고 진행 명령을 기다린다 */
  | { type: 'play'; id: CinematicId }
  /** 배경 음악 요청. 컷신이 끝나도 유지되고, `auto`로 해제한다(StoryState.music). 즉시 끝난다 */
  | { type: 'music'; key: MusicKey }
  /** 가방에 아이템을 넣는다(가방이 차면 넣을 수 있는 만큼) */
  | { type: 'give_item'; item: string; count: number }
  /** 가방에서 아이템을 뺀다(가진 만큼만, 심부름 배달 등) */
  | { type: 'take_item'; item: string; count: number }
  /** 전투 기술 해금 */
  | { type: 'unlock_skill'; skill: SkillId }
  /** 장소에 몬스터를 부른다(스폰 지점 없는 맵 포함). 같은 tag는 한 무리 */
  | { type: 'spawn'; monster: string; place: string; tag: string }
  /** tag 무리를 치운다 */
  | { type: 'despawn'; tag: string }
  /** 등장 이름 카드. ms 동안 기다린다 */
  | { type: 'name_card'; name: string; title: string; ms: number }
  /** 플레이어 체력 회복 */
  | { type: 'heal' }
  /** NPC를 컷신 뒤에도 그 장소에 머물게 한다(일과 대신). place가 '@here'면 지금 자리 */
  | { type: 'hold'; npc: string; place: string }
  /** 붙잡기를 푼다(npc가 없으면 모두) → 일과로 돌아간다 */
  | { type: 'release'; npc?: string }
  /** 이 컷신을 끝내고 다른 이벤트를 바로 이어서 실행한다(실행 기록에 남는다) */
  | { type: 'run'; event: string }
  /** 화면 연출 신호(게임 레이어가 본다: 흔들림 등). ms 동안 기다린다 */
  | { type: 'fx'; name: FxName; ms: number }
  /**
   * 컷신 카메라: 장소를 화면 가운데로 천천히 옮긴다(`@player`면 다시 주인공을 따라간다). ms 동안 기다린다(0이면 바로 다음).
   * 컷신이 끝나면 저절로 주인공에게 돌아온다(Cutscene.focus)
   */
  | { type: 'camera'; to: string; ms: number }
  /**
   * 몸 자세(넘어짐·엎드림·일어나기·잠·기절). who는 NPC id 또는 'hero'. 즉시 끝난다.
   * 컷신 상태(Cutscene.poses)에만 남아서 컷신이 끝나면 저절로 일어선다(누운 채 남는 일이 없다). stand는 지운다
   */
  | { type: 'pose'; who: string; pose: BodyPose | 'stand' }
  /**
   * 대답 고르기. 질문을 띄우고 대답 2~3개 중 하나를 고를 때까지 기다린다(cutscene_choose 명령).
   * 고른 대답의 flag를 켠 뒤 reply 대사를 차례로 보여 주고 다음 액션으로 간다. 건너뛰기는 첫 대답으로 처리(reply 생략)
   */
  | { type: 'choice'; question: string; options: ChoiceOption[] }
  /** 도감 항목을 연다(플래그 codex_<id>). 즉시 */
  | { type: 'codex'; id: string };

/** 대답 고르기의 대답 하나 */
export interface ChoiceOption {
  /** 고르는 글(주인공이 하는 말) */
  text: string;
  /** 고르면 켜는 플래그(뒤 밤의 when 조건이 읽는다) */
  flag?: string;
  /** 반응 대사(0~6줄) */
  reply: { speaker: string; text: string }[];
}

/** 캐릭터 몸 자세. 그리는 쪽은 src/game/characterPose.ts */
export const BODY_POSES = ['fall', 'down', 'getup', 'sleep', 'faint', 'sit'] as const;
export type BodyPose = (typeof BODY_POSES)[number];

/** camera 액션의 '주인공 따라가기' 값 */
export const CAMERA_PLAYER = '@player';
/** camera 액션 `@mid:장소` — 그 장소와 주인공의 가운데를 비춘다 */
export const CAMERA_MID = '@mid:';

/** 컷신 화면 연출 이름. 그리는 쪽은 src/game/story/(맵 위 연출 storyStage.ts). 우리의 마을 습격 장면 연출은 걷어냈다 */
export const FX_NAMES = ['shake'] as const;
export type FxName = (typeof FX_NAMES)[number];

export type CutsceneActionType = CutsceneAction['type'];

/** 스토리 조건. NPC 대사 조건(`Condition`)과 이벤트 발동 조건이 함께 쓴다 */
export interface StoryCondition {
  /** 현재 단계가 정확히 이것 */
  stage?: string;
  /** 현재 단계가 이것이거나 그 뒤 */
  stageAtLeast?: string;
  /** 현재 단계가 이것보다 앞 */
  stageBefore?: string;
  /** 이 플래그가 켜져 있어야 함 */
  flag?: string;
  /** 이 플래그가 꺼져 있어야 함 */
  noFlag?: string;
  /** 이 플래그가 모두 켜져 있어야 함 */
  flags?: string[];
  /** true면 숨은 항목을 뺀 도감이 다 채워져 있어야 함(숨은 엔딩) */
  codexAll?: boolean;
}

/** 이벤트 발동 조건 */
export interface EventTrigger extends StoryCondition {
  /**
   * auto: 조건이 맞으면 바로 / enter: 주인공이 장소 반경 안에 들어오면 /
   * talk: 주인공이 그 NPC에게 말을 걸면(일반 대화 대신 컷신) /
   * meet: 아직 합류 전인 동료(companions.json meet)의 반경 안에 들어오면 /
   * use: 가방에서 그 물건(item)을 쓰면(망원경·약속의 열쇠). place가 있으면 그 반경 안에서만
   */
  on: 'auto' | 'enter' | 'talk' | 'meet' | 'use';
  /** use 전용 */
  item?: string;
  /** 주인공 가방에 이 아이템이 있어야 함 */
  hasItem?: string;
  /** enter 전용 */
  place?: string;
  /** enter 반경(타일). 기본 1 */
  radius?: number;
  /** talk 전용 */
  npc?: string;
  /** 주인공 가방에 이 아이템이 없어야 함(놓친 지급품 보충) */
  lacksItem?: string;
}

export interface StoryEventDef {
  id: string;
  /** 여러 이벤트가 동시에 맞으면 큰 것부터. 기본 0. 이벤트는 한 번만 실행된다(repeat 빼고) */
  priority?: number;
  /** 되풀이 이벤트(실행 기록에 남지 않는다). 무한 반복을 막으려고 use·talk 트리거만 */
  repeat?: boolean;
  trigger: EventTrigger;
  actions: CutsceneAction[];
  /** 이 장면에 어울리는 음악 키(지금은 기록만, 오디오 엔진이 나중에 쓴다) */
  music?: MusicKey;
}

/** NPC가 아닌 화자. 대화창 이름·색 */
export interface SpeakerDef {
  name: string;
  color: string;
}

export interface StoryContent {
  /** 진행 단계. 순서가 곧 진행 순서 */
  stages: string[];
  events: Record<string, StoryEventDef>;
  /** NPC가 아닌 화자 id → 이름·색 */
  speakers?: Record<string, SpeakerDef>;
  /** 주인공 이름(천로역정은 크리스천으로 정해져 있다). 없으면 ask_name으로 묻는다 */
  hero?: string;
  /** 단계 → 지금 목표 한 줄(가방 상태 탭). 없는 단계는 앞 단계의 목표를 이어 쓴다 */
  goals?: Record<string, string>;
}

export interface Cutscene {
  eventId: string;
  /** 실행할(또는 기다리는) 액션 위치 */
  index: number;
  /** 시간 액션의 남은 틱. 시작 전이면 -1 */
  timer: number;
  /** 이벤트를 일으킨 플레이어 */
  playerId: string;
  /** 현재 화면 상태(페이드 결과). 컷신이 끝나면 clear로 돌아간다 */
  screen: 'clear' | 'black';
  /** pose 액션이 정한 몸 자세(who → 자세). 없으면 모두 서 있음 */
  poses?: Record<string, BodyPose>;
  /** camera 액션이 비춘 장소. 없으면 주인공을 따라간다 */
  focus?: string;
  /** choice 액션: 고른 대답 번호(고르기 전엔 없음)와 지금 보여 주는 반응 대사 줄 */
  picked?: number;
  line?: number;
}

export interface StoryState {
  stage: string;
  flags: Record<string, boolean>;
  /** 실행한 이벤트 id(시작한 순서) */
  done: string[];
  /** 주인공 이름. 아직 없으면 null */
  heroName: string | null;
  cutscene: Cutscene | null;
  /** 컷신이 요청한 배경 음악(`music` 액션). 없으면 자동 선택 */
  music?: MusicKey;
  /** 컷신이 붙잡아 둔 NPC → 머무는 장소(집 대신). 동료 합류 등(hold·release 액션) */
  holds: Record<string, string>;
}

export type StoryCommand =
  // index가 현재 위치와 다르면 무시 → 연타가 다음 액션에 적용되지 않는다
  | { type: 'cutscene_advance'; playerId: string; eventId: string; index: number }
  /** 남은 액션의 결과만 즉시 반영(대사·대기 생략). 이름 입력에서는 멈춘다 */
  | { type: 'cutscene_skip'; playerId: string; eventId: string }
  | { type: 'cutscene_choose'; playerId: string; eventId: string; index: number; option: number }
  | { type: 'set_hero_name'; playerId: string; name: string };
