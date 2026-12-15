// 4단계 지역: 해석자의 집(퍼즐 방 여섯 칸) → 십자가와 무덤(짐이 떨어지는 곳) → 언덕 아래(잠꾸러기 셋, 형식주의와 위선).
// 해석자의 집 방문은 잠긴 문(warp need): 방마다 풀어야 다음 방으로 넘어간다. 한 번 열린 문은 계속 열려 있다.
import { canvas } from '../lib.mjs';

// 실내 소품(바닥 지형 위 한 칸 그림)
const FLOOR_MARKS = {
  F: { terrain: 'wall_cream', prop: 'frame' },
  V: { terrain: 'wall_cream', prop: 'window' },
  X: { terrain: 'floor_stone', prop: 'crate', solid: true },
  Q: { terrain: 'floor_stone', prop: 'barrel', solid: true },
  O: { terrain: 'floor_stone', prop: 'pot', solid: true },
  H: { terrain: 'floor_wood', prop: 'chair' },
  T: { terrain: 'floor_wood', prop: 'plant', solid: true },
  Z: { terrain: 'floor_slate', prop: 'campfire', solid: true },
  Y: { terrain: 'floor_slate', prop: 'sack', solid: true },
  D: { terrain: 'floor_wood', prop: 'doormat' },
  G: { terrain: 'floor_stone', prop: 'doormat' },
  J: { terrain: 'floor_slate', prop: 'doormat' },
};

/**
 * 해석자의 집. 서쪽 마당에서 문을 두드리면 안으로 들어간다.
 * 방: ① 그림 방 → ② 먼지 방(물동이 찾기) → ③ 성급과 참음(물음) → ④ 불 방(벽 뒤를 찾기) → ⑤ 궁전 문(싸움) → ⑥ 쇠창살과 꿈 → 십자가로
 */
function interpreter() {
  const c = canvas(50, 32, 'C');
  // 마당
  c.rect(0, 0, 10, 32, '#');
  c.rect(1, 11, 9, 10, ',');
  c.path([[0, 15], [8, 15]]);
  c.put(3, 12, 'u').put(7, 19, 'u').put(2, 19, 'p').put(8, 12, 'n');
  // ① 그림 방
  c.rect(12, 3, 12, 10, 'f');
  c.put(17, 2, 'F').put(14, 2, 'V').put(21, 2, 'V').put(13, 11, 'T').put(22, 4, 'T').put(15, 7, 'H').put(19, 7, 'H');
  c.put(23, 8, 'D');
  // ② 먼지 방: 구석 물동이는 상자 뒤
  c.rect(26, 3, 12, 10, 'g');
  c.put(34, 9, 'X').put(35, 9, 'X').put(34, 10, 'X').put(34, 11, 'Q').put(27, 11, 'O').put(31, 2, 'V');
  c.put(37, 8, 'G');
  // ③ 성급과 참음
  c.rect(40, 3, 8, 10, 'f');
  c.put(43, 2, 'V').put(46, 4, 'T').put(41, 4, 'T');
  c.put(44, 12, 'D');
  // ④ 불 방: 불 뒤에 안쪽 벽, 동쪽 끝 틈으로 벽 뒤에 간다
  c.rect(36, 16, 12, 13, 'k');
  c.rect(36, 22, 11, 1, 'C');
  c.put(41, 21, 'Z').put(38, 18, 'Y').put(39, 18, 'Y').put(46, 25, 'Y').put(44, 27, 'Y');
  c.put(36, 26, 'J');
  // ⑤ 궁전 문: 넓은 돌바닥
  c.rect(22, 16, 12, 13, 'g');
  c.put(22, 22, 'G');
  // ⑥ 쇠창살 방과 꿈꾸는 사람
  c.rect(12, 16, 8, 13, 'f');
  c.rect(12, 16, 3, 3, 'k');
  c.put(15, 16, 'C').put(15, 17, 'C');
  c.put(12, 22, 'D');
  return {
    id: 'interpreter',
    rows: c.rows(),
    marks: FLOOR_MARKS,
    stamps: [
      ['tree_green', 4, 4],
      ['tree_green', 5, 23],
      ['bookshelf', 28, 3],
      ['bookshelf', 32, 3],
      ['table', 16, 5],
      ['rug_red', 16, 9, { walkable: true }],
      ['rug_green', 42, 7, { walkable: true }],
      ['crown_a', 27, 16],
      ['rug_red', 26, 22, { walkable: true }],
      ['rug_red', 26, 24, { walkable: true }],
      ['bed_blue', 18, 24],
      ['fireplace', 16, 27],
    ],
    looks: [
      { x: 17, y: 2, text: 'interp_portrait' },
      { x: 8, y: 12, text: 'interp_sign' },
      { x: 41, y: 21, text: 'interp_fire' },
      { x: 27, y: 16, text: 'interp_palace' },
    ],
    places: {
      interp_yard: [1, 15], interp_front: [7, 15], respawn_interpreter: [14, 10],
      r1_in: [21, 10], interp_r1_spot: [19, 6],
      r2_in: [27, 8], interp_r2_spot: [30, 6], r2_center: [31, 8], jug_spot: [36, 11],
      r2_dust_1: [29, 9], r2_dust_2: [32, 10], r2_dust_3: [33, 6], r2_dust_4: [30, 11],
      r3_in: [41, 9], interp_r3_spot: [43, 10], passion_spot: [42, 5], patience_spot: [45, 5],
      r4_in: [45, 17], interp_r4_spot: [44, 18], quencher_spot: [40, 20], oil_spot: [41, 23], oil_man_spot: [40, 24],
      r5_in: [32, 25], interp_r5_spot: [31, 27], valiant_spot: [30, 24], palace_door: [28, 19],
      r5_guard_1: [25, 19], r5_guard_2: [28, 20], r5_guard_3: [31, 19],
      r6_in: [18, 22], interp_r6_spot: [16, 21], caged_spot: [13, 17], cage_front: [13, 19], dreamer_spot: [17, 25],
    },
    warps: [
      ...[[0, 15], [0, 16]].map(([x, y]) => ({ x, y, to: 'gate_east' })),
      { x: 23, y: 8, to: 'r2_in', need: 'interp_r1' },
      { x: 37, y: 8, to: 'r3_in', need: 'interp_r2' },
      { x: 44, y: 12, to: 'r4_in', need: 'interp_r3' },
      { x: 36, y: 26, to: 'r5_in', need: 'interp_r4' },
      { x: 22, y: 22, to: 'r6_in', need: 'interp_r5' },
      { x: 12, y: 22, to: 'cross_west', need: 'interp_r6' },
    ],
  };
}

