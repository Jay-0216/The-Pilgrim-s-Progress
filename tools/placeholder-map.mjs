// 임시 맵 생성기(천로역정 1단계). 풀밭 한 장 + 가장자리 숲(막힘) + 시작 장소.
// 실제 지역 맵(멸망의 도시 등)은 2단계 이후 새로 만든다. 실행: npm run map:placeholder
import { writeFileSync } from 'node:fs';

const W = 40;
const H = 30;
const T = 32;
// village 타일셋 gid(firstgid 1). 우리의 마을 forest_edge 맵에서 쓰던 번호
const GRASS = [2, 3, 4, 5];
const FOREST = 280;
const COLLISION = 1;

// 결정적 무늬(Math.random 대신 간단한 해시)
const hash = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 997;
const ground = [];
const deco = [];
const collision = [];
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const edge = x < 2 || y < 2 || x >= W - 2 || y >= H - 2;
    ground.push(GRASS[hash(x, y) % GRASS.length]);
    deco.push(edge ? FOREST : 0);
    collision.push(edge ? COLLISION : 0);
  }

const layer = (id, name, data, extra = {}) => ({ id, name, type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: true, data, ...extra });
const point = (id, name, tx, ty) => ({ id, name, type: 'place', point: true, x: tx * T + T / 2, y: ty * T + T / 2, width: 0, height: 0, rotation: 0, visible: true });
const group = (id, name) => ({ id, name, type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, opacity: 1, visible: true, objects: [] });

const map = {
  type: 'map',
  version: '1.10',
  tiledversion: '1.11.0',
  orientation: 'orthogonal',
  renderorder: 'right-down',
  width: W,
  height: H,
  tilewidth: T,
  tileheight: T,
  infinite: false,
  compressionlevel: -1,
  nextlayerid: 9,
  nextobjectid: 3,
  properties: [{ name: 'generatedBy', type: 'string', value: 'tools/placeholder-map.mjs' }],
  tilesets: [{ firstgid: 1, name: 'village', image: '../../../public/assets/tilesets/village.png', imagewidth: 512, imageheight: 1568, columns: 16, tilecount: 784, tilewidth: 32, tileheight: 32, margin: 0, spacing: 0 }],
  layers: [
    layer(1, 'ground', ground),
    layer(2, 'deco', deco),
    layer(3, 'overhead', new Array(W * H).fill(0)),
    layer(4, 'collision', collision, { visible: false, opacity: 0.5 }),
    { ...group(5, 'places'), objects: [point(1, 'start', W / 2, H / 2), point(2, 'respawn', W / 2, H / 2 + 1)] },
    group(6, 'warps'),
    group(7, 'colliders'),
    group(8, 'interactables'),
  ],
};
writeFileSync(new URL('../src/content/maps/placeholder.json', import.meta.url), JSON.stringify(map));
console.log(`placeholder.json ${W}x${H}`);
