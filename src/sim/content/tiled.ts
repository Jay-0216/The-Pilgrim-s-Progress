import type { TileMap } from '../systems/movement';
import type { Rect } from '../systems/collision';
import type { DenSpot, MapObject } from './types';

/** Tiled JSON 중 시뮬이 읽는 부분만. 렌더링은 Phaser가 같은 파일을 직접 읽는다. */
export interface TiledObject {
  name: string;
  /** Tiled 1.9 이전의 type(= 클래스) */
  type?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  point?: boolean;
  properties?: { name: string; type?: string; value: unknown }[];
}

export interface TiledLayer {
  name: string;
  type: 'tilelayer' | 'objectgroup' | string;
  width?: number;
  height?: number;
  data?: number[];
  objects?: TiledObject[];
  properties?: { name: string; type?: string; value: unknown }[];
}

export interface TiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
  /** 맵 속성(큰 맵: chunk = 청크 한 변 칸 수) */
  properties?: { name: string; type?: string; value: unknown }[];
}

/** Tiled gid 상위 비트는 뒤집기·회전 플래그 */
const GID_MASK = 0x0fffffff;

function layer(map: TiledMap, name: string, type: string): TiledLayer {
  const found = map.layers.find((l) => l.name === name && l.type === type);
  if (!found) throw new Error(`Tiled: '${name}' ${type} 레이어가 없음`);
  return found;
}

/** 'colliders' 오브젝트 레이어(직사각형, 픽셀) → 타일 단위 부분 충돌 상자. 레이어가 없으면 [] */
export function tiledColliders(map: TiledMap, layerName = 'colliders'): Rect[] {
  const found = map.layers.find((l) => l.name === layerName && l.type === 'objectgroup');
  return (found?.objects ?? []).map((o) => {
    if (!o.width || !o.height) throw new Error(`Tiled: 충돌 상자 ${o.name}에 크기가 없음`);
    return { x: o.x / map.tilewidth, y: o.y / map.tileheight, w: o.width / map.tilewidth, h: o.height / map.tileheight };
  });
}

/**
 * 'interactables' 오브젝트 레이어(직사각형, type = 종류, 사용자 속성) → 상호작용 사물. 레이어가 없으면 [].
 * 좌표는 타일 단위로 바꾼다. 이름은 맵 안에서 유일해야 한다.
 */
export function tiledObjects(map: TiledMap, layerName = 'interactables'): MapObject[] {
  const found = map.layers.find((l) => l.name === layerName && l.type === 'objectgroup');
  const seen = new Set<string>();
  return (found?.objects ?? []).map((o) => {
    if (!o.name || !o.type) throw new Error('Tiled: 상호작용 사물에 이름이나 종류가 없음');
    if (seen.has(o.name)) throw new Error(`Tiled: 상호작용 사물 이름 중복 ${o.name}`);
    seen.add(o.name);
    const props: Record<string, string | number | boolean> = {};
    for (const p of o.properties ?? []) {
      if (typeof p.value === 'string' || typeof p.value === 'number' || typeof p.value === 'boolean') props[p.name] = p.value;
    }
    return {
      id: o.name,
      kind: o.type,
      x: o.x / map.tilewidth,
      y: o.y / map.tileheight,
      w: (o.width ?? 0) / map.tilewidth,
      h: (o.height ?? 0) / map.tileheight,
      props,
    };
  });
}

/**
 * 충돌 레이어(빈칸 아닌 타일 = 칸 전체 막힘) + 부분 충돌 상자 → 시뮬 TileMap.
 * 충돌은 평면 Uint8Array(solid)로 들고, 이차원 배열 blocked는 처음 읽을 때 만든다(읽기 전용 뷰).
 * 맵 속성 chunk가 있으면 큰 맵(청크)으로 읽는다.
 */
