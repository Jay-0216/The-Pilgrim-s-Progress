// 지역 맵 생성기 공용 부품: 글자 그림(ASCII) 맵 설계 → Tiled JSON(1.10).
// 타일 번호는 우리의 마을 타일셋(public/assets/tilesets/village.png) gid 표(tileset-gids.json, blackout tools/art/tiles.mjs에서 뽑음).
// 지형 경계(autotile)는 이웃 8칸 마스크(t,r,b,l,tr,br,bl,tl; 대각선은 양옆이 같은 지형일 때만)로 고른다.
import { readFileSync } from 'node:fs';

const GIDS = JSON.parse(readFileSync(new URL('./tileset-gids.json', import.meta.url), 'utf8'));
const T = 32;
const NB = ['t', 'r', 'b', 'l', 'tr', 'br', 'bl', 'tl'];

export function gid(name) {
  const g = GIDS.tiles[name];
  if (!g) throw new Error(`타일 없음: ${name}`);
  return g;
}
export function block(name) {
  const b = GIDS.blocks[name];
  if (!b) throw new Error(`여러 칸 그림 없음: ${name}`);
  return b;
}

function maskKey(n) {
  const m = {
    t: !!n.t, r: !!n.r, b: !!n.b, l: !!n.l,
    tr: !!(n.tr && n.t && n.r), br: !!(n.br && n.b && n.r), bl: !!(n.bl && n.b && n.l), tl: !!(n.tl && n.t && n.l),
  };
  return NB.map((k) => (m[k] ? '1' : '0')).join('');
}

