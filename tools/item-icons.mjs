// 천로역정 물건 아이콘(16x16 픽셀) 생성기. 글자 그림 → PNG. 실행: node tools/item-icons.mjs
// 우리의 마을 그림 생성기는 blackout 저장소에 있고, 여기엔 새로 생긴 물건 아이콘만 둔다(임시 그림, docs/ASSET_SPEC.md 규격).
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const PAL = {
  '.': null,
  k: [40, 30, 26], // 외곽선
  b: [122, 84, 52], // 짐 가죽
  B: [160, 116, 72],
  r: [196, 176, 132], // 끈
  p: [236, 224, 190], // 양피지
  P: [208, 190, 150],
  s: [180, 40, 40], // 봉인
  g: [150, 160, 176], // 쇠
  G: [206, 214, 226],
  y: [222, 186, 72], // 금
  Y: [250, 226, 128],
  l: [70, 150, 70], // 잎
  L: [128, 200, 104],
  w: [110, 78, 48], // 나무
  c: [130, 190, 230], // 유리
  a: [70, 120, 200], // 물
  A: [140, 190, 240],
  e: [176, 104, 64], // 질그릇
  E: [210, 140, 90],
};

const ICONS = {
  burden: [
    '................',
    '......kkkk......',
    '.....krrrrk.....',
    '....kkkkkkkk....',
    '...kbbbbbbbbk...',
    '..kbBBbbbbBBbk..',
    '..kbBbbrrbbBbk..',
    '..kbbbbrrbbbbk..',
    '..kbbbrrrrbbbk..',
    '..kbbbbrrbbbbk..',
    '..kbBbbbbbbBbk..',
    '..kbbbbbbbbbbk..',
    '...kbbbbbbbbk...',
    '....kkkkkkkk....',
    '................',
    '................',
  ],
  scroll: [
    '................',
    '..kkkkkkkkkkk...',
    '.kPpppppppppPk..',
    '.kPkkkkkkkkkPk..',
    '..kppppppppk....',
    '..kpkkkkkkpk....',
    '..kppppppppk....',
    '..kpkkkkkppk....',
    '..kppppppssk....',
    '..kpkkkkpsssk...',
    '..kppppppssk....',
    '.kPkkkkkkkkkPk..',
    '.kPpppppppppPk..',
    '..kkkkkkkkkkk...',
    '................',
    '................',
  ],
  armor: [
    '................',
    '....kkkkkkkk....',
    '...kGGGGGGGGk...',
    '..kgGGkkkkGGgk..',
    '.kggGk....kGggk.',
    '.kggGGkkkkGGggk.',
    '..kgGGGyyGGGgk..',
    '..kgGGGyyGGGgk..',
    '..kgGyyyyyyGgk..',
    '..kgGGGyyGGGgk..',
    '..kggGGyyGGggk..',
    '...kggGGGGggk...',
    '....kggggggk....',
    '.....kkkkkk.....',
    '................',
    '................',
  ],
  leaf: [
    '................',
    '..........kkk...',
    '........kkLLLk..',
    '......kkLLLLLk..',
    '.....kLLLLlLLk..',
    '....kLLLLlLLk...',
    '...kLLLLlLLLk...',
    '...kLLLlLLLk....',
    '..kLLLlLLLLk....',
    '..kLLlLLLLk.....',
    '..kLlLLLkk......',
    '..klLLkk........',
    '.kwkkk..........',
    '.kk.............',
    '................',
    '................',
  ],
  promise_key: [
    '................',
    '................',
    '...kkkk.........',
    '..kYYYYk........',
    '.kYykkyYk.......',
    '.kYk..kYkkkkkkk.',
    '.kYk..kYYYYYYYYk',
    '.kYykkyYkkykkyk.',
    '..kYYYYk.kyk.yk.',
    '...kkkk...k...k.',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
  ],
  glass: [
    '................',
    '................',
    '.............kk.',
    '...........kkcck',
    '.........kkyyckk',
    '.......kkwwykk..',
    '.....kkwwwyk....',
    '...kkwwwwkk.....',
    '..kywwwkk.......',
    '.kcyykk.........',
    'kcckk...........',
    '.kk.............',
    '................',
    '................',
    '................',
    '................',
  ],
  water_jug: [
    '................',
    '.....kkkkkk.....',
    '....kAaaaAAk....',
    '.....keeeek.....',
    '......keek......',
    '.....keeeek..k..',
    '....keEEeeekkek.',
    '...keEEeeeeek.k.',
    '...keEeeeeeek.k.',
    '...keEeeeeeekk..',
    '...keeeeeeeek...',
    '....keeeeeek....',
    '.....keeeek.....',
    '......kkkk......',
    '................',
    '................',
  ],
  prayer: [
    '................',
    '.......YY.......',
    '......YyyY......',
    '.......YY.......',
    '................',
    '..kkkkk..kkkkk..',
    '.kppppPkkPppppk.',
    '.kpPPppkkppPPpk.',
    '.kppppPkkPppppk.',
    '.kpPPppkkppPPpk.',
    '.kppppPkkPppppk.',
    '.kpPPppkkppPPpk.',
    '.kppppPkkPppppk.',
    '..kkkkkwwkkkkk..',
    '.......kk.......',
    '................',
  ],
};

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function png(rows) {
  const h = rows.length;
  const w = rows[0].length;
  const raw = Buffer.alloc(h * (1 + w * 4));
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`줄 길이 다름: ${row}`);
    raw[y * (1 + w * 4)] = 0;
    [...row].forEach((ch, x) => {
      if (!(ch in PAL)) throw new Error(`모르는 색 ${ch}`);
      const c = PAL[ch];
      const o = y * (1 + w * 4) + 1 + x * 4;
      if (c) raw.set([...c, 255], o);
    });
  });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

for (const [id, rows] of Object.entries(ICONS)) {
  writeFileSync(new URL(`../public/assets/items/${id}.png`, import.meta.url), png(rows));
}
console.log(`아이콘 ${Object.keys(ICONS).length}개`);
