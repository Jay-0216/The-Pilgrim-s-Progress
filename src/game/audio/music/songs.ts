// 합성 배경 음악 곡 데이터. 방향(docs/DIRECTION.md): 마을은 기타·피아노·리코더로 포근하게, 보스·습격은 오케스트라로 웅장하게.
// 가락은 조성 안의 도수(1~7)로 적는다: `5:1` = 5도 한 박, `1'` = 한 옥타브 위, `#7` = 이끎음, `r` = 쉼표. 표기 규칙은 theory.ts.
// 반복마다 악기·편성이 바뀐다(passes·inst 배열). 곡을 고치면 tests/audio.music.test.ts가 마디 길이·음역을 확인한다.
import type { Song } from './composer';

const villageDay: Song = {
  id: 'village_day',
  title: '마을의 봄날',
  key: 65, // F
  mode: 'major',
  bpm: 96,
  beats: 4,
  form: ['A', 'A', 'B', 'A'],
  cycle: 3,
  reverb: 0.3,
  sections: {
    A: {
      chords: ['1', '3', '4', '1', '6', '2', '5', '1'],
      melody: [
        "5:1 3:.5 4:.5 5:1 1':1 | 7:1.5 6:.5 5:2 | 6:1 4:.5 5:.5 6:1 1':1 | 5:3 r:1 | 6:1 1':.5 7:.5 6:1 5:1 | 4:1 5:.5 6:.5 5:1 4:1 | 3:1 2:.5 3:.5 4:1 2:1 | 1:3 r:1",
        "5:1 3:.5 4:.5 5:.5 6:.5 1':1 | 7:1 6:.5 7:.5 5:2 | 6:1 4:.5 5:.5 6:.5 7:.5 1':1 | 5:2 3:1 r:1 | 6:1 1':.5 7:.5 6:1 5:1 | 4:1 5:.5 6:.5 2':1 1':1 | 7:1 6:.5 5:.5 4:1 2:1 | 1:3 r:1",
      ],
    },
    B: {
      chords: ['4', '5', '3', '6', '2', '5', '1', '5^7'],
      melody: ["1':1.5 6:.5 4:2 | 2':1.5 7:.5 5:2 | 3':1 2':.5 1':.5 7:1 5:1 | 6:3 r:1 | 4:1 6:1 2':1 1':.5 7:.5 | 7:1 5:1 2':2 | 1':1 5:.5 6:.5 7:.5 1':1.5 | 2':1 7:1 5:2"],
    },
  },
  parts: [
    { role: 'melody', inst: ['recorder', 'piano', 'recorder'], offset: 12, vel: 0.5 },
    { role: 'melody', inst: 'celesta', offset: 12, harmony: -2, vel: 0.16, passes: [2] },
    { role: 'arp', inst: 'guitar', center: -5, pattern: [0, 2, 1, 2, 3, 2, 1, 2], steps: 2, len: 3, vel: 0.34 },
    { role: 'bass', inst: 'bass', center: -22, pattern: [[0, 0, 1.6], [2, 1, 1.6]], vel: 0.5, passes: [0] },
    { role: 'bass', inst: 'bass', center: -22, pattern: [[0, 0, 1], [1.5, 1, 0.5], [2, 2, 1], [3, 1, 0.9]], vel: 0.48, passes: [1, 2] },
    { role: 'pad', inst: 'piano', center: 9, beats: [0, 2.5], len: 1.2, vel: 0.14, passes: [2] },
    { role: 'pad', inst: 'strings', center: 2, vel: 0.12, passes: [1, 2], sections: ['B'] },
    { role: 'drum', inst: 'shaker', grid: 'oxoxoxox', vel: 0.22, passes: [1, 2] },
    { role: 'drum', inst: 'frame', grid: 'x.......x...o...', vel: 0.36, passes: [2] },
  ],
};