/** 결정적 무늬(Math.random 대신) */
export function hash(x, y, salt = 0) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (salt * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * 글자 → 칸 설계. terrain: 바닥 지형, prop: deco 한 칸 그림, solid: 막힘.
 * 지형: grass path plaza water soil sand forest, wall_<색>(막힘), floor_<종류>(실내 바닥)
 */
export const LEGEND = {
  '.': { terrain: 'grass' },
  ',': { terrain: 'grass', sprinkle: true },
  '#': { terrain: 'forest' },
  '=': { terrain: 'path' },
  '+': { terrain: 'plaza' },
  '~': { terrain: 'water' },
  o: { terrain: 'soil' },
  ':': { terrain: 'sand' },
  W: { terrain: 'wall_stone' },
  B: { terrain: 'wall_brick' },
  N: { terrain: 'wall_navy' },
  L: { terrain: 'wall_log' },
  C: { terrain: 'wall_cream' },
  P: { terrain: 'wall_plank' },
  g: { terrain: 'floor_stone' },
  k: { terrain: 'floor_slate' },
  d: { terrain: 'floor_dirt' },
  m: { terrain: 'floor_moss' },
  f: { terrain: 'floor_wood' },
  r: { terrain: 'grass', prop: 'rock', solid: true },
  u: { terrain: 'grass', prop: 'bush', solid: true },
  v: { terrain: 'grass', prop: 'bush_berry', solid: true },
  p: { terrain: 'grass', prop: 'stump', solid: true },
  x: { terrain: 'grass', prop: 'crate', solid: true },
  q: { terrain: 'grass', prop: 'barrel', solid: true },
  n: { terrain: 'grass', prop: 'sign', solid: true },
  '*': { terrain: 'grass', prop: 'flower' },
  l: { terrain: 'water', prop: 'lily' },
  '@': { terrain: 'water', prop: 'lily_flower' },
  w: { terrain: 'sand', prop: 'driftwood', solid: true },
  R: { terrain: 'soil', prop: 'rock', solid: true },
  K: { terrain: 'floor_slate', prop: 'rock', solid: true },
  h: { terrain: 'grass', prop: 'hay', solid: true },
};

const JOINS = { path: ['path', 'plaza'], plaza: ['plaza', 'path'], water: ['water'], soil: ['soil'], sand: ['sand'], forest: ['forest'] };
const AUTOTILE_GROUND = new Set(['path', 'plaza', 'water', 'soil', 'sand']);
const BLOCKING = new Set(['water', 'forest']);
const FLOWERS = ['flower_red', 'flower_yellow', 'flower_white', 'flower_purple'];

/**
 * @param spec {id, rows: string[], marks?: Record<string, {terrain?, place?, warp?, spawn?, after?, prop?, solid?}>,
 *   stamps?: [name, x, y, opts?][]  (나무·집 등 여러 칸 그림. 위쪽 행은 overhead로 캐릭터를 가린다),
 *   looks?: {x, y, text}[] (E로 살펴보기, interactions.json look 키), grass?: 'dark'|'light'}
 */
export function buildMap(spec) {
  const H = spec.rows.length;
  const W = spec.rows[0].length;
  spec.rows.forEach((r, y) => {
    if (r.length !== W) throw new Error(`${spec.id}: ${y}행 길이 ${r.length} ≠ ${W}`);
  });
  const grid = (v) => Array.from({ length: H }, () => Array(W).fill(v));
  const terrain = grid('grass');
  const ground = grid(0), deco = grid(0), overhead = grid(0), blocked = grid(false), owner = grid(null);
  const places = {};
  const warps = [];
  const spawns = [];

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ch = spec.rows[y][x];
      const mark = spec.marks?.[ch];
      const def = mark ?? LEGEND[ch];
      if (!def) throw new Error(`${spec.id}: 모르는 글자 '${ch}' (${x},${y})`);
      terrain[y][x] = def.terrain ?? 'grass';
      if (def.prop) {
        deco[y][x] = def.prop === 'flower' ? gid(FLOWERS[Math.floor(hash(x, y, 5) * FLOWERS.length)]) : gid(def.prop);
        owner[y][x] = def.prop;
      }
      if (def.solid) blocked[y][x] = true;
      if (def.sprinkle) owner[y][x] = 'sprinkle';
      if (mark?.place) {
        if (places[mark.place]) throw new Error(`${spec.id}: 장소 ${mark.place} 중복`);
        places[mark.place] = [x, y];
      }
      if (mark?.warp) warps.push({ x, y, to: mark.warp });
      if (mark?.spawn) spawns.push({ monster: mark.spawn, x, y, after: mark.after });
    }

  for (const [name, [x, y]] of Object.entries(spec.places ?? {})) {
    if (places[name]) throw new Error(`${spec.id}: 장소 ${name} 중복`);
    if (x < 0 || y < 0 || x >= W || y >= H) throw new Error(`${spec.id}: 장소 ${name} 맵 밖`);
    places[name] = [x, y];
  }
  for (const w of spec.warps ?? []) warps.push(w);
  for (const s of spec.spawns ?? []) spawns.push(s);
  for (const w of warps) if (blocked[w.y]?.[w.x] || BLOCKING.has(terrain[w.y][w.x]) || terrain[w.y][w.x].startsWith('wall_')) throw new Error(`${spec.id}: 문 (${w.x},${w.y})가 막힌 칸`);

  const same = (kind, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? true : (JOINS[kind] ?? [kind]).includes(terrain[y][x]));
  const mask = (kind, x, y) =>
    maskKey({
      t: same(kind, x, y - 1), r: same(kind, x + 1, y), b: same(kind, x, y + 1), l: same(kind, x - 1, y),
      tr: same(kind, x + 1, y - 1), br: same(kind, x + 1, y + 1), bl: same(kind, x - 1, y + 1), tl: same(kind, x - 1, y - 1),
    });
  const grassTile = (x, y) => {
    const h = hash(x, y, 7);
    return gid(spec.grass === 'dark' ? (h < 0.45 ? 'grass0' : h < 0.7 ? 'grass1' : h < 0.9 ? 'grass2' : 'grass3') : h < 0.7 ? 'grass0' : h < 0.84 ? 'grass1' : h < 0.95 ? 'grass2' : 'grass3');
  };

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const kind = terrain[y][x];
      if (AUTOTILE_GROUND.has(kind)) ground[y][x] = gid(`${kind}:${mask(kind, x, y)}`);
      else if (kind.startsWith('floor_')) ground[y][x] = gid(`${kind}${hash(x, y, 9) < 0.7 ? 0 : 1}`);
      else if (kind.startsWith('wall_')) {
        // 아래도 같은 벽이면 윗면, 아니면 아랫면(바닥에 닿는 면)
        const below = y + 1 < H && terrain[y + 1][x] === kind;
        ground[y][x] = gid(`${kind}_${below ? 'top' : 'low'}`);
        blocked[y][x] = true;
      } else ground[y][x] = grassTile(x, y);
      if (kind === 'forest') deco[y][x] = gid(`forest:${mask('forest', x, y)}`);
      if (BLOCKING.has(kind)) blocked[y][x] = true;
    }

  const claim = (x, y, who) => {
    if (x < 0 || y < 0 || x >= W || y >= H) throw new Error(`${spec.id}/${who}: 맵 밖 (${x},${y})`);
    if (owner[y][x] && owner[y][x] !== 'sprinkle') throw new Error(`${spec.id}/${who}: (${x},${y})가 ${owner[y][x]}와 겹침`);
    owner[y][x] = who;
  };
  for (const [name, x0, y0, opts = {}] of spec.stamps ?? []) {
    const ids = block(name);
    const rows = ids.length;
    // 나무: 위 3행은 가림, 밑동 가운데만 막힘 / 집: 지붕(아래 2행 뺀 나머지)은 가림, 아래 2행 막힘
    const tree = name.startsWith('tree_');
    const coverRows = opts.cover ?? (tree ? 3 : name === 'lamp' ? 1 : Math.max(0, rows - 2));
    ids.forEach((row, r) =>
      row.forEach((id, c) => {
        const x = x0 + c, y = y0 + r;
        claim(x, y, name);
        (r < coverRows ? overhead : deco)[y][x] = id;
        if (tree ? r === rows - 1 && c === 1 : r >= coverRows) blocked[y][x] = opts.walkable ? false : true;
      }),
    );
  }

  // 들꽃·풀 뿌리기
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (owner[y][x] !== 'sprinkle') continue;
      const h = hash(x, y, 33);
      if (h < 0.35) deco[y][x] = gid('tuft');
      else if (h < 0.5) deco[y][x] = gid(FLOWERS[Math.floor(hash(x, y, 34) * FLOWERS.length)]);
    }

  for (const [name, [x, y]] of Object.entries(places)) if (blocked[y][x]) throw new Error(`${spec.id}: 장소 ${name}가 막힌 칸`);
  for (const s of spawns) if (blocked[s.y][s.x]) throw new Error(`${spec.id}: 스폰 ${s.monster} (${s.x},${s.y})가 막힌 칸`);

  return toTiled(spec, { W, H, ground, deco, overhead, blocked }, places, warps, spawns);
}

