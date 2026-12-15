// 6단계 지역: 안일의 들·이득의 언덕(사심·데마, 은광 구덩이) → 의심의 성(샛길 초원, 거인 절망) → 기쁨의 산(목자, 망원경)
// → 자만의 나라(무지·작은 믿음·아첨꾼·무신론자) → 마법의 땅(졸음) → 쁄라 땅·죽음의 강·천성 문.
import { canvas } from '../lib.mjs';

const MARKS = {
  Y: { terrain: 'sand', prop: 'rock', solid: true }, // 소금 기둥
  Z: { terrain: 'soil', prop: 'campfire', solid: true },
  S: { terrain: 'floor_slate', prop: 'sack', solid: true },
  Q: { terrain: 'floor_slate', prop: 'barrel', solid: true },
  T: { terrain: 'grass', prop: 'stump', solid: true }, // 정자 자리
};

/**
 * 안일의 들과 이득의 언덕: 서쪽 들판(사심) → 북쪽 은광 언덕(데마, 들어가면 북서쪽 구덩이) → 소금 기둥 → 생명수 강가 풀밭
 * → 길이 거칠어지는 곳의 담(샛길 초원은 북쪽, 의심의 성으로) → 동쪽 길(약속을 되찾은 뒤 기쁨의 산으로)
 */
function lucre() {
  const c = canvas(64, 28, '#');
  c.rect(0, 8, 20, 12, ',');
  c.path([[0, 13], [63, 13]]);
  // 이득의 언덕과 은광
  c.rect(22, 4, 10, 9, 'o');
  c.put(23, 5, 'R').put(30, 6, 'R').put(24, 9, 'R');
  // 소금 기둥
  c.rect(34, 8, 6, 5, ':');
  c.put(36, 9, 'Y');
  // 생명수 강과 풀밭
  c.rect(40, 15, 14, 2, ',');
  c.rect(40, 17, 14, 3, '~');
  c.rect(40, 20, 14, 5, ',');
  c.put(43, 18, 'l').put(48, 17, '@').put(51, 19, 'l');
  // 길이 거칠어진다 + 샛길 초원(북쪽, 담의 틈)
  c.rect(54, 13, 10, 2, 'd');
  c.rect(52, 0, 6, 12, ',');
  c.put(54, 12, 'd').put(55, 12, 'd');
  c.put(58, 12, 'n');
  // 사람들이 기다리는 숨은 터
  c.rect(16, 23, 6, 3, '.');
  c.put(7, 10, 'u').put(15, 17, 'v').put(4, 18, 'p').put(18, 9, 'u');
  return {
    id: 'lucre',
    rows: c.rows(),
    marks: MARKS,
    stamps: [
      ['tree_green', 42, 21],
      ['tree_blossom', 48, 21],
      ['tree_green', 9, 15],
    ],
    looks: [
      { x: 36, y: 9, text: 'lot_pillar' },
      { x: 23, y: 5, text: 'lucre_mine' },
      { x: 58, y: 12, text: 'stile_sign' },
    ],
    places: {
      lucre_west: [1, 13], respawn_lucre: [2, 14], byends_meet: [10, 13], byends_spot: [12, 12],
      byends_home: [17, 24], money_home: [19, 24],
      demas_meet: [26, 13], demas_spot: [26, 11], mine_mouth: [26, 6],
      pillar_spot: [36, 11], meadow_spot: [46, 15],
      stile_spot: [54, 13], stile_back: [57, 14], meadow_top: [54, 1], lucre_east: [62, 13],
    },
    warps: [
      ...[[0, 13], [0, 14]].map(([x, y]) => ({ x, y, to: 'fair_east' })),
      ...[[54, 0], [55, 0]].map(([x, y]) => ({ x, y, to: 'castle_meadow', need: 'bypath' })),
      ...[[63, 13], [63, 14]].map(([x, y]) => ({ x, y, to: 'delectable_west', need: 'road_regained' })),
    ],
  };
}

/** 은광 속 구덩이: 이벤트로만 들어가고 나온다(쓰러지면 구덩이 안에서 깨어난다) */
function mine() {
  const c = canvas(14, 8, '#');
  c.rect(1, 1, 12, 6, 'd');
  c.put(4, 1, 'K').put(11, 6, 'K').put(8, 3, 'K');
  return {
    id: 'mine',
    rows: c.rows(),
    places: { mine_in: [2, 3], respawn_mine: [2, 4], ghost_1: [7, 2], ghost_2: [10, 5], ghost_3: [6, 5] },
    warps: [],
  };
}

/**
 * 의심의 성: 남쪽 샛길 초원(헛된 자신감의 구덩이) → 성벽 밑 비 피할 곳에서 붙잡힌다.
 * 성 안은 서로 떨어진 방들(지하 감옥 / 복도·창고 / 마당 / 거인의 방). 약속의 열쇠로 문마다 이벤트가 옮겨 준다
 */