const villageNight: Song = {
  id: 'village_night',
  title: '마을의 밤',
  key: 62, // D
  mode: 'major',
  bpm: 72,
  beats: 3,
  form: ['A', 'B'],
  cycle: 3,
  reverb: 0.5,
  sections: {
    A: {
      chords: ['1', '3', '4', '1', '4', '1', '2', '5'],
      melody: ["3:2 2:.5 1:.5 | 3:1 5:2 | 6:1.5 5:.5 4:1 | 3:3 | 4:1 6:1 1':1 | 7:1.5 6:.5 5:1 | 4:1 5:1 6:1 | 5:3"],
    },
    B: {
      chords: ['6', '3', '4', '1', '2', '5', '1', '1'],
      melody: ["1':2 7:.5 6:.5 | 5:2 3:1 | 4:1 6:1 1':1 | 1':3 | 2':1.5 1':.5 6:1 | 5:1 7:1 2':1 | 1':3 | r:3"],
    },
  },
  parts: [
    { role: 'melody', inst: ['celesta', 'flute', 'harp'], offset: 12, octaves: [0, 0, 0], vel: 0.4 },
    { role: 'arp', inst: 'piano', center: -2, pattern: [0, 1, 2, 3, 2, 1], steps: 2, len: 2.5, vel: 0.24 },
    { role: 'bass', inst: 'bass', center: -24, pattern: [[0, 0, 2.8]], vel: 0.3 },
    { role: 'pad', inst: 'strings', center: 0, vel: 0.1, passes: [1, 2] },
  ],
};

const interior: Song = {
  id: 'interior',
  title: '아늑한 실내',
  key: 60, // C
  mode: 'major',
  bpm: 104,
  beats: 4,
  form: ['A', 'B'],
  cycle: 3,
  reverb: 0.2,
  sections: {
    A: {
      chords: ['1', '6', '2', '5', '1', '6', '2 5', '1'],
      melody: ["5:1 3:1 4:1 5:1 | 1':1.5 7:.5 6:2 | 4:1 6:1 5:1 4:1 | 3:1 2:1 5,:2 | 5:1 3:1 4:1 5:1 | 1':1 2':1 3':2 | 2':1 1':1 7:1 2':1 | 1':3 r:1"],
    },
    B: {
      chords: ['4', '3', '2', '5', '4', '3 6', '2 5', '1'],
      melody: ["6:1.5 5:.5 4:1 6:1 | 5:2 3:2 | 4:1.5 3:.5 2:1 4:1 | 5:3 r:1 | 6:1 1':1 6:1 4:1 | 5:1 3:1 1':1 6:1 | 4:1 6:1 5:1 7:1 | 1':4"],
    },
  },
  parts: [
    { role: 'melody', inst: ['piano', 'recorder', 'piano'], offset: 12, octaves: [0, 0, -1], vel: 0.42 },
    { role: 'bass', inst: 'piano', center: -14, pattern: [[0, 0, 1], [2, 1, 1]], vel: 0.26 },
    { role: 'pad', inst: 'piano', center: 2, beats: [1, 3], len: 0.7, vel: 0.13 },
    { role: 'arp', inst: 'guitar', center: 0, pattern: [0, 1, 2, 1], steps: 2, len: 2, vel: 0.22, passes: [2] },
    { role: 'bass', inst: 'pizz', center: -24, pattern: [[0, 0, 1], [2, 1, 1]], vel: 0.3, passes: [1, 2] },
  ],
};