function toTiled(spec, g, places, warps, spawns) {
  const tileLayer = (id, name, data, extra = {}) => ({ id, name, type: 'tilelayer', width: g.W, height: g.H, x: 0, y: 0, opacity: 1, visible: true, data, ...extra });
  let nextId = 1;
  const point = (name, type, x, y, properties) => ({
    id: nextId++, name, type, point: true, x: x * T + T / 2, y: y * T + T / 2, width: 0, height: 0, rotation: 0, visible: true,
    ...(properties ? { properties } : {}),
  });
  const group = (id, name, objects, extra = {}) => ({ id, name, type: 'objectgroup', draworder: 'topdown', x: 0, y: 0, opacity: 1, visible: true, objects, ...extra });
  const placeObjs = Object.entries(places).map(([name, [x, y]]) => point(name, 'place', x, y));
  const warpObjs = warps.map((w, i) =>
    point(`warp_${w.to}_${i}`, 'warp', w.x, w.y, [
      { name: 'to', type: 'string', value: w.to },
      ...(w.need ? [{ name: 'need', type: 'string', value: w.need }] : []),
    ]),
  );
  const lookObjs = (spec.looks ?? []).map((o, i) => ({
    id: nextId++, name: `look_${spec.id}_${i}`, type: 'look', x: o.x * T, y: o.y * T, width: T, height: T, rotation: 0, visible: true,
    properties: [{ name: 'text', type: 'string', value: o.text }],
  }));
  const spawnObjs = spawns.map((s, i) =>
    point(`spawn_${s.monster}_${i}`, 'spawn', s.x, s.y, [
      { name: 'monster', type: 'string', value: s.monster },
      ...(s.after ? [{ name: 'after', type: 'string', value: s.after }] : []),
    ]),
  );
  const flat = (grid) => grid.flat();
  const layers = [
    tileLayer(1, 'ground', flat(g.ground)),
    tileLayer(2, 'deco', flat(g.deco)),
    tileLayer(3, 'overhead', flat(g.overhead)),
    tileLayer(4, 'collision', flat(g.blocked).map((b) => (b ? gid('collision') : 0)), { visible: false, opacity: 0.5 }),
    group(5, 'places', placeObjs),
    group(6, 'warps', warpObjs),
    group(7, 'colliders', [], { visible: false }),
    group(8, 'interactables', lookObjs),
  ];
  if (spawnObjs.length) layers.push(group(9, 'spawns', spawnObjs));
  return {
    type: 'map', version: '1.10', tiledversion: '1.11.0', orientation: 'orthogonal', renderorder: 'right-down',
    width: g.W, height: g.H, tilewidth: T, tileheight: T, infinite: false, compressionlevel: -1,
    nextlayerid: layers.length + 1, nextobjectid: nextId,
    properties: [{ name: 'generatedBy', type: 'string', value: 'tools/maps/build.mjs' }],
    tilesets: [{ firstgid: 1, name: 'village', image: '../../../public/assets/tilesets/village.png', imagewidth: 512, imageheight: 1568, columns: 16, tilecount: 784, tilewidth: 32, tileheight: 32, margin: 0, spacing: 0 }],
    layers,
  };
}

