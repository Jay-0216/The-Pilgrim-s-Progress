// 종이 인형 합성(순수 함수, DOM·Phaser 없음). 레이어 시트(tools/art/avatar.mjs → public/assets/avatar/)를
// 피부·머리색으로 바꿔 칠하고, 띠(다리→몸통→팔→머리)마다 레이어 순서로 겹친 뒤 칸마다 외곽선을 두르고 그림자 위에 올린다.
// 빌드의 composeSheets와 같은 규칙이라 기본 외모는 기존 player 시트와 같은 그림이 된다.
import type { AvatarLook } from '../../sim/core/avatarTypes';
import type { AvatarCatalog } from '../../sim/content/types';

export const FRAME_W = 32;
export const FRAME_H = 48;
/** 열 0~4 걷기(idle·walk1~4), 열 5 앉기 */
export const SHEET_COLS = 6;
export const SIT_COL = 5;
export const DIR_ROWS = 4;
export const BANDS = 4;
export const SHEET_W = FRAME_W * SHEET_COLS;
export const SHEET_H = FRAME_H * DIR_ROWS;

/** 레이어 시트의 표식 색(= 기본 외모 색). tools/art/avatar.mjs의 SKIN_MARK·HAIR_MARK와 같다 */
export const SKIN_MARK = ['#f7d3b0', '#dba985', '#f2a5a0'];
export const HAIR_MARK = ['#7a4b2c', '#58321d', '#a8714a'];
const OUTLINE: readonly [number, number, number] = [0x2e, 0x21, 0x30];

export interface Pixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

/** 칠할 레이어 하나: 시트 픽셀 + (있으면) 표식 색 → 새 색 */
export interface Layer {
  pixels: Pixels;
  recolor?: Map<number, number>;
}

const rgb = (hex: string) => parseInt(hex.slice(1, 7), 16);

/** 표식 색 3개 → 고른 색 3개 */
export function colorMap(marks: readonly string[], colors: readonly string[]): Map<number, number> {
  return new Map(marks.map((m, i) => [rgb(m), rgb(colors[i] ?? m)]));
}

/** 외모 → 레이어 조각 키(그리는 순서: 몸 → 하의 → 신발 → 상의 → 머리카락 → 모자). 모자 밑 머리는 _hat 시트 */
export function pieceKeys(look: AvatarLook, hatCutsHair: (hatId: string) => boolean): string[] {
  const { outfit } = look;
  const hair = `hair_${look.hairStyle}${outfit.hat && hatCutsHair(outfit.hat) ? '_hat' : ''}`;
  return ['body', outfit.bottom, outfit.shoes, outfit.top, hair, ...(outfit.hat ? [outfit.hat] : [])];
}

/** 캐시 키(같은 키면 같은 그림) */
export function lookKey(look: AvatarLook): string {
  const o = look.outfit;
  return [look.skin, look.hairStyle, look.hairColor, o.top, o.bottom, o.hat ?? '-', o.shoes].join('|');
}

/** 피부·머리색 표 */
export function lookColors(look: AvatarLook, cat: AvatarCatalog | undefined): { skin: Map<number, number>; hair: Map<number, number> } {
  const skin = cat?.skins.find((s) => s.id === look.skin)?.colors ?? SKIN_MARK;
  const hair = cat?.hairColors.find((s) => s.id === look.hairColor)?.colors ?? HAIR_MARK;
  return { skin: colorMap(SKIN_MARK, skin), hair: colorMap(HAIR_MARK, hair) };
}

/** 레이어 시트 규격: 칸 크기 · 열 수 · 띠 수(행 = 방향 4 고정) */
export interface SheetSpec {
  frameW: number;
  frameH: number;
  cols: number;
  bands: number;
}
export const WALK_SPEC: SheetSpec = { frameW: FRAME_W, frameH: FRAME_H, cols: SHEET_COLS, bands: BANDS };

/**
 * 레이어들 → 한 장(걷기·앉기 시트 SHEET_W x SHEET_H). layers는 그리는 순서, 각 시트는 띠 4개가 세로로 쌓인 모양(SHEET_W x SHEET_H*4).
 * shadow는 한 칸(32x48) 그림자.
 */
export function composeAvatar(layers: readonly Layer[], shadow: Pixels): Pixels {
  return composeLayers(layers, shadow, WALK_SPEC);
}