const beach: Song = {
  id: 'beach',
  title: '바닷바람',
  key: 62, // D
  mode: 'major',
  bpm: 88,
  beats: 4,
  form: ['A', 'B', 'A'],
  cycle: 3,
  reverb: 0.35,
  sections: {
    A: {
      chords: ['1^7', '4^7', '1^7', '4^7', '2', '5', '3 6', '2 5'],
      melody: ["3:1.5 5:.5 7:2 | 6:1 5:.5 3:.5 1:2 | 3:1.5 5:.5 1':1 7:1 | 6:3 r:1 | 2:1 3:1 5:1 6:.5 5:.5 | 3:2 2:1 7,:1 | 3:1 5:1 6:1 1':1 | 2':1 1':1 7:2"],
    },
    B: {
      chords: ['4^7', '3', '2', '1', '4^7', '3 6', '2', '5'],
      melody: ["1':2 7:1 6:1 | 7:2 5:2 | 6:1.5 5:.5 4:1 2:1 | 3:3 r:1 | 1':1 2':1 3':1 1':1 | 7:2 6:2 | 5:1 6:.5 5:.5 4:1 2:1 | 3:2 2:2"],
    },
  },
  parts: [
    { role: 'melody', inst: ['flute', 'marimba', 'flute'], offset: 12, vel: 0.44 },
    { role: 'melody', inst: 'marimba', offset: 12, harmony: -2, vel: 0.2, passes: [2] },
    { role: 'strum', inst: 'guitar', center: 2, hits: [0, 1, 1.5, 2.5, 3, 3.5], len: 0.7, vel: 0.2 },
    { role: 'bass', inst: 'bass', center: -24, pattern: [[0, 0, 1.4], [1.5, 1, 0.5], [2, 0, 1], [3, 1, 0.9]], vel: 0.42 },
    { role: 'drum', inst: 'shaker', grid: 'o.x.o.x.o.x.o.xx', vel: 0.2, passes: [1, 2] },
    { role: 'drum', inst: 'frame', grid: 'x.....x...x.....', vel: 0.28, passes: [1, 2] },
  ],
};

const forestEdge: Song = {
  id: 'forest_edge',
  title: '숲 가장자리',
  key: 57, // A
  mode: 'minor',
  bpm: 80,
  beats: 4,
  form: ['A', 'B'],
  cycle: 3,
  reverb: 0.55,
  sections: {
    A: {
      chords: ['1', '1', '6', '6', '4', '4', '5', '5'],
      melody: ["r:1 5:1 1':1.5 7:.5 | 5:4 | 6:1.5 5:.5 3:1 1:1 | 3:4 | 4:1 6:1 1':1.5 7:.5 | 6:4 | #7:1.5 6:.5 5:2 | r:4"],
    },
    B: {
      chords: ['1', '7', '6', '7', '4', '1', '6', '5'],
      melody: ["1':2 2':1 3':1 | 2':4 | 1':1.5 7:.5 6:2 | 7:4 | 6:1 4:1 6:1 1':1 | 5:4 | 6:1 5:1 3:1 6:1 | #7:2 5:2"],
    },
  },
  parts: [
    { role: 'pad', inst: 'strings', center: -5, vel: 0.17 },
    { role: 'arp', inst: 'pizz', center: -12, pattern: [0, -1, 2, -1, 1, -1, 2, 0], steps: 2, len: 1, vel: 0.32, human: false },
    { role: 'melody', inst: ['flute', 'flute', 'choir'], offset: 12, octaves: [0, 0, -1], vel: 0.36 },
    { role: 'arp', inst: 'harp', center: 12, pattern: [0, 1, 2, 3, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1], steps: 4, len: 6, vel: 0.2, passes: [1, 2] },
    { role: 'drum', inst: 'timpani', grid: 'x..o............', vel: 0.42, passes: [1, 2] },
  ],
};

