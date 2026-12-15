// 3단계 지역: 멸망의 도시 → 들판 → 낙심의 늪 → 갈림길(세속현자) → 시내산(샛길) → 좁은 문.
// 길은 서→동으로 이어진다. 장소 이름은 모든 맵에서 유일(src/content/index.ts buildContent).
import { canvas } from '../lib.mjs';

/** 멸망의 도시: 서쪽에 크리스천의 집, 가운데 광장, 동쪽 문 밖이 들판 */
function city() {
  const c = canvas(44, 28, ',');
  c.border('#', 2);
  // 큰길(가로)과 동쪽 문
  c.path([[4, 13], [43, 13]]);
  // 광장
  c.rect(16, 9, 10, 10, '+');
  // 집 앞 골목
  c.path([[5, 8], [5, 13]]);
  c.path([[11, 7], [11, 13]]);
  c.path([[29, 7], [29, 9]]);
  c.path([[12, 16], [12, 17]]);
  c.path([[33, 15], [33, 17]]);
  c.path([[22, 19], [22, 19]]);
  // 장식
  c.put(40, 11, 'n').put(9, 9, 'q').put(9, 10, 'x').put(37, 17, 'q').put(38, 17, 'x').put(15, 22, 'u').put(36, 22, 'u');
  c.put(27, 8, 'h').put(30, 22, 'r').put(3, 22, 'p');
  c.rect(5, 16, 3, 3, 'o'); // 크리스천네 작은 텃밭(비어 있다)
  return {
    id: 'city',
    rows: c.rows(),
    marks: {
      S: { terrain: 'path', place: 'start' },
      E: { terrain: 'path', warp: 'plain_west' },
    },
    stamps: [
      ['player_home', 4, 4],
      ['molly_home', 10, 3],
      ['dubu_home', 28, 3],
      ['smithy', 10, 19],
      ['shop', 31, 18],
      ['inn', 19, 20],
      ['fountain', 20, 13],
      ['tree_green', 35, 3],
      ['tree_green', 14, 3],
      ['tree_blossom', 39, 19],
      ['lamp', 17, 10],
      ['lamp', 25, 10],
    ],
    looks: [
      { x: 40, y: 11, text: 'city_gate_sign' },
      { x: 20, y: 15, text: 'city_fountain' },
      { x: 5, y: 16, text: 'city_garden' },
    ],
    places: {
      start: [6, 9], respawn_city: [7, 10], wife_home: [4, 10], obstinate_home: [12, 8], pliable_home: [30, 8],
      neighbor_a_spot: [18, 16], neighbor_b_spot: [24, 11], child_spot: [8, 11], city_gate: [40, 13], city_east_in: [41, 14],
    },
    warps: [[43, 13], [43, 14]].map(([x, y]) => ({ x, y, to: 'plain_west' })),
  };
}

/** 들판: 전도자를 만나는 곳. 고집쟁이·변덕쟁이가 뒤쫓아 온다. 동쪽 끝이 늪 */
function plain() {
  const c = canvas(40, 26, ',');
  c.border('#', 2);
  c.path([[0, 13], [20, 13], [20, 11], [39, 11]]);
  c.rect(30, 3, 4, 3, '#').rect(5, 18, 5, 4, '#').rect(26, 17, 6, 3, '#');
  c.put(12, 9, 'r').put(24, 15, 'r').put(33, 15, 'u').put(8, 6, 'u').put(17, 18, 'p').put(36, 8, 'v');
  return {
    id: 'plain',
    rows: c.rows(),
    stamps: [
      ['tree_green', 14, 6],
      ['tree_green', 22, 3],
      ['tree_blossom', 4, 3],
      ['tree_green', 34, 17],
    ],
    looks: [{ x: 15, y: 10, text: 'plain_tree' }],
    places: {
      plain_west: [2, 13], plain_east: [37, 11], respawn_plain: [4, 14], evangelist_spot: [16, 11], evangelist_meet: [11, 13],
      chase_start: [2, 14], obstinate_stop: [9, 14], pliable_stop: [10, 15], plain_light: [38, 11],
    },
    warps: [
      ...[[0, 13], [0, 14]].map(([x, y]) => ({ x, y, to: 'city_east_in' })),
      ...[[39, 11], [39, 12]].map(([x, y]) => ({ x, y, to: 'slough_west' })),
    ],
    spawns: [
      { monster: 'gloom', x: 26, y: 9, after: 'fields' },
      { monster: 'gloom', x: 29, y: 14, after: 'fields' },
      { monster: 'gloom', x: 33, y: 9, after: 'fields' },
    ],
  };
}

