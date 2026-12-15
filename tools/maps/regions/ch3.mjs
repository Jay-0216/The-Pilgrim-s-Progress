// 5단계 지역: 고난의 언덕 → 아름다운 궁전(사자 길) → 겸손의 골짜기(아볼루온) → 사망의 그늘 골짜기(어둠) → 허영의 시장(신실·재판).
import { canvas } from '../lib.mjs';

const MARKS = {
  G: { terrain: 'floor_stone', prop: 'doormat' },
  D: { terrain: 'floor_wood', prop: 'doormat' },
  V: { terrain: 'wall_cream', prop: 'window' },
  Z: { terrain: 'soil', prop: 'campfire', solid: true },
  T: { terrain: 'floor_wood', prop: 'plant', solid: true },
  H: { terrain: 'floor_wood', prop: 'chair' },
  S: { terrain: 'plaza', prop: 'sack', solid: true },
  A: { terrain: 'plaza', prop: 'basket', solid: true },
  O: { terrain: 'plaza', prop: 'pot', solid: true },
  Q: { terrain: 'plaza', prop: 'barrel', solid: true },
  X: { terrain: 'plaza', prop: 'crate', solid: true },
};

/**
 * 고난의 언덕: 언덕 아래 세 갈래(위험·멸망·고난). 가운데 고난의 길만 절벽 사이로 꼭대기에 닿는다.
 * 중턱 정자, 길옆 틈에서 돌이 굴러 내려온다. 꼭대기에서 동쪽 길이 궁전으로
 */
function hill() {
  const c = canvas(44, 36, '#');
  c.rect(0, 25, 18, 9, ',');
  c.path([[0, 29], [12, 29]]);
  // 언덕(절벽)과 고난의 길
  c.rect(14, 2, 18, 24, 'W');
  c.path([[15, 26], [15, 21], [20, 21], [20, 15], [17, 15], [17, 9], [23, 9], [23, 4]], 'd');
  c.rect(18, 13, 5, 4, 'd'); // 정자 터
  c.rect(22, 3, 10, 3, 'd'); // 꼭대기
  c.put(14, 23, 'd').put(22, 21, 'd').put(19, 11, 'd'); // 돌이 굴러 나오는 틈
  c.path([[31, 3], [43, 3]]);
  // 위험의 길(북서 숲, 막다른 곳)
  c.path([[5, 25], [5, 12]]);
  c.rect(2, 7, 9, 5, ',');
  // 멸망의 길(동쪽 바닥, 어두운 바위 땅)
  c.path([[17, 31], [33, 31]]);
  c.rect(33, 27, 9, 6, 'o');
  c.put(35, 28, 'R').put(38, 31, 'R').put(40, 28, 'R').put(36, 32, 'R');
  // 숨은 터(겁쟁이·불신이 기다리는 곳)
  c.rect(36, 8, 4, 3, '.');
  c.put(7, 26, 'n').put(14, 27, 'n').put(17, 33, 'n').put(3, 31, 'u').put(9, 33, 'p').put(3, 11, 'u');
  return {
    id: 'hill',
    rows: c.rows(),
    stamps: [['bench', 21, 13]],
    looks: [
      { x: 7, y: 26, text: 'hill_sign_danger' },
      { x: 14, y: 27, text: 'hill_sign_difficulty' },
      { x: 17, y: 33, text: 'hill_sign_destruction' },
    ],
    places: {
      hill_foot_in: [1, 29], respawn_hill: [2, 30], hill_junction: [11, 29], formalist_hill: [9, 28], hypocrisy_hill: [10, 30],
      danger_end: [6, 8], destruction_end: [39, 30], arbor_spot: [19, 14], arbor_rest: [20, 15],
      hill_top: [25, 4], timorous_spot: [27, 4], mistrust_spot: [28, 5], hill_top_east: [41, 3],
      timorous_home: [37, 9], mistrust_home: [38, 9],
      boulder_1: [14, 23], boulder_2: [22, 21], boulder_3: [19, 11],
    },
    warps: [
      ...[[0, 29], [0, 30]].map(([x, y]) => ({ x, y, to: 'cross_east' })),
      ...[[43, 3], [43, 4]].map(([x, y]) => ({ x, y, to: 'palace_west', need: 'scroll_safe' })),
    ],
    spawns: [
      { monster: 'gloom', x: 4, y: 9, after: 'hill' },
      { monster: 'gloom', x: 8, y: 10, after: 'hill' },
      { monster: 'gloom', x: 36, y: 30, after: 'hill' },
      { monster: 'gloom', x: 39, y: 28, after: 'hill' },
    ],
  };
}