/** 글자 그림 붓: 채우기·사각형·선으로 rows를 만든다(손으로 긴 글자 줄을 맞추지 않게) */
export function canvas(w, h, fill = '.') {
  const g = Array.from({ length: h }, () => Array(w).fill(fill));
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const api = {
    w, h,
    put(x, y, c) {
      if (!inside(x, y)) throw new Error(`붓: 맵 밖 (${x},${y})`);
      g[y][x] = c;
      return api;
    },
    rect(x, y, rw, rh, c) {
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) api.put(xx, yy, c);
      return api;
    },
    /** 테두리 두께 t. gaps: 뚫을 칸 [x, y] */
    border(c, t = 2, gaps = []) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < t || y < t || x >= w - t || y >= h - t) g[y][x] = c;
      for (const [x, y] of gaps) api.put(x, y, '=');
      return api;
    },
    /** 꺾인 길: 점들을 가로·세로로 잇는다(폭 width, 오른쪽·아래로 넓힘) */
    path(points, c = '=', width = 2) {
      for (let i = 1; i < points.length; i++) {
        const [x0, y0] = points[i - 1];
        const [x1, y1] = points[i];
        const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
        // 길은 맵 가장자리에서 잘린다(문 칸까지 이을 때)
        for (let yy = ya; yy < yb + width; yy++) for (let xx = xa; xx < xb + width; xx++) if (inside(xx, yy)) g[yy][xx] = c;
      }
      return api;
    },
    /** 조건에 맞는 칸만 바꾼다 */
    replace(from, to, x = 0, y = 0, rw = w, rh = h) {
      for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) if (from.includes(g[yy][xx])) g[yy][xx] = to;
      return api;
    },
    at: (x, y) => g[y][x],
    rows: () => g.map((r) => r.join('')),
  };
  return api;
}
