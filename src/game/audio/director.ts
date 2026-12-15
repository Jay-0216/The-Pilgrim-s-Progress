// 상황 → 배경 음악·환경음 선택(순수). 전환 규칙의 원본. 테스트: tests/audio.director.test.ts
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';

/** 바깥 맵(나머지는 실내). 지역 맵이 생기면 여기에 더한다 */
export const OUTDOOR_MAPS: ReadonlySet<string> = new Set(['placeholder', 'city', 'plain', 'slough', 'crossroads', 'sinai', 'gate', 'cross', 'hill', 'palace', 'humiliation', 'shadow', 'fair', 'lucre', 'castle', 'delectable', 'conceit', 'enchanted', 'beulah']);
/** 🔶 지역 맵 → 곡(우리의 마을 곡을 분위기대로 나눠 쓴다. 천로역정 곡은 나중에) */
export const MAP_MUSIC: Readonly<Record<string, string>> = {
  city: 'village_day',
  plain: 'forest_edge',
  slough: 'village_night',
  crossroads: 'forest_edge',
  sinai: 'raid',
  gate: 'departure',
  interpreter: 'interior',
  cross: 'departure',
  hill: 'forest_edge',
  palace: 'beach',
  humiliation: 'forest_edge',
  shadow: 'village_night',
  lucre: 'forest_edge',
  mine: 'raid',
  castle: 'raid',
  delectable: 'beach',
  conceit: 'forest_edge',
  enchanted: 'village_night',
  beulah: 'departure',
  fair: 'festival',
};
/** 시간 흐름이 없어 늘 낮 정오로 본다(밤 장면은 컷신 음악으로) */
export const FIXED_HOUR = 12;
/** 전투 계열 곡: 들어갈 때는 빨리, 나올 때는 천천히 바꾼다 */
export const COMBAT_MUSIC: ReadonlySet<string> = new Set(['battle', 'boss', 'raid']);

export interface MusicContext {
  map: string;
  hour: number;
  season: string;
  stage: string;
  /** 전투 중(engagement.ts 판정) */
  engaged: boolean;
  /** 같은 맵에 살아 있는 보스(페이즈 2개 이상 몬스터)가 나를 노림 */
  boss: boolean;
  /** 컷신이 요청한 음악(StoryState.music) */
  storyMusic?: string;
  /** 오프닝·꿈 등 자체 소리가 있는 연출 재생 중 */
  cinematic: boolean;
  /** 아직 시작 전(이름 짓기 전 1일차 첫 컷신 등): 음악 없이 */
  /** 새 시작 컷신(단계 start) 동안은 무음 */
  intro?: boolean;
}

export const isNight = (hour: number) => hour >= 19 || hour < 6;

/**
 * 지금 틀 음악 키(null = 무음). 우선순위:
 * 연출 재생 → 컷신 요청 → 습격 단계 → 전투(보스) → 축제 → 맵·시간
 */
export function pickMusic(c: MusicContext): string | null {
  if (c.cinematic) return null;
  if (c.storyMusic === 'none') return null;
  if (c.storyMusic && c.storyMusic !== 'auto') return c.storyMusic;
  if (c.intro) return null;
  if (c.engaged) return c.boss ? 'boss' : 'battle';
  const night = isNight(c.hour);
  const region = MAP_MUSIC[c.map];
  if (region) return region;
  if (OUTDOOR_MAPS.has(c.map)) return night ? 'village_night' : 'village_day';
  return c.hour >= 21 || c.hour < 6 ? 'village_night' : 'interior';
}

/** 곡 전환 페이드 길이(초) */
export function fadeFor(from: string | null, to: string | null): number {
  if (from === to) return 0;
  if (to && COMBAT_MUSIC.has(to) && !(from && COMBAT_MUSIC.has(from))) return 0.6;
  if (from && COMBAT_MUSIC.has(from) && !(to && COMBAT_MUSIC.has(to))) return 2.5;
  if (from === null) return 1.2;
  if (to === null) return 1.5;
  return 1.6;
}

export interface AmbientContext {
  map: string;
  hour: number;
  /** 가장 가까운 불(모닥불·화로·벽난로)까지 거리(타일). 없으면 Infinity */
  fireDist: number;
  /** 가장 가까운 분수까지 거리 */
  fountainDist: number;
  raining: boolean;
  /** 연출 중이면 환경음을 끈다 */
  muted: boolean;
}

const near = (d: number, radius: number) => (d >= radius ? 0 : Math.pow(1 - d / radius, 1.5));

/** 환경음 레이어 → 음량(0~1). 0인 레이어는 넣지 않는다 */
export function pickAmbient(c: AmbientContext): Record<string, number> {
  if (c.muted) return {};
  const out: Record<string, number> = {};
  const add = (k: string, v: number) => {
    if (v > 0.01) out[k] = Math.min(1, (out[k] ?? 0) + v);
  };
  const night = isNight(c.hour);
  const outdoor = OUTDOOR_MAPS.has(c.map);
  if (outdoor && !c.raining) {
    if (night) add('amb_crickets', 0.55);
    else add('amb_birds', 0.5);
  }
  if (outdoor && c.raining) add('amb_rain', 0.7);
  if (!outdoor && c.raining) add('amb_rain', 0.25);
  add('amb_fire', near(c.fireDist, 5) * 0.22); // 사용자: 너무 크다 → 작게, 가까이서만
  add('amb_fountain', near(c.fountainDist, 6) * 0.2);
  return out;
}

/** 월드 상태에서 음악 상황 뽑기(보스·연출 여부는 호출자가 준다) */
export function musicContext(world: WorldState, playerId: string, extra: { engaged: boolean; boss: boolean; cinematic: boolean }): MusicContext {
  const me = world.players[playerId];
  return {
    map: me?.map ?? 'placeholder',
    hour: FIXED_HOUR,
    season: 'spring',
    stage: world.story.stage,
    storyMusic: world.story.music,
    intro: world.story.stage === 'start',
    ...extra,
  };
}

/** 같은 맵에 살아 있고 나를 노리는 보스가 있는가. 보스 = 페이즈가 2개 이상인 몬스터 */
export function bossThreat(world: WorldState, content: GameContent, playerId: string): boolean {
  const me = world.players[playerId];
  if (!me) return false;
  return Object.values(world.combat.monsters).some((m) => {
    if (m.map !== me.map || m.mode === 'dead') return false;
    const def = content.monsters?.[m.kind];
    return (def?.phases.length ?? 0) > 1 && (m.target === playerId || Math.hypot(m.x - me.x, m.y - me.y) < 10);
  });
}

/** 지금 맵의 불·분수까지 거리 */
export function ambientSources(world: WorldState, content: GameContent, playerId: string): { fireDist: number; fountainDist: number } {
  const me = world.players[playerId];
  const map = me ? content.maps[me.map] : undefined;
  let fireDist = Infinity;
  let fountainDist = Infinity;
  if (!me || !map) return { fireDist, fountainDist };
  for (const o of map.objects ?? []) {
    // 사각형까지 거리(안에 있으면 0)
    const dx = Math.max(o.x - me.x, 0, me.x - (o.x + o.w));
    const dy = Math.max(o.y - me.y, 0, me.y - (o.y + o.h));
    const d = Math.hypot(dx, dy);
    if (o.kind === 'hot') fireDist = Math.min(fireDist, d);
    if (o.props.fx === 'splash') fountainDist = Math.min(fountainDist, d);
  }
  return { fireDist, fountainDist };
}