/**
 * 아름다운 궁전: 서쪽 길 가운데로 걸으면 사슬에 묶인 사자 둘이 닿지 않는다. 문지기 경계의 문을 지나면 궁전 안.
 * 안: 큰 방(서재·식탁) → 동쪽 위 평안의 방(침대·창) / 동쪽 아래 무기고. 무기고에서 갑옷을 받아야 동쪽 문이 열린다
 */
function palace() {
  const c = canvas(44, 30, '#');
  c.rect(0, 12, 6, 7, ',');
  c.path([[0, 14], [20, 14]], '=', 3);
  // 사자 우리(길에서 한 줄 숲 너머 빈터: 사슬이 길 가장자리까지만 닿는다)
  c.rect(10, 11, 3, 2, ',');
  c.rect(14, 18, 3, 2, ',');
  c.rect(18, 12, 3, 2, '+'); // 문지기 자리
  // 궁전
  c.rect(21, 4, 23, 23, 'C');
  c.put(21, 15, 'G');
  c.rect(23, 6, 19, 19, 'f');
  c.rect(33, 6, 1, 19, 'C');
  c.put(33, 10, 'f').put(33, 20, 'f');
  c.rect(34, 15, 8, 1, 'C');
  c.put(38, 15, 'f');
  c.put(37, 5, 'V').put(27, 5, 'V').put(41, 13, 'T').put(23, 24, 'T').put(31, 9, 'H');
  c.put(41, 22, 'D');
  return {
    id: 'palace',
    rows: c.rows(),
    marks: MARKS,
    stamps: [
      ['bookshelf', 23, 6],
      ['bookshelf', 25, 6],
      ['table', 28, 15],
      ['rug_blue', 27, 18, { walkable: true }],
      ['bed_blue', 40, 6],
      ['fireplace', 35, 6],
      ['weapon_rack', 35, 23],
      ['weapon_rack', 38, 23],
    ],
    looks: [
      { x: 37, y: 5, text: 'palace_window' },
      { x: 23, y: 6, text: 'palace_records' },
      { x: 35, y: 23, text: 'palace_armory' },
    ],
    places: {
      palace_west: [1, 15], respawn_palace: [2, 16], lions_meet: [5, 15], lion_1: [11, 12], lion_2: [15, 18],
      watchful_spot: [19, 12], palace_gate: [20, 15],
      hall_in: [24, 15], sisters_meet: [25, 15], discretion_spot: [26, 12], prudence_spot: [27, 20], piety_spot: [30, 12], charity_spot: [31, 20],
      study_spot: [24, 9], chamber_bed: [39, 8], armory_spot: [37, 20], palace_exit: [40, 22],
    },
    warps: [
      ...[[0, 14], [0, 15], [0, 16]].map(([x, y]) => ({ x, y, to: 'hill_top_east' })),
      { x: 21, y: 15, to: 'hall_in', need: 'palace_admitted' },
      { x: 41, y: 22, to: 'humiliation_west', need: 'palace_armed' },
    ],
  };
}

/** 겸손의 골짜기: 가파른 내리막 끝의 넓은 골짜기에서 아볼루온이 길을 막는다 */
function humiliation() {
  const c = canvas(44, 28, '#');
  c.path([[0, 6], [8, 6], [8, 13], [14, 13]]);
  c.rect(13, 8, 22, 13, ',');
  c.path([[34, 13], [43, 13]]);
  c.put(16, 9, 'r').put(32, 19, 'r').put(15, 19, 'u').put(33, 9, 'u');
  return {
    id: 'humiliation',
    rows: c.rows(),
    places: { humiliation_west: [1, 6], respawn_humiliation: [2, 7], apollyon_meet: [17, 14], apollyon_spot: [27, 14], humiliation_east: [41, 13] },
    warps: [
      ...[[0, 6], [0, 7]].map(([x, y]) => ({ x, y, to: 'palace_exit' })),
      ...[[43, 13], [43, 14]].map(([x, y]) => ({ x, y, to: 'shadow_west' })),
    ],
  };
}

