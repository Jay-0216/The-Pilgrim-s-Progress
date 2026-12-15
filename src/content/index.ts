// 게임 콘텐츠(JSON) → 시뮬 콘텐츠.
// CONTENT = 임시 풀밭 한 장(시스템 테스트용, 스토리·NPC 없음). GAME_CONTENT = 지역 맵·인물·이야기(실제 게임).
// 지역 맵은 tools/maps(npm run maps)가 만든다.
import type { AvatarCatalog, GameContent, InteractTexts, ItemDef, MapDef, NpcDef, Place } from '../sim/content/types';
import type { StoryContent, StoryEventDef } from '../sim/story/types';
import type { MonsterDef } from '../sim/systems/combatTypes';
import type { CompanionsContent } from '../sim/systems/companions';
import { tiledDens, tiledObjects, tiledPlaces, tiledSpawns, tiledToTileMap, tiledWarps, type TiledMap } from '../sim/content/tiled';
import interactions from './interactions.json';
import placeholder from './maps/placeholder.json';
import cityMap from './maps/city.json';
import plainMap from './maps/plain.json';
import sloughMap from './maps/slough.json';
import crossroadsMap from './maps/crossroads.json';
import sinaiMap from './maps/sinai.json';
import gateMap from './maps/gate.json';
import interpreterMap from './maps/interpreter.json';
import crossMap from './maps/cross.json';
import hillMap from './maps/hill.json';
import palaceMap from './maps/palace.json';
import humiliationMap from './maps/humiliation.json';
import shadowMap from './maps/shadow.json';
import fairMap from './maps/fair.json';
import lucreMap from './maps/lucre.json';
import mineMap from './maps/mine.json';
import castleMap from './maps/castle.json';
import delectableMap from './maps/delectable.json';
import conceitMap from './maps/conceit.json';
import enchantedMap from './maps/enchanted.json';
import beulahMap from './maps/beulah.json';
import npcsCh1 from './npcs/ch1.json';
import eventsCh1 from './events/ch1.json';
import npcsCh2 from './npcs/ch2.json';
import eventsCh2 from './events/ch2.json';
import npcsCh3 from './npcs/ch3.json';
import eventsCh3 from './events/ch3.json';
import npcsCh4 from './npcs/ch4.json';
import eventsCh4 from './events/ch4.json';
import monsterDefs from './monsters.json';
import items from './items.json';
import avatar from './avatar.json';
import story from './story.json';
import companionsData from './companions.json';
import codexData from './codex.json';
import endingsData from './endings.json';
import drowseData from './drowse.json';
import type { DrowseContent } from '../sim/systems/drowse';
import type { CodexEntry, EndingsContent } from '../sim/content/types';

/** JSON은 문자열 타입이 넓게 추론되므로 단언한다. 형태는 tests/content.test.ts가 검증한다 */
const npcs: NpcDef[] = [];
/** 형태는 tests/combat.content.test.ts가 검증한다 */
const monsters = monsterDefs as unknown as MonsterDef[];
/** 형태는 tests/inventory.test.ts(validateItems)가 검증한다 */
const itemDefs = items as unknown as ItemDef[];

/** 시스템 테스트용 임시 맵(tools/placeholder-map.mjs) */
export const TILED_MAPS: Record<string, TiledMap> = {
  placeholder: placeholder as unknown as TiledMap,
};

/** 게임 지역 맵 id → Tiled 맵. 렌더링은 WorldScene이 같은 JSON을 읽는다 */
export const GAME_MAPS: Record<string, TiledMap> = {
  city: cityMap as unknown as TiledMap,
  plain: plainMap as unknown as TiledMap,
  slough: sloughMap as unknown as TiledMap,
  crossroads: crossroadsMap as unknown as TiledMap,
  sinai: sinaiMap as unknown as TiledMap,
  gate: gateMap as unknown as TiledMap,
  interpreter: interpreterMap as unknown as TiledMap,
  cross: crossMap as unknown as TiledMap,
  hill: hillMap as unknown as TiledMap,
  palace: palaceMap as unknown as TiledMap,
  humiliation: humiliationMap as unknown as TiledMap,
  shadow: shadowMap as unknown as TiledMap,
  fair: fairMap as unknown as TiledMap,
  lucre: lucreMap as unknown as TiledMap,
  mine: mineMap as unknown as TiledMap,
  castle: castleMap as unknown as TiledMap,
  delectable: delectableMap as unknown as TiledMap,
  conceit: conceitMap as unknown as TiledMap,
  enchanted: enchantedMap as unknown as TiledMap,
  beulah: beulahMap as unknown as TiledMap,
};

/** 지역 인물. 형태·참조는 tests/pilgrim.ch1.test.ts가 검증한다 */
const gameNpcs = [...npcsCh1, ...npcsCh2, ...npcsCh3, ...npcsCh4] as unknown as NpcDef[];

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
      return { x: w.x, y: w.y, to, ...(w.need ? { need: w.need } : {}) };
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

/** 스토리 이벤트(지역별 파일). 형태·참조는 validateStory가 검증한다(tests/pilgrim.ch1.test.ts) */
const events = [...eventsCh1, ...eventsCh2, ...eventsCh3, ...eventsCh4] as unknown as StoryEventDef[];
export const STORY: StoryContent = {
  stages: story.stages,
  events: Object.fromEntries(events.map((e) => [e.id, e])),
  speakers: story.speakers,
  goals: story.goals,
  hero: story.hero,
};

/** 게임이 실제로 쓰는 콘텐츠(지역 맵 + 인물 + 스토리 + 동료 + 도감·엔딩) */
export const GAME_CONTENT: GameContent = {
  ...buildContent(GAME_MAPS, gameNpcs, monsters, itemDefs, interactions as InteractTexts),
  avatar: avatar as unknown as AvatarCatalog,
  story: STORY,
  companions: companionsData as unknown as CompanionsContent,
  // 형태는 tests/progress.test.ts(validateCodex·validateEndings)가 검증한다
  codex: codexData as unknown as Record<string, CodexEntry>,
  endings: endingsData as unknown as EndingsContent,
  drowse: drowseData as DrowseContent,
};

/** 플레이어 시작 장소 */
export { PLAYER_SPAWN_PLACE as PLAYER_SPAWN } from '../sim/core/step';