/** 낙심의 늪: 진흙 길 미로. 서쪽 물가에서 들어가 동쪽 물가(도움)로 나온다. 막다른 길 끝에 숨은 샘 */
function slough() {
  const c = canvas(46, 30, '.');
  c.border('#', 2);
  c.rect(6, 2, 34, 26, '~');
  // 진흙 길(2칸 폭)
  c.rect(6, 12, 8, 2, 'o'); // A 물가에서
  c.rect(12, 4, 2, 10, 'o'); // B 위로
  c.rect(12, 4, 13, 2, 'o'); // C 동쪽
  c.rect(23, 4, 2, 23, 'o'); // D 아래로 길게
  c.rect(6, 13, 2, 12, 'o'); // E 막다른 길(숨은 샘)
  c.rect(6, 23, 12, 2, 'o');
  c.rect(23, 19, 10, 2, 'o'); // F
  c.rect(31, 12, 2, 9, 'o'); // G 위로
  c.rect(31, 10, 8, 6, 'o'); // 섬
  c.rect(23, 25, 12, 2, 'o'); // H 막다른 길(큰 진흙)
  c.rect(37, 12, 3, 2, ':'); // 디딤돌
  c.rect(14, 8, 7, 2, 'o'); // 짧은 막다른 길
  // 연잎
  for (const [x, y] of [[9, 7], [18, 13], [28, 8], [35, 21], [10, 19], [27, 15], [16, 27 - 1], [37, 5]]) c.put(x, y, x % 2 ? 'l' : '@');
  // 물가 길
  c.path([[0, 12], [5, 12]]);
  c.path([[40, 12], [41, 12], [41, 15], [45, 15]]);
  c.put(3, 9, 'n').put(42, 9, 'r').put(3, 20, 'u').put(42, 21, 'u');
  return {
    id: 'slough',
    grass: 'dark',
    rows: c.rows(),
    looks: [{ x: 3, y: 9, text: 'slough_sign' }],
    places: {
      slough_west: [3, 12], respawn_slough: [3, 14], slough_edge: [7, 12], pliable_sink: [8, 13], pliable_out: [3, 13],
      hidden_well_spot: [16, 23], help_approach: [34, 12], slough_boss_spot: [36, 14], help_spot: [42, 12],
      help_reach: [40, 13], slough_shore: [41, 13], slough_east: [43, 15],
    },
    warps: [
      ...[[0, 12], [0, 13]].map(([x, y]) => ({ x, y, to: 'plain_east' })),
      ...[[45, 15], [45, 16]].map(([x, y]) => ({ x, y, to: 'crossroads_west' })),
    ],
    spawns: [
      { monster: 'mud_blob', x: 12, y: 8, after: 'slough' },
      { monster: 'mud_blob', x: 18, y: 4, after: 'slough' },
      { monster: 'mud_blob', x: 23, y: 12, after: 'slough' },
      { monster: 'mud_blob', x: 28, y: 19, after: 'slough' },
      { monster: 'mud_blob', x: 7, y: 18, after: 'slough' },
      { monster: 'mud_blob', x: 12, y: 23, after: 'slough' },
      { monster: 'mud_blob', x: 19, y: 8, after: 'slough' },
      { monster: 'mud_big', x: 31, y: 25, after: 'slough' },
    ],
  };
}