/** 사망의 그늘 골짜기: 오른쪽은 깊은 도랑, 왼쪽은 수렁. 좁은 길 가운데 지옥 입구. 어둡다(동틀 때까지 빛 반경) */
function shadow() {
  const c = canvas(56, 20, '~');
  c.rect(0, 0, 56, 2, '#').rect(0, 18, 56, 2, '#');
  c.rect(0, 8, 56, 4, 'o');
  // 좁아지는 곳
  for (let x = 16; x < 24; x++) c.put(x, 8, 'R').put(x, 11, 'R');
  for (let x = 33; x < 40; x++) c.put(x, 8, 'R').put(x, 11, 'R');
  c.put(27, 7, 'Z').put(29, 7, 'Z').put(28, 12, 'Z');
  // 교황과 이교도의 굴
  c.rect(49, 5, 4, 3, 'o');
  c.put(50, 5, 'R').put(52, 5, 'R');
  return {
    id: 'shadow',
    rows: c.rows(),
    marks: MARKS,
    looks: [
      { x: 27, y: 7, text: 'shadow_pit' },
      { x: 50, y: 5, text: 'shadow_cave' },
    ],
    places: {
      shadow_west: [1, 9], respawn_shadow: [2, 10], shadow_enter: [5, 9],
      shadow_mid1: [12, 9], shadow_mid2: [26, 10], shadow_mid3: [41, 9],
      fiend_a1: [15, 10], fiend_a2: [9, 8], fiend_b1: [30, 9], fiend_b2: [25, 8], fiend_c1: [44, 10], fiend_c2: [38, 9],
      dawn_spot: [46, 9], shadow_east: [53, 9],
    },
    warps: [
      ...[[0, 9], [0, 10]].map(([x, y]) => ({ x, y, to: 'humiliation_east' })),
      ...[[55, 9], [55, 10]].map(([x, y]) => ({ x, y, to: 'fair_west' })),
    ],
  };
}

/**
 * 허영의 시장: 서쪽 길(신실을 만나고, 수다쟁이, 전도자의 경고) → 성문 → 장터 광장(가게들) → 북쪽 재판정 / 남서쪽 우리.
 * 동쪽 성문 밖이 6단계(사심)
 */
function fair() {
  const c = canvas(60, 36, '#');
  c.rect(0, 13, 31, 10, ',');
  c.path([[0, 17], [33, 17]]);
  c.rect(2, 2, 3, 2, '.'); // 숨은 터(신실·소망이 기다리는 곳)
  c.rect(7, 2, 3, 2, '.');
  // 성벽과 장터
  c.rect(31, 2, 29, 32, 'B');
  c.rect(33, 4, 25, 28, '+');
  c.put(31, 17, '+').put(32, 17, '+').put(31, 18, '+').put(32, 18, '+');
  c.put(58, 17, '+').put(59, 17, '+').put(58, 18, '+').put(59, 18, '+');
  // 재판정(북쪽 높은 자리)
  c.rect(40, 4, 11, 4, 'k');
  // 우리(남서쪽, 막힌 구석에 숨은 편지)
  c.rect(33, 25, 8, 1, 'B').rect(40, 25, 1, 7, 'B');
  c.put(36, 25, '+');
  // 가게
  for (const [x, y] of [[36, 10], [37, 10], [46, 11], [53, 10], [53, 11]]) c.put(x, y, 'S');
  for (const [x, y] of [[38, 10], [47, 11], [54, 13]]) c.put(x, y, 'A');
  for (const [x, y] of [[35, 21], [56, 22], [49, 22]]) c.put(x, y, 'Q');
  for (const [x, y] of [[44, 22], [45, 22], [56, 6]]) c.put(x, y, 'X');
  c.put(15, 14, 'u').put(22, 20, 'r').put(28, 21, 'v').put(6, 21, 'p');
  return {
    id: 'fair',
    rows: c.rows(),
    marks: MARKS,
    stamps: [
      ['counter', 35, 9],
      ['goods_shelf', 44, 10],
      ['counter', 52, 9],
      ['fountain', 45, 16],
      ['tree_green', 10, 19],
      ['tree_blossom', 24, 13],
    ],
    looks: [
      { x: 45, y: 16, text: 'fair_fountain' },
      { x: 44, y: 10, text: 'fair_goods' },
    ],
    places: {
      fair_west: [1, 17], respawn_fair: [2, 18], faithful_meet: [8, 17], faithful_road: [14, 17], hero_fall: [12, 18],
      faithful_home: [3, 2], hopeful_home: [8, 2],
      talkative_meet: [19, 17], talkative_spot: [21, 15], evangelist_fair: [27, 17], evangelist_fair_spot: [29, 16],
      fair_gate: [32, 17], fair_square: [42, 17], merchant_1: [36, 12], merchant_2: [45, 13], merchant_3: [52, 14],
      guard_1: [40, 14], guard_2: [44, 20], guard_3: [48, 15], guard_4: [41, 21],
      court_hero: [45, 7], court_faithful: [46, 7], hategood_spot: [45, 5],
      cage_in: [36, 28], cage_faithful: [37, 28], letter_spot: [34, 31],
      fair_escape: [55, 26], hopeful_meet_spot: [55, 24], fair_east: [57, 17],
    },
    warps: [
      ...[[0, 17], [0, 18]].map(([x, y]) => ({ x, y, to: 'shadow_east' })),
      ...[[59, 17], [59, 18]].map(([x, y]) => ({ x, y, to: 'lucre_west', need: 'verdict' })),
    ],
  };
}

export default [hill(), palace(), humiliation(), shadow(), fair()];
