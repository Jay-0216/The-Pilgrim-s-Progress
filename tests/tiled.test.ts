import { describe, expect, it } from 'vitest';
import { tiledObjects, tiledPlaces, tiledToTileMap, type TiledMap } from '../src/sim/content/tiled';
import placeholder from '../src/content/maps/placeholder.json';
import tilesetPng from '../public/assets/tilesets/village.png?inline';

/** 3x2 맵: 충돌 (1,0), 장소 a=(2,1) */
const fixture = (): TiledMap => ({
  width: 3,
  height: 2,
  tilewidth: 32,
  tileheight: 32,
  layers: [
    { name: 'ground', type: 'tilelayer', width: 3, height: 2, data: [1, 1, 1, 1, 1, 1] },
    { name: 'collision', type: 'tilelayer', width: 3, height: 2, data: [0, 5, 0, 0, 0, 0] },
    { name: 'places', type: 'objectgroup', objects: [{ name: 'a', point: true, x: 80, y: 48 }] },
  ],
});

describe('tiledToTileMap', () => {
  it('충돌 레이어의 0이 아닌 칸이 막힌 칸', () => {
    const tiles = tiledToTileMap(fixture());
    expect(tiles).toEqual({
      width: 3,
      height: 2,
      solid: Uint8Array.from([0, 1, 0, 0, 0, 0]),
      blocked: [
        [false, true, false],
        [false, false, false],
      ],
      colliders: [],
    });
  });
  it('뒤집기 플래그가 붙은 gid도 막힘으로 본다', () => {
    const m = fixture();
    m.layers[1]!.data![0] = 0x80000005;
    expect(tiledToTileMap(m).blocked[0]![0]).toBe(true);
  });
  it('충돌 레이어가 없으면 오류', () => {
    const m = fixture();
    m.layers.splice(1, 1);
    expect(() => tiledToTileMap(m)).toThrow(/collision/);
  });
  it('레이어 크기가 맵과 다르면 오류', () => {
    const m = fixture();
    m.layers[1]!.data = [0, 0];
    expect(() => tiledToTileMap(m)).toThrow();
  });
});

describe('tiledColliders · tiledObjects', () => {
  it('충돌 상자 레이어(px)를 타일 단위 상자로 읽는다', () => {
    const m = fixture();
    m.layers.push({ name: 'colliders', type: 'objectgroup', objects: [{ name: 'barrel', x: 40, y: 8, width: 16, height: 24 }] });
    expect(tiledToTileMap(m).colliders).toEqual([{ x: 1.25, y: 0.25, w: 0.5, h: 0.75 }]);
  });
  it('상호작용 사물은 종류·영역·속성을 읽고, 이름 중복은 오류', () => {
    const m = fixture();
    const bed = { name: 'bed_1', type: 'bed', x: 32, y: 0, width: 32, height: 64, properties: [{ name: 'owner', type: 'string', value: 'guide' }] };
    m.layers.push({ name: 'interactables', type: 'objectgroup', objects: [bed] });
    expect(tiledObjects(m)).toEqual([{ id: 'bed_1', kind: 'bed', x: 1, y: 0, w: 1, h: 2, props: { owner: 'guide' } }]);
    m.layers.at(-1)!.objects!.push({ ...bed });
    expect(() => tiledObjects(m)).toThrow(/중복/);
  });
});

describe('tiledPlaces', () => {
  it('점 오브젝트의 픽셀 좌표를 타일 좌표로 바꾼다', () => {
    expect(tiledPlaces(fixture())).toEqual({ a: { x: 2, y: 1 } });
  });
  it('이름 중복·빈 이름·맵 밖은 오류', () => {
    const dup = fixture();
    dup.layers[2]!.objects!.push({ name: 'a', point: true, x: 1, y: 1 });
    expect(() => tiledPlaces(dup)).toThrow(/중복/);
    const unnamed = fixture();
    unnamed.layers[2]!.objects![0]!.name = '';
    expect(() => tiledPlaces(unnamed)).toThrow();
    const outside = fixture();
    outside.layers[2]!.objects![0]!.x = 200;
    expect(() => tiledPlaces(outside)).toThrow(/맵 밖/);
  });
});

describe('임시 맵 파일(tools/placeholder-map.mjs)', () => {
  const map = placeholder as unknown as TiledMap & { tilesets: { image: string; imagewidth: number; imageheight: number }[] };
  it('바닥·장식·지붕·충돌 레이어와 장소 레이어가 있다', () => {
    expect(map.layers.map((l) => l.name)).toEqual(['ground', 'deco', 'overhead', 'collision', 'places', 'warps', 'colliders', 'interactables']);
    expect([map.width, map.height]).toEqual([40, 30]);
  });
  it('바닥 레이어는 빈칸이 없다', () => {
    expect(map.layers[0]!.data!.every((g) => g > 0)).toBe(true);
  });
  it('타일셋 PNG 크기가 JSON과 같다', () => {
    const ts = map.tilesets[0]!;
    expect(ts.image).toBe('../../../public/assets/tilesets/village.png');
    const bytes = atob(tilesetPng.split(',')[1]!);
    const u32 = (i: number) => ((bytes.charCodeAt(i) << 24) | (bytes.charCodeAt(i + 1) << 16) | (bytes.charCodeAt(i + 2) << 8) | bytes.charCodeAt(i + 3)) >>> 0;
    expect([u32(16), u32(20)]).toEqual([ts.imagewidth, ts.imageheight]);
  });
});