/** 갈림길: 세속현자가 서 있는 곳. 북쪽 길은 도덕 마을(시내산 너머), 동쪽 길은 좁은 문 */
function crossroads() {
  const c = canvas(40, 30, ',');
  c.border('#', 2);
  c.path([[0, 14], [39, 14]]);
  c.path([[18, 14], [18, 2]]);
  // 세속현자 앞은 숲이 길을 좁힌다(지나가면 꼭 만난다)
  c.rect(6, 4, 8, 9, '#').rect(6, 17, 8, 9, '#');
  // 북쪽 끝: 산이 보이는 바위
  c.rect(10, 2, 7, 3, 'W').rect(21, 2, 7, 3, 'W');
  c.put(21, 6, 'n').put(30, 8, 'r').put(33, 20, 'r').put(26, 22, 'u').put(16, 20, 'p').put(35, 9, 'v');
  return {
    id: 'crossroads',
    rows: c.rows(),
    stamps: [
      ['tree_green', 24, 17],
      ['tree_blossom', 29, 3],
      ['tree_green', 33, 23],
    ],
    looks: [
      { x: 21, y: 6, text: 'crossroads_sign' },
      { x: 18, y: 2, text: 'crossroads_mountain' },
    ],
    places: {
      crossroads_west: [2, 14], respawn_crossroads: [3, 15], wiseman_spot: [15, 12], wiseman_meet: [10, 14],
      crossroads_back: [18, 9], crossroads_east: [37, 14], morality_road: [18, 4],
    },
    warps: [
      ...[[0, 14], [0, 15]].map(([x, y]) => ({ x, y, to: 'slough_east' })),
      ...[[39, 14], [39, 15]].map(([x, y]) => ({ x, y, to: 'gate_west' })),
    ],
    spawns: [
      { monster: 'gloom', x: 28, y: 12, after: 'gate' },
      { monster: 'gloom', x: 32, y: 17, after: 'gate' },
    ],
  };
}

/** 시내산: 세속현자의 지름길. 산이 머리 위로 기울고 불이 떨어진다. 출구는 없다(전도자가 데리고 나간다) */
function sinai() {
  const c = canvas(32, 30, 'o');
  c.border('#', 2);
  c.rect(2, 2, 28, 7, 'W');
  c.rect(5, 9, 22, 3, 'k');
  c.path([[15, 27], [15, 9]], 'd');
  for (const [x, y] of [[8, 14], [22, 13], [11, 19], [20, 21], [6, 24], [25, 25], [9, 10], [23, 10]]) c.put(x, y, 'R');
  return {
    id: 'sinai',
    rows: c.rows(),
    looks: [{ x: 15, y: 9, text: 'sinai_cliff' }],
    places: { sinai_foot: [15, 26], respawn_sinai: [16, 26], sinai_top: [15, 12], sinai_evangelist_in: [16, 27], sinai_evangelist: [16, 14] },
    warps: [],
    spawns: [
      { monster: 'sinai_flame', x: 12, y: 16, after: 'sinai' },
      { monster: 'sinai_flame', x: 19, y: 18, after: 'sinai' },
      { monster: 'sinai_flame', x: 13, y: 22, after: 'sinai' },
    ],
  };
}

/** 좁은 문: 들판을 가로질러 벽의 문까지. 북쪽 바알세불의 성에서 화살이 쏟아진다. 문 안쪽 길 동쪽 끝이 해석자의 집 */
function gate() {
  const c = canvas(44, 28, ',');
  c.border('#', 2);
  c.path([[0, 13], [33, 13]]);
  c.path([[35, 13], [43, 13]]);
  // 바알세불의 성(안뜰은 궁수 자리, 들어갈 수 없다)
  c.rect(20, 2, 13, 6, 'B').rect(22, 3, 9, 3, 'k');
  // 벽과 문
  c.rect(34, 2, 1, 24, 'W');
  c.put(12, 10, 'r').put(9, 17, 'u').put(5, 8, 'p').put(26, 20, 'r').put(30, 17, 'u').put(39, 8, 'v').put(40, 19, 'u');
  return {
    id: 'gate',
    rows: c.rows(),
    stamps: [
      ['tree_green', 7, 3],
      ['tree_green', 37, 19],
      ['tree_blossom', 38, 3],
    ],
    looks: [{ x: 34, y: 12, text: 'gate_sign' }],
    places: {
      gate_west: [2, 13], respawn_gate: [4, 14], gate_field_entry: [16, 13], archer_1: [23, 4], archer_2: [26, 4], archer_3: [29, 4],
      gate_door: [33, 13], goodwill_spot: [36, 12], gate_inside: [36, 14], gate_east: [41, 13],
    },
    warps: [
      ...[[0, 13], [0, 14]].map(([x, y]) => ({ x, y, to: 'crossroads_east' })),
      ...[[43, 13], [43, 14]].map(([x, y]) => ({ x, y, to: 'interp_yard' })),
    ],
    spawns: [
      { monster: 'gloom', x: 9, y: 11, after: 'gate' },
      { monster: 'gloom', x: 11, y: 16, after: 'gate' },
    ],
  };
}

export default [city(), plain(), slough(), crossroads(), sinai(), gate()];