const battle: Song = {
  id: 'battle',
  title: '전투',
  key: 62, // D
  mode: 'minor',
  bpm: 152,
  beats: 4,
  form: ['A', 'B'],
  cycle: 3,
  reverb: 0.25,
  sections: {
    A: {
      chords: ['1', '6', '7', '1', '1', '6', '4', '5'],
      melody: ["1:1.5 5,:.5 1:1 3:1 | 4:2 3:1 2:1 | 3:1 2:1 7,:2 | 1:3 r:1 | 5:1.5 4:.5 5:1 1':1 | 1':1.5 7:.5 6:2 | 6:1 5:1 4:1 6:1 | 5:1 #7:1 2':2"],
    },
    B: {
      chords: ['4', '1', '6', '3', '4', '6', '5', '5'],
      melody: ["4:1.5 6:.5 1':2 | 5:1.5 3:.5 1:2 | 1':1 2':.5 1':.5 6:2 | 7:1 1':1 3':2 | 2':1.5 1':.5 6:1 4:1 | 6:1 5:1 4:1 3:1 | 5:2 #7:2 | 5:4"],
    },
  },
  parts: [
    { role: 'arp', inst: 'strings', center: -12, pattern: [0, 0, 2, 0, 3, 0, 2, 1], steps: 2, len: 0.9, vel: 0.34, human: false },
    { role: 'bass', inst: 'bass', center: -24, pattern: [[0, 0, 0.5], [0.5, 0, 0.5], [1, 0, 0.5], [1.5, 2, 0.5], [2, 0, 0.5], [2.5, 0, 0.5], [3, 1, 0.5], [3.5, 0, 0.5]], vel: 0.42 },
    { role: 'melody', inst: ['brass', 'strings', 'brass'], offset: 0, octaves: [0, 1, 0], vel: 0.5 },
    { role: 'pad', inst: 'brass', center: 0, beats: [0, 2.5], len: 0.5, vel: 0.2, passes: [1] },
    { role: 'pad', inst: 'choir', center: 0, vel: 0.12, passes: [2] },
    { role: 'drum', inst: 'timpani', grid: 'X...x...X...x.x.', vel: 0.5 },
    { role: 'drum', inst: 'kick', grid: 'x.....x.x.......', vel: 0.45 },
    { role: 'drum', inst: 'snare', grid: '....x.......x...', fill: '....x...x.x.xxxx', vel: 0.3, passes: [1, 2] },
    { role: 'drum', inst: 'cymbal', grid: 'X...............', vel: 0.3, onBars: [0] },
  ],
};

const boss: Song = {
  id: 'boss',
  title: '거대한 그림자',
  key: 60, // C
  mode: 'minor',
  bpm: 138,
  beats: 4,
  form: ['A', 'B', 'C'],
  cycle: 2,
  reverb: 0.4,
  sections: {
    A: {
      chords: ['1', '1', '6', '6', '4', '4', '5', '5'],
      melody: ["1:2 5,:1 1:1 | 3:3 2:.5 1:.5 | 3:1.5 4:.5 3:1 1:1 | 1:4 | 4:2 6:1 1':1 | 7:1.5 6:.5 4:2 | 5:1 #7:1 2':1 #7:1 | 5:4"],
    },
    B: {
      chords: ['6', '7', '1', '1', '6', '7', '5', '5'],
      melody: ["1':2 7:1 6:1 | 2':2 1':1 7:1 | 3':3 2':.5 1':.5 | 1':2 5:2 | 6:2 1':2 | 7:2 2':2 | #7:2 2':2 | 5:4"],
    },
    C: {
      chords: ['1', '3', '7', '4', '6', '3', '4', '5'],
      melody: ["5:4 | 5:2 3:2 | 4:4 | 4:2 6:2 | 1':4 | 7:2 5:2 | 6:2 4:2 | 5:2 #7:2"],
    },
  },
  parts: [
    { role: 'arp', inst: 'strings', center: -12, pattern: [0, 2, 0, 3, 0, 2, 0, 1], steps: 4, len: 0.9, vel: 0.28, human: false },
    { role: 'bass', inst: 'strings', center: -24, pattern: [[0, 0, 1.9], [2, 0, 1.9]], vel: 0.36 },
    { role: 'melody', inst: 'brass', offset: 0, vel: 0.52, sections: ['A', 'B'] },
    { role: 'melody', inst: 'strings', offset: 12, vel: 0.26, sections: ['A', 'B'], passes: [1] },
    { role: 'melody', inst: 'choir', offset: 12, vel: 0.36, sections: ['C'] },
    { role: 'pad', inst: 'choir', center: 0, vel: 0.14, sections: ['A', 'B'] },
    { role: 'pad', inst: 'brass', center: -5, beats: [0], len: 3.5, vel: 0.16, sections: ['C'] },
    { role: 'drum', inst: 'timpani', grid: 'X..x..x.X...x.xx', vel: 0.55 },
    { role: 'drum', inst: 'kick', grid: 'X.......X.......', vel: 0.45 },
    { role: 'drum', inst: 'snare', grid: '....X.......X...', fill: '....X...X.XXXXXX', vel: 0.32, passes: [1] },
    { role: 'drum', inst: 'cymbal', grid: 'X...............', vel: 0.45, onBars: [0, 4] },
  ],
};