/**
 * 같은 규칙의 일반형: 띠마다 레이어 순서로 겹치고 → 칸마다 외곽선 → 그림자 위에 올린다.
 * 동작 시트(칸 48x48, 띠 6)도 이걸로 합성한다. shadow는 한 칸짜리(걷기) 또는 시트 전체(동작: 칸마다 달라서)이고 시트 크기로 되풀이해 읽는다.
 */
export function composeLayers(layers: readonly Layer[], shadow: Pixels, spec: SheetSpec): Pixels {
  const { frameW, frameH } = spec;
  const W = frameW * spec.cols;
  const H = frameH * DIR_ROWS;
  const body = new Uint8ClampedArray(W * H * 4);
  for (let band = 0; band < spec.bands; band++)
    for (const { pixels: src, recolor } of layers) {
      if (src.w !== W || src.h !== H * spec.bands) throw new Error(`레이어 시트 크기 ${src.w}x${src.h} ≠ ${W}x${H * spec.bands}`);
      const d = src.data;
      const off = band * H * W * 4;
      for (let i = 0; i < W * H; i++) {
        const k = off + i * 4;
        const a = d[k + 3]!;
        if (a === 0) continue;
        let r = d[k]!;
        let g = d[k + 1]!;
        let b = d[k + 2]!;
        const to = recolor?.get((r << 16) | (g << 8) | b);
        if (to !== undefined) {
          r = to >> 16;
          g = (to >> 8) & 255;
          b = to & 255;
        }
        const o = i * 4;
        if (a === 255 || body[o + 3] === 0) {
          body[o] = r;
          body[o + 1] = g;
          body[o + 2] = b;
          body[o + 3] = a;
        } else blend(body, o, r, g, b, a);
      }
    }

  // 칸마다 외곽선: 비어 있고 상하좌우에 불투명(200 이상) 픽셀이 있으면 외곽선 색. 이웃 칸은 보지 않는다
  const marks: number[] = [];
  const solid = (x: number, y: number, x0: number, y0: number) =>
    x >= x0 && y >= y0 && x < x0 + frameW && y < y0 + frameH && body[(y * W + x) * 4 + 3]! >= 200;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (body[(y * W + x) * 4 + 3] !== 0) continue;
      const x0 = x - (x % frameW);
      const y0 = y - (y % frameH);
      if (solid(x - 1, y, x0, y0) || solid(x + 1, y, x0, y0) || solid(x, y - 1, x0, y0) || solid(x, y + 1, x0, y0)) marks.push(y * W + x);
    }
  for (const i of marks) {
    body[i * 4] = OUTLINE[0];
    body[i * 4 + 1] = OUTLINE[1];
    body[i * 4 + 2] = OUTLINE[2];
    body[i * 4 + 3] = 255;
  }

  // 그림자를 깔고 몸을 올린다
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const s = ((y % shadow.h) * shadow.w + (x % shadow.w)) * 4;
      if (body[o + 3]! > 0) {
        out[o] = body[o]!;
        out[o + 1] = body[o + 1]!;
        out[o + 2] = body[o + 2]!;
        out[o + 3] = body[o + 3]!;
      } else if (shadow.data[s + 3]! > 0) {
        out[o] = shadow.data[s]!;
        out[o + 1] = shadow.data[s + 1]!;
        out[o + 2] = shadow.data[s + 2]!;
        out[o + 3] = shadow.data[s + 3]!;
      }
    }
  return { w: W, h: H, data: out };
}

/** 반투명 위에 반투명(빌드 Img.set과 같은 식) */
function blend(d: Uint8ClampedArray, o: number, r: number, g: number, b: number, a: number): void {
  const sa = a / 255;
  const da = d[o + 3]! / 255;
  const oa = sa + da * (1 - sa);
  d[o] = Math.round((r * sa + d[o]! * da * (1 - sa)) / oa);
  d[o + 1] = Math.round((g * sa + d[o + 1]! * da * (1 - sa)) / oa);
  d[o + 2] = Math.round((b * sa + d[o + 2]! * da * (1 - sa)) / oa);
  d[o + 3] = Math.round(oa * 255);
}

/** 한 장에서 칸 하나를 잘라낸다(미리보기·텍스처용) */
export function cropFrame(sheet: Pixels, col: number, row: number): Pixels {
  const out = new Uint8ClampedArray(FRAME_W * FRAME_H * 4);
  for (let y = 0; y < FRAME_H; y++) {
    const from = ((row * FRAME_H + y) * sheet.w + col * FRAME_W) * 4;
    out.set(sheet.data.subarray(from, from + FRAME_W * 4), y * FRAME_W * 4);
  }
  return { w: FRAME_W, h: FRAME_H, data: out };
}