/**
 * 십자가와 무덤: 구원의 담 사이 길. 언덕 위 십자가 앞에서 짐이 떨어져 무덤으로 굴러간다.
 * 동쪽 언덕 아래에 잠꾸러기 셋, 담을 넘어온 형식주의와 위선. 동쪽 끝은 고난의 언덕
 */
function cross() {
  const c = canvas(44, 28, '#');
  // 담 안쪽 길
  c.rect(2, 11, 40, 8, ',');
  c.path([[0, 14], [43, 14]]);
  // 구원의 담(위·아래)
  c.rect(4, 9, 34, 2, 'W');
  c.rect(4, 19, 34, 2, 'W');
  // 담 밖 숨은 터(빛나는 이들·형식주의와 위선이 기다리는 곳, 걸어서는 못 간다)
  c.rect(26, 3, 8, 3, '.');
  c.rect(8, 23, 6, 2, '.');
  // 언덕과 십자가
  c.rect(18, 11, 7, 3, 'o');
  c.put(21, 11, 'M');
  // 무덤: 바위 사이 어두운 입구
  c.rect(19, 17, 5, 2, 'K');
  c.put(21, 17, 'k').put(21, 18, 'k');
  c.put(9, 12, '*').put(13, 17, '*').put(30, 12, 'u').put(35, 17, 'r').put(6, 17, 'u');
  return {
    id: 'cross',
    rows: c.rows(),
    marks: { M: { terrain: 'soil', prop: 'sign', solid: true } },
    stamps: [['tree_blossom', 39, 21], ['tree_green', 2, 21]],
    looks: [
      { x: 21, y: 11, text: 'cross_cross' },
      { x: 21, y: 17, text: 'cross_tomb' },
    ],
    places: {
      cross_west: [2, 14], respawn_cross: [3, 15], cross_spot: [21, 14], sepulchre: [21, 18],
      shining_1: [19, 13], shining_2: [21, 13], shining_3: [23, 13],
      shining_home_1: [27, 4], shining_home_2: [29, 4], shining_home_3: [31, 4],
      sleepers_meet: [32, 15], simple_spot: [31, 17], sloth_spot: [33, 17], presumption_spot: [35, 16],
      formalist_meet: [37, 14], formalist_home: [9, 23], hypocrisy_home: [11, 23], formalist_drop: [36, 12], hypocrisy_drop: [37, 12],
      formalist_wait: [40, 13], hypocrisy_wait: [40, 15], cross_east: [41, 14],
    },
    warps: [
      ...[[0, 14], [0, 15]].map(([x, y]) => ({ x, y, to: 'r6_in' })),
      ...[[43, 14], [43, 15]].map(([x, y]) => ({ x, y, to: 'hill_foot_in' })),
    ],
  };
}

export default [interpreter(), cross()];