const festival: Song = {
  id: 'festival',
  title: '축제',
  key: 67, // G
  mode: 'major',
  bpm: 132,
  beats: 4,
  form: ['A', 'A', 'B'],
  cycle: 3,
  transpose: [0, 0, 2],
  reverb: 0.25,
  sections: {
    A: {
      chords: ['1', '4', '1', '5', '1', '4', '5', '1'],
      melody: [
        "1:.5 2:.5 3:1 3:.5 4:.5 5:1 | 6:1 4:.5 6:.5 5:1 3:1 | 5:.5 4:.5 3:.5 2:.5 1:1 3:1 | 2:2 5,:2 | 1:.5 2:.5 3:1 3:.5 4:.5 5:1 | 6:1 1':.5 6:.5 5:1 4:1 | 5:.5 6:.5 5:.5 4:.5 3:1 2:1 | 1:1.5 5,:.5 1:1 r:1",
        "1:.5 2:.5 3:1 3:.5 4:.5 5:1 | 6:1 4:.5 6:.5 5:1 3:1 | 5:.5 4:.5 3:.5 2:.5 1:1 3:1 | 2:1 3:.5 2:.5 5,:2 | 1:.5 2:.5 3:1 3:.5 4:.5 5:1 | 6:1 1':.5 6:.5 5:1 4:1 | 5:.5 6:.5 5:.5 4:.5 3:1 2:1 | 1:2 1':2",
      ],
    },
    B: {
      chords: ['4', '1', '5', '6', '4', '1', '2 5', '1'],
      melody: ["1':1.5 7:.5 6:1 4:1 | 5:1.5 4:.5 3:1 1:1 | 2:1 3:.5 4:.5 5:1 2:1 | 3:2 6:2 | 6:1 1':1 3':1 2':.5 1':.5 | 7:1 5:1 3:2 | 6:1 4:1 5:1 7,:1 | 1:2 r:2"],
    },
  },
  parts: [
    { role: 'melody', inst: ['recorder', 'reed', 'recorder'], offset: 12, vel: 0.46 },
    { role: 'melody', inst: 'recorder', offset: 12, harmony: -2, vel: 0.22, passes: [1] },
    { role: 'melody', inst: 'celesta', offset: 12, vel: 0.14, passes: [2], sections: ['B'] },
    { role: 'strum', inst: 'guitar', center: 0, hits: [0, 1, 1.5, 2, 3, 3.5], len: 0.5, vel: 0.22 },
    { role: 'pad', inst: 'reed', center: 0, beats: [1, 3], len: 0.45, vel: 0.15, passes: [0, 2] },
    { role: 'bass', inst: 'bass', center: -24, pattern: [[0, 0, 0.9], [2, 1, 0.9]], vel: 0.45 },
    { role: 'drum', inst: 'kick', grid: 'x...x...x...x...', vel: 0.36 },
    { role: 'drum', inst: 'tamb', grid: 'o.x.o.x.o.x.o.x.', vel: 0.26 },
    { role: 'drum', inst: 'shaker', grid: 'xoxoxoxo', vel: 0.16, passes: [1, 2] },
  ],
};

