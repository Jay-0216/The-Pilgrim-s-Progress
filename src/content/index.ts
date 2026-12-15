// 게임 콘텐츠(JSON) → 시뮬 콘텐츠. 천로역정 1단계: 빈 임시 맵 하나와 최소 아이템·몬스터·외모만 있다.
// 지역 맵·NPC·스토리 이벤트는 2단계 이후 여기에 더한다.
import type { AvatarCatalog, GameContent, InteractTexts, ItemDef, MapDef, NpcDef, Place } from '../sim/content/types';
import type { StoryContent, StoryEventDef } from '../sim/story/types';
import type { MonsterDef } from '../sim/systems/combatTypes';
import type { CompanionsContent } from '../sim/systems/companions';
import { tiledDens, tiledObjects, tiledPlaces, tiledSpawns, tiledToTileMap, tiledWarps, type TiledMap } from '../sim/content/tiled';
import interactions from './interactions.json';
import placeholder from './maps/placeholder.json';
import monsterDefs from './monsters.json';
import items from './items.json';
import avatar from './avatar.json';
import story from './story.json';
import companionsData from './companions.json';
import codexData from './codex.json';
import endingsData from './endings.json';
import type { CodexEntry, EndingsContent } from '../sim/content/types';

/** JSON은 문자열 타입이 넓게 추론되므로 단언한다. 형태는 tests/content.test.ts가 검증한다 */
const npcs: NpcDef[] = [];
/** 형태는 tests/combat.content.test.ts가 검증한다 */
const monsters = monsterDefs as unknown as MonsterDef[];
/** 형태는 tests/inventory.test.ts(validateItems)가 검증한다 */
const itemDefs = items as unknown as ItemDef[];

/** 맵 id → Tiled 맵. 렌더링은 WorldScene이 같은 JSON을 읽는다. 임시 맵 생성기 tools/placeholder-map.mjs */
export const TILED_MAPS: Record<string, TiledMap> = {
  placeholder: placeholder as unknown as TiledMap,
};

/** 여러 Tiled 맵 → 시뮬 콘텐츠. 장소 이름은 전체에서 유일, 문 도착지는 장소 이름으로 찾는다 */
export function buildContent(tiled: Record<string, TiledMap>, npcDefs: NpcDef[], monsterList: MonsterDef[] = [], itemList: ItemDef[] = [], texts?: InteractTexts): GameContent {
  const places: Record<string, Place> = {};
  for (const [map, t] of Object.entries(tiled))
    for (const [name, p] of Object.entries(tiledPlaces(t))) {
      if (places[name]) throw new Error(`장소 이름 중복: ${name} (${places[name].map}, ${map})`);
      places[name] = { map, ...p };
    }
  const maps: Record<string, MapDef> = {};
  for (const [map, t] of Object.entries(tiled)) {
    const warps = tiledWarps(t).map((w) => {
      const to = places[w.to];
      if (!to) throw new Error(`${map}: 문 도착 장소 ${w.to}가 없음`);
      return { x: w.x, y: w.y, to };
    });
    const spawns = tiledSpawns(t);
    const dens = tiledDens(t);
    maps[map] = {
      tiles: tiledToTileMap(t),
      warps,
      objects: tiledObjects(t),
      ...(spawns.length > 0 ? { spawns } : {}),
      ...(dens.length > 0 ? { dens } : {}),
    };
  }
  return {
    maps,
    places,
    npcs: Object.fromEntries(npcDefs.map((n) => [n.id, n])),
    monsters: Object.fromEntries(monsterList.map((m) => [m.id, m])),
    items: Object.fromEntries(itemList.map((i) => [i.id, i])),
    ...(texts ? { interactions: texts } : {}),
  };
}

/** 스토리 없는 콘텐츠(시스템 테스트용) */
export const CONTENT: GameContent = {
  ...buildContent(TILED_MAPS, npcs, monsters, itemDefs, interactions as InteractTexts),
  // 형태·참조는 tests/avatar.test.ts가 검증한다
  avatar: avatar as unknown as AvatarCatalog,
};

/** 스토리 이벤트. 아직 없다(2단계부터). 형태·참조는 tests/story.test.ts의 validateStory가 검증한다 */
const events: StoryEventDef[] = [];
export const STORY: StoryContent = {
  stages: story.stages,
  events: Object.fromEntries(events.map((e) => [e.id, e])),
  speakers: story.speakers,
  goals: (story as { goals?: Record<string, string> }).goals ?? {},
};

/** 게임이 실제로 쓰는 콘텐츠(월드 + 스토리 + 동료) */
export const GAME_CONTENT: GameContent = {
  ...CONTENT,
  story: STORY,
  companions: companionsData as unknown as CompanionsContent,
  // 형태는 tests/progress.test.ts(validateCodex·validateEndings)가 검증한다
  codex: codexData as unknown as Record<string, CodexEntry>,
  endings: endingsData as unknown as EndingsContent,
};

/** 플레이어 시작 장소 */
export { PLAYER_SPAWN_PLACE as PLAYER_SPAWN } from '../sim/core/step';