export function tiledToTileMap(map: TiledMap, layerName = 'collision'): TileMap {
  const data = layer(map, layerName, 'tilelayer').data;
  if (!data || data.length !== map.width * map.height) {
    throw new Error(`Tiled: '${layerName}' 크기가 ${map.width}x${map.height}와 다름`);
  }
  const solid = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) solid[i] = (data[i]! & GID_MASK) !== 0 ? 1 : 0;
  const tiles: TileMap = {
    width: map.width,
    height: map.height,
    solid,
    colliders: tiledColliders(map),
    get blocked(): boolean[][] {
      const rows = Array.from({ length: map.height }, (_, y) => Array.from({ length: map.width }, (_, x) => solid[y * map.width + x] === 1));
      Object.defineProperty(this, 'blocked', { value: rows, enumerable: true, writable: true, configurable: true });
      return rows;
    },
  };
  const chunk = map.properties?.find((p) => p.name === 'chunk')?.value;
  if (typeof chunk === 'number' && chunk > 0) tiles.chunk = chunk;
  return tiles;
}

/** 이름 있는 점 오브젝트 → 타일 좌표 장소 */
export function tiledPlaces(map: TiledMap, layerName = 'places'): Record<string, { x: number; y: number }> {
  const places: Record<string, { x: number; y: number }> = {};
  for (const o of layer(map, layerName, 'objectgroup').objects ?? []) {
    if (!o.name) throw new Error('Tiled: 이름 없는 장소');
    if (places[o.name]) throw new Error(`Tiled: 장소 이름 중복 ${o.name}`);
    const x = Math.floor(o.x / map.tilewidth);
    const y = Math.floor(o.y / map.tileheight);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) throw new Error(`Tiled: 장소 ${o.name}가 맵 밖`);
    places[o.name] = { x, y };
  }
  return places;
}

export interface TiledWarp {
  x: number;
  y: number;
  /** 도착 장소 이름 */
  to: string;
  /** 잠긴 문: 켜져야 할 스토리 플래그 */
  need?: string;
}

/** 'warps' 오브젝트 레이어(점, 속성 to = 도착 장소 이름) → 문 칸 목록. 레이어가 없으면 [] */
export function tiledWarps(map: TiledMap, layerName = 'warps'): TiledWarp[] {
  const found = map.layers.find((l) => l.name === layerName && l.type === 'objectgroup');
  return (found?.objects ?? []).map((o) => {
    const to = o.properties?.find((p) => p.name === 'to')?.value;
    if (typeof to !== 'string' || !to) throw new Error(`Tiled: 문 ${o.name}에 to 속성이 없음`);
    const need = o.properties?.find((p) => p.name === 'need')?.value;
    return {
      x: Math.floor(o.x / map.tilewidth),
      y: Math.floor(o.y / map.tileheight),
      to,
      ...(typeof need === 'string' && need ? { need } : {}),
    };
  });
}

/** 'spawns' 오브젝트 레이어(점, 속성 monster = 몬스터 종류) → 스폰 지점. 레이어가 없으면 [](안전 지역) */
export function tiledSpawns(map: TiledMap, layerName = 'spawns'): { x: number; y: number; monster: string; after?: string }[] {
  const found = map.layers.find((l) => l.name === layerName && l.type === 'objectgroup');
  return (found?.objects ?? []).map((o) => {
    const prop = (name: string) => o.properties?.find((p) => p.name === name)?.value;
    const monster = prop('monster');
    if (typeof monster !== 'string' || !monster) throw new Error(`Tiled: 스폰 ${o.name}에 monster 속성이 없음`);
    const after = prop('after');
    return {
      x: Math.floor(o.x / map.tilewidth),
      y: Math.floor(o.y / map.tileheight),
      monster,
      ...(typeof after === 'string' && after ? { after } : {}),
    };
  });
}

const strProp = (o: TiledObject, name: string): string | undefined => {
  const v = o.properties?.find((p) => p.name === name)?.value;
  return typeof v === 'string' ? v : undefined;
};

/** 몬스터 소굴(zones type den, 속성 section·cx·cy·r). zones 레이어의 다른 종류는 아직 없다(무시). 없으면 [] */
export function tiledDens(map: TiledMap, layerName = 'zones'): DenSpot[] {
  const found = map.layers.find((l) => l.name === layerName && l.type === 'objectgroup');
  return (found?.objects ?? [])
    .filter((o) => o.type === 'den')
    .map((o) => {
      const num = (k: string) => Number(o.properties?.find((p) => p.name === k)?.value);
      return { section: strProp(o, 'section') ?? '', cx: num('cx'), cy: num('cy'), r: num('r') };
    });
}