function castle() {
  const c = canvas(40, 34, '#');
  c.rect(0, 22, 40, 12, ',');
  c.path([[19, 33], [19, 24]]);
  c.rect(7, 26, 3, 3, 'o');
  c.put(8, 27, 'R');
  // 성
  c.rect(6, 2, 28, 20, 'N');
  c.rect(8, 4, 5, 4, 'k'); // 지하 감옥
  c.put(8, 4, 'S');
  c.rect(16, 4, 12, 3, 'g'); // 복도
  c.rect(21, 7, 1, 1, 'g');
  c.rect(20, 8, 3, 3, 'k'); // 창고
  c.put(20, 10, 'Q').put(22, 8, 'S');
  c.rect(29, 4, 4, 3, 'f'); // 거인의 방
  c.rect(8, 12, 24, 8, '+'); // 마당
  c.put(12, 17, 'Q').put(27, 13, 'Q');
  c.put(4, 24, 'u').put(30, 27, 'u').put(34, 30, 'p').put(13, 31, 'u');
  return {
    id: 'castle',
    rows: c.rows(),
    marks: MARKS,
    looks: [
      { x: 8, y: 27, text: 'vain_pit' },
      { x: 8, y: 4, text: 'castle_cell' },
      { x: 22, y: 8, text: 'castle_bones' },
    ],
    places: {
      castle_meadow: [19, 32], vain_spot: [10, 28], shelter_spot: [20, 23],
      cell_in: [10, 6], cell_hopeful: [11, 6], cell_door: [12, 5], despair_cell: [10, 5],
      corridor_in: [17, 5], hopeful_corridor: [17, 6], hall_door: [26, 5], cellar_spot: [21, 9],
      shade_1: [21, 5], shade_2: [24, 6],
      yard_in: [10, 13], hopeful_hall: [10, 14], giant_spot: [24, 15], castle_gate: [20, 18],
      despair_home: [30, 5], diffidence_home: [31, 5],
      respawn_castle: [18, 5],
    },
    warps: [[19, 33], [20, 33]].map(([x, y]) => ({ x, y, to: 'meadow_top' })),
  };
}

/** 기쁨의 산: 정원·포도원·샘. 목자들 → 오류의 언덕(낭떠러지)·조심의 산(무덤)·옆길 문 → 맑음이라는 언덕 꼭대기(망원경) */
function delectable() {
  const c = canvas(52, 30, '#');
  c.rect(0, 4, 52, 24, ',');
  c.path([[0, 15], [20, 15], [20, 9], [38, 9], [38, 15], [51, 15]]);
  c.rect(14, 5, 4, 3, '~');
  c.put(15, 6, '@');
  // 오류의 언덕
  c.rect(22, 1, 6, 3, 'W');
  // 조심의 산(무덤)
  c.rect(29, 2, 7, 4, 'o');
  c.put(30, 3, 'R').put(32, 4, 'R').put(34, 3, 'R');
  // 옆길 문(산비탈)
  c.rect(42, 3, 5, 3, 'W');
  // 맑음 언덕
  c.path([[44, 16], [44, 21]]);
  c.rect(41, 21, 7, 4, '.');
  for (const [x, y] of [[4, 8], [6, 9], [9, 20], [26, 19], [30, 22], [33, 12], [25, 13], [12, 24]]) c.put(x, y, '*');
  c.put(8, 11, 'v').put(10, 11, 'v').put(12, 11, 'v').put(27, 20, 'v').put(29, 20, 'v').put(5, 23, 'u');
  return {
    id: 'delectable',
    rows: c.rows(),
    grass: 'light',
    stamps: [
      ['tree_blossom', 2, 18],
      ['tree_green', 33, 18],
      ['tree_blossom', 6, 4],
    ],
    looks: [
      { x: 24, y: 3, text: 'error_cliff' },
      { x: 32, y: 4, text: 'caution_tombs' },
      { x: 44, y: 5, text: 'hell_door' },
    ],
    places: {
      delectable_west: [1, 15], respawn_delectable: [2, 16], shepherds_meet: [12, 15],
      shep_1: [13, 13], shep_2: [15, 13], shep_3: [17, 13], shep_4: [11, 13],
      error_spot: [24, 5], caution_spot: [32, 7], hell_spot: [44, 7], clear_top: [44, 22],
      delectable_east: [50, 15],
    },
    warps: [
      ...[[0, 15], [0, 16]].map(([x, y]) => ({ x, y, to: 'lucre_east' })),
      ...[[51, 15], [51, 16]].map(([x, y]) => ({ x, y, to: 'conceit_west', need: 'gate_seen' })),
    ],
  };
}