const raid: Song = {
  id: 'raid',
  title: '습격',
  key: 64, // E
  mode: 'minor',
  bpm: 168,
  beats: 4,
  form: ['A', 'B'],
  cycle: 2,
  reverb: 0.25,
  sections: {
    A: {
      chords: ['1', '1', '6', '7', '1', '1', '4', '5'],
      melody: ["5:.5 5:.5 1':1 7:.5 6:.5 5:1 | 3:2 r:2 | 3:.5 3:.5 6:1 5:.5 4:.5 3:1 | 2:2 r:2 | 1:.5 3:.5 5:1 1':1 7:1 | 5:3 r:1 | 4:1 6:1 1':1.5 7:.5 | 5:1 #7:1 2':2"],
    },
    B: {
      chords: ['6', '7', '1', '1', '4', '6', '5', '5'],
      melody: ["1':2 7:1 6:1 | 7:2 4:2 | 5:1.5 3:.5 1:2 | r:4 | 4:1 6:1 1':2 | 3':2 1':2 | 2':2 #7:2 | 5:4"],
    },
  },
  parts: [
    { role: 'arp', inst: 'strings', center: -12, pattern: [0, 0, 0, 2, 0, 0, 3, 0], steps: 2, len: 0.8, vel: 0.36, human: false },
    { role: 'melody', inst: ['brass', 'strings'], offset: 0, octaves: [0, 1], vel: 0.5 },
    { role: 'bass', inst: 'bass', center: -24, pattern: [[0, 0, 0.5], [0.5, 0, 0.5], [1, 0, 0.5], [1.5, 0, 0.5], [2, 0, 0.5], [2.5, 0, 0.5], [3, 1, 0.5], [3.5, 2, 0.5]], vel: 0.42 },
    { role: 'drum', inst: 'snare', grid: 'x.xx.x.xx.xx.x.x', fill: 'x.xxx.xxxxxxXXXX', vel: 0.22 },
    { role: 'drum', inst: 'timpani', grid: 'X.......X...X...', vel: 0.5 },
    { role: 'drum', inst: 'kick', grid: 'X...X...X...X...', vel: 0.4 },
    { role: 'arp', inst: 'celesta', center: 24, pattern: [3, -1, 3, -1, -1, -1, -1, -1], steps: 2, len: 2, vel: 0.22, onBars: [0, 2, 4, 6], human: false },
    { role: 'drum', inst: 'cymbal', grid: 'X...............', vel: 0.35, onBars: [0] },
  ],
};

/** 출발(9일차). 예전 타이틀 곡(고향의 밤): 첼레스타·피아노·현, 조금 아련하고 극적인 쪽 */
const departure: Song = {
  id: 'departure',
  title: '고향의 밤(출발)',
  key: 58, // Bb
  mode: 'major',
  bpm: 66,
  beats: 4,
  form: ['A', 'B'],
  cycle: 3,
  reverb: 0.6,
  sections: {
    A: {
      chords: ['1', '5/7', '6', '3/5', '4', '1/3', '2', '5'],
      melody: ["3:2 2:1 1:1 | 2:2 5,:2 | 1:1.5 7,:.5 6,:1 1:1 | 2:1 3:1 5:2 | 6:2 5:1 4:1 | 3:2 1:2 | 2:1.5 1:.5 2:1 4:1 | 2:3 r:1"],
    },
    B: {
      chords: ['4', '5', '3', '6', '2', '5', '1', '1'],
      melody: ["5:1.5 6:.5 1':2 | 2':2 1':1 7:1 | 3':2 2':1 1':1 | 1':2 6:2 | 2:1 4:1 6:1 1':1 | 7:1.5 1':.5 2':2 | 1':4 | r:4"],
    },
  },
  parts: [
    { role: 'melody', inst: ['celesta', 'piano', 'flute'], offset: 12, octaves: [1, 0, 0], vel: 0.4 },
    { role: 'arp', inst: 'piano', center: 0, pattern: [0, 1, 2, 3, 4, 3, 2, 1], steps: 2, len: 3, vel: 0.2 },
    { role: 'bass', inst: 'piano', center: -12, pattern: [[0, 0, 3.8]], vel: 0.28 },
    { role: 'pad', inst: 'strings', center: 0, vel: 0.12, passes: [1, 2] },
    { role: 'arp', inst: 'guitar', center: -2, pattern: [0, 2, 1, 2, 3, 2, 1, 2], steps: 2, len: 3, vel: 0.18, passes: [2] },
  ],
};