/** 자만의 나라: 작은 굽은 길(무지) → 죽은 사람의 골목(강도) → 갈림길(아첨꾼, 남동쪽 그물) → 무신론자 */
function conceit() {
  const c = canvas(60, 24, '#');
  c.rect(0, 6, 60, 12, ',');
  c.path([[0, 11], [59, 11]]);
  c.path([[8, 2], [8, 11]], '=', 1); // 자만의 나라에서 내려오는 굽은 길
  c.rect(6, 2, 5, 2, '.');
  // 죽은 사람의 골목(나무가 우거져 어둡다)
  c.replace([','], '#', 18, 6, 9, 2).replace([','], '#', 18, 16, 9, 2);
  // 아첨꾼의 갈림길(남동쪽으로 휘는 넓은 길)
  c.path([[36, 12], [36, 16], [47, 16]]);
  // 숨은 터
  c.rect(2, 20, 10, 3, '.');
  c.put(14, 8, 'u').put(29, 15, 'u').put(40, 7, 'v').put(52, 15, 'p').put(31, 8, 'r');
  return {
    id: 'conceit',
    rows: c.rows(),
    stamps: [
      ['tree_green', 12, 13],
      ['tree_green', 53, 6],
    ],
    looks: [],
    places: {
      conceit_west: [1, 11], respawn_conceit: [2, 12], ignorance_meet: [9, 11], ignorance_spot: [8, 7],
      lane_spot: [21, 11], thief_1: [24, 9], thief_2: [25, 14], thief_3: [19, 14],
      flatterer_meet: [33, 11], flatterer_spot: [35, 9], net_spot: [45, 16], shining_net: [43, 16], fork_back: [37, 11],
      atheist_meet: [47, 11], atheist_spot: [50, 10], conceit_east: [58, 11],
      ignorance_home: [3, 21], flatterer_home: [6, 21], atheist_home: [9, 21],
    },
    warps: [
      ...[[0, 11], [0, 12]].map(([x, y]) => ({ x, y, to: 'delectable_east' })),
      ...[[59, 11], [59, 12]].map(([x, y]) => ({ x, y, to: 'enchanted_west', need: 'atheist_met' })),
    ],
  };
}

/** 마법의 땅: 무거운 공기, 길가에 쉬어 가라는 정자 셋(가까이 가면 졸음이 빨리 찬다). 동쪽 끝이 쁄라 */
function enchanted() {
  const c = canvas(64, 20, '#');
  c.rect(0, 4, 64, 12, ',');
  c.path([[0, 9], [63, 9]]);
  for (const [x, y] of [[16, 6], [32, 12], [48, 6]]) c.rect(x - 1, y - 1, 3, 3, '.').put(x, y, 'T');
  c.put(8, 13, 'u').put(24, 6, 'u').put(40, 13, 'u').put(56, 5, 'u').put(27, 14, 'p');
  return {
    id: 'enchanted',
    rows: c.rows(),
    grass: 'dark',
    marks: MARKS,
    looks: [
      { x: 16, y: 6, text: 'enchanted_arbor' },
      { x: 32, y: 12, text: 'enchanted_arbor' },
      { x: 48, y: 6, text: 'enchanted_arbor' },
    ],
    places: {
      enchanted_west: [1, 9], respawn_enchanted: [3, 10], enchanted_enter: [5, 9],
      arbor_e1: [16, 7], arbor_e2: [32, 11], arbor_e3: [48, 7],
      enchanted_end: [58, 9], enchanted_east: [62, 9],
    },
    warps: [
      ...[[0, 9], [0, 10]].map(([x, y]) => ({ x, y, to: 'conceit_east' })),
      ...[[63, 9], [63, 10]].map(([x, y]) => ({ x, y, to: 'beulah_west', need: 'enchanted_done' })),
    ],
  };
}

/** 쁄라 땅: 꽃과 포도원 → 죽음의 강(다리 없음) → 건너편 천성 앞뜰과 문 */
function beulah() {
  const c = canvas(60, 30, '#');
  c.rect(0, 4, 40, 22, ',');
  c.path([[0, 12], [39, 12]]);
  c.rect(40, 0, 6, 30, '~');
  c.rect(46, 2, 6, 26, '+');
  c.rect(52, 0, 8, 30, 'C');
  c.rect(53, 3, 6, 24, '+');
  c.put(52, 13, '+').put(52, 14, '+');
  for (const [x, y] of [[4, 7], [7, 8], [11, 17], [15, 20], [22, 7], [26, 18], [31, 9], [34, 21], [18, 9]]) c.put(x, y, '*');
  for (const x of [8, 10, 12, 14]) c.put(x, 15, 'v');
  c.put(43, 6, 'l').put(42, 20, '@');
  return {
    id: 'beulah',
    rows: c.rows(),
    grass: 'light',
    stamps: [
      ['tree_blossom', 20, 15],
      ['tree_blossom', 28, 4],
      ['fountain', 47, 6],
    ],
    looks: [{ x: 52, y: 10, text: 'celestial_wall' }],
    places: {
      beulah_west: [1, 12], respawn_beulah: [2, 13], beulah_enter: [6, 12], bell_spot: [37, 24],
      river_bank: [37, 12], shining_bank_1: [38, 10], shining_bank_2: [38, 15],
      far_bank: [47, 13], hopeful_far: [47, 15], shining_far_1: [49, 11], shining_far_2: [49, 16],
      celestial_gate: [51, 13], gate_in: [55, 13], city_center: [56, 14], ignorance_bank: [36, 17],
    },
    warps: [[0, 12], [0, 13]].map(([x, y]) => ({ x, y, to: 'enchanted_east' })),
  };
}

export default [lucre(), mine(), castle(), delectable(), conceit(), enchanted(), beulah()];