/**
 * 타이틀(메뉴) 화면: 따뜻한 밤 마을. 느린 3/4 자장가, 손가락으로 뜯는 기타 + 오르골 가락, 긴장·웅장함 없음.
 * 타이틀 화면의 파도·바람(titleAudio) 위에 잔잔히 깔린다.
 * 이음새: 마지막 마디가 D sus(5sus)라 처음 G(1add9)로 자연스럽게 풀리고, 기타 분산화음이 마디 경계에서 끊기지 않는다.
 */
const title: Song = {
  id: 'title',
  title: '따뜻한 밤 마을',
  key: 55, // G
  mode: 'major',
  bpm: 72,
  beats: 3,
  form: ['A', 'A', 'B'],
  cycle: 3,
  reverb: 0.55,
  sections: {
    A: {
      chords: ['1add9', '3', '4^7', '1', '6', '2', '5sus 5', '1add9'],
      melody: [
        "5:2 3:1 | 2:1.5 3:.5 5:1 | 6:2 5:1 | 3:3 | 1':1.5 7:.5 6:1 | 6:2 4:1 | 5:1 4:1 2:1 | 1:3",
        "5:2 3:1 | 2:1.5 3:.5 5:1 | 6:1 5:1 3':1 | 2':3 | 1':1.5 7:.5 6:1 | 6:1 1':1 4:1 | 5:1.5 6:.5 4:1 | 2:3",
      ],
    },
    B: {
      chords: ['4^7', '5', '3', '6', '2', '4 5', '1', '5sus'],
      melody: ["6:1 1':1 3':1 | 2':2 7:1 | 5:1.5 3:.5 7:1 | 6:3 | 4:1 6:1 2':1 | 1':1.5 2':1.5 | 3':1 2':1 1':1 | 2':3"],
    },
  },
  parts: [
    // 오르골 가락(두 번째 반복은 3도 아래 화음을 살짝 겹치고, 세 번째는 기타가 가락을 맡는다)
    { role: 'melody', inst: ['musicbox', 'musicbox', 'guitar'], offset: 24, octaves: [0, 0, -1], vel: 0.4, legato: 1 },
    { role: 'melody', inst: 'musicbox', offset: 24, harmony: -2, vel: 0.14, passes: [1] },
    // 손가락 기타: 베이스 → 화음 음을 오르내리는 8분음표
    { role: 'arp', inst: 'guitar', center: -5, pattern: [0, 2, 1, 3, 2, 1], steps: 2, len: 3, vel: 0.3 },
    { role: 'bass', inst: 'bass', center: -19, pattern: [[0, 0, 2.8]], vel: 0.2, passes: [1, 2] },
    // 세 번째 반복: 기타가 가락을 맡는 동안 오르골은 마디마다 높은 반짝임 한 번
    { role: 'arp', inst: 'musicbox', center: 24, pattern: [-1, -1, -1, -1, 4, -1], steps: 2, len: 2, vel: 0.13, passes: [2] },
  ],
};

export const SONGS: Record<string, Song> = Object.fromEntries(
  [villageDay, villageNight, interior, beach, forestEdge, battle, boss, festival, raid, departure, title].map((s) => [s.id, s]),
);
