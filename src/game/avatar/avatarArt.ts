import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import type { AvatarLook } from '../../sim/core/avatarTypes';
import art from '../../content/avatarArt.json';
import { assetUrl } from '../assetUrl';
import {
  composeAvatar,
  composeLayers,
  DIR_ROWS,
  FRAME_H,
  FRAME_W,
  lookColors,
  lookKey,
  pieceKeys,
  SHEET_H,
  SHEET_W,
  SIT_COL,
  type Pixels,
  type SheetSpec,
} from './compose';
import { ACT_CELL, ACT_FRAMES } from '../motion';

/** 모자 id → 머리카락을 누르는지(tools/build-assets.mjs가 만든 정보) */
const CUTS_HAIR = art.cutsHair as Record<string, boolean>;
const cutsHair = (hat: string) => CUTS_HAIR[hat] !== false;
const textureKey = (piece: string) => `av_${piece}`;
const actKey = (piece: string) => `avact_${piece}`;
/** 동작 시트(휘두르기·앉기·낚시·쓰러짐) 레이어 규격: 칸 48x48, 띠 6(tools/art/motions.mjs BAND_ORDER) */
export const ACT_SPEC: SheetSpec = { frameW: ACT_CELL, frameH: ACT_CELL, cols: ACT_FRAMES.length, bands: 6 };
/** 합성 결과 캐시 개수(미리보기에서 이것저것 눌러 볼 때 다시 합성하지 않게) */
const CACHE = 24;

/** 종이 인형 조각 이름 전부(옷·머리 모양은 콘텐츠에서 정한다) */
export function avatarPieces(content: GameContent): string[] {
  const pieces = ['body', 'shadow'];
  for (const h of content.avatar?.hairStyles ?? []) pieces.push(`hair_${h.id}`, `hair_${h.id}_hat`);
  pieces.push(...(content.avatar?.outfits ?? []));
  return pieces;
}

/** 종이 인형 레이어 시트를 불러온다(public/assets/avatar/) */
export function preloadAvatar(load: Phaser.Loader.LoaderPlugin, content: GameContent): void {
  for (const p of avatarPieces(content)) {
    load.image(textureKey(p), assetUrl(`avatar/${p}.png`));
    // 동작 시트 레이어(주인공이 옷·머리 그대로 도구를 휘두르고 쓰러지게)
    load.image(actKey(p), assetUrl(`avatar/act/${p}.png`));
  }
}

/** 조각 그림을 꺼내는 곳. Phaser 텍스처 매니저가 그대로 맞고, 타이틀(Phaser 밖)은 이미지 Map으로 만든다 */
export interface PieceTextures {
  exists(key: string): boolean;
  get(key: string): { getSourceImage(): unknown };
}

/** Phaser 없이: 조각 이미지를 직접 불러 PieceTextures로(타이틀 월드 카드 미리보기) */
export async function loadPieceImages(content: GameContent, prefix = 'assets/'): Promise<PieceTextures> {
  const map = new Map<string, HTMLImageElement>();
  await Promise.all(
    avatarPieces(content).map(
      (p) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => (map.set(textureKey(p), img), resolve());
          img.onerror = () => resolve();
          img.src = prefix + assetUrl(`avatar/${p}.png`);
        }),
    ),
  );
  return { exists: (k) => map.has(k), get: (k) => ({ getSourceImage: () => map.get(k) }) };
}

/**
 * 외모 → 합성한 그림(픽셀·캔버스). 레이어 픽셀은 처음 쓸 때 한 번 읽는다.
 * 게임 스프라이트(PlayerAvatar)와 DOM 미리보기 창(avatarPreview)이 같이 쓴다.
 */
export class AvatarArt {
  private readonly pixels = new Map<string, Pixels>();
  private readonly composed = new Map<string, { pixels: Pixels; canvas: HTMLCanvasElement | null }>();

  constructor(
    private readonly textures: PieceTextures,
    private readonly content: GameContent,
  ) {}

  private layer(piece: string, act = false): Pixels {
    const cacheKey = act ? `act:${piece}` : piece;
    const hit = this.pixels.get(cacheKey);
    if (hit) return hit;
    const key = act ? actKey(piece) : textureKey(piece);
    if (!this.textures.exists(key)) throw new Error(`종이 인형 조각 없음: ${act ? '동작 ' : ''}${piece}`);
    const img = this.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const px = { w: c.width, h: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
    this.pixels.set(cacheKey, px);
    return px;
  }

  private entry(look: AvatarLook) {
    const key = lookKey(look);
    let e = this.composed.get(key);
    if (!e) {
      const colors = lookColors(look, this.content.avatar);
      const layers = pieceKeys(look, cutsHair).map((p) => ({
        pixels: this.layer(p),
        recolor: p === 'body' ? colors.skin : p.startsWith('hair_') ? colors.hair : undefined,
      }));
      e = { pixels: composeAvatar(layers, this.layer('shadow')), canvas: null };
      this.composed.set(key, e);
      if (this.composed.size > CACHE) this.composed.delete(this.composed.keys().next().value!);
    } else {
      // 최근에 쓴 것을 뒤로(오래된 것부터 버린다)
      this.composed.delete(key);
      this.composed.set(key, e);
    }
    return e;
  }

  /**
   * 동작 시트 합성(칸 48x48, 열 = motions.json frames, 행 = 방향). 외모가 같으면 캐시.
   * 걷기 합성과 같은 규칙이라 같은 옷·머리·피부색이 그대로 따라온다
   */
  composeAct(look: AvatarLook): Pixels {
    const key = `act|${lookKey(look)}`;
    const hit = this.composed.get(key);
    if (hit) return hit.pixels;
    const colors = lookColors(look, this.content.avatar);
    const layers = pieceKeys(look, cutsHair).map((p) => ({
      pixels: this.layer(p, true),
      recolor: p === 'body' ? colors.skin : p.startsWith('hair_') ? colors.hair : undefined,
    }));
    const pixels = composeLayers(layers, this.layer('shadow', true), ACT_SPEC);
    this.composed.set(key, { pixels, canvas: null });
    if (this.composed.size > CACHE) this.composed.delete(this.composed.keys().next().value!);
    return pixels;
  }

  /** 합성한 한 장(SHEET_W x SHEET_H: 열 0~4 걷기, 열 5 앉기 / 행 = down·left·right·up) */
  compose(look: AvatarLook): Pixels {
    return this.entry(look).pixels;
  }

  /** 같은 그림의 캔버스(미리보기용, 캐시) */
  canvas(look: AvatarLook): HTMLCanvasElement {
    const e = this.entry(look);
    if (!e.canvas) {
      const c = document.createElement('canvas');
      c.width = SHEET_W;
      c.height = SHEET_H;
      c.getContext('2d')!.putImageData(new ImageData(e.pixels.data as Uint8ClampedArray<ArrayBuffer>, SHEET_W, SHEET_H), 0, 0);
      e.canvas = c;
    }
    return e.canvas;
  }
}

/**
 * 주인공 스프라이트 텍스처(char_player 5x4 걷기, char_player_sit 4방향 앉기)를 외모에 맞춰 다시 그린다.
 * 프레임 번호는 예전 스프라이트 시트와 같아 그리는 쪽(WorldScene·전투 연출)은 바뀌지 않는다.
 */
export class PlayerAvatar {
  private readonly walk: Phaser.Textures.CanvasTexture;
  private readonly sit: Phaser.Textures.CanvasTexture;
  /** 동작 시트(char_player_act): 휘두르기·앉기·낚시·쓰러짐 */
  private readonly act: Phaser.Textures.CanvasTexture;
  private shown = '';

  constructor(
    textures: Phaser.Textures.TextureManager,
    private readonly art: AvatarArt,
    walkKey: string,
    sitKey: string,
    actTexKey = `${walkKey}_act`,
  ) {
    const walkW = FRAME_W * SIT_COL;
    // 씬을 다시 시작하면(타이틀 → 게임) 같은 키가 남아 있다
    for (const k of [walkKey, sitKey, actTexKey]) if (textures.exists(k)) textures.remove(k);
    this.walk = textures.createCanvas(walkKey, walkW, SHEET_H)!;
    this.sit = textures.createCanvas(sitKey, FRAME_W * DIR_ROWS, FRAME_H)!;
    const actCols = ACT_FRAMES.length;
    this.act = textures.createCanvas(actTexKey, ACT_CELL * actCols, ACT_CELL * DIR_ROWS)!;
    for (let row = 0; row < DIR_ROWS; row++) for (let col = 0; col < actCols; col++) this.act.add(row * actCols + col, 0, col * ACT_CELL, row * ACT_CELL, ACT_CELL, ACT_CELL);
    for (let row = 0; row < DIR_ROWS; row++) {
      for (let col = 0; col < SIT_COL; col++) this.walk.add(row * SIT_COL + col, 0, col * FRAME_W, row * FRAME_H, FRAME_W, FRAME_H);
      this.sit.add(row, 0, row * FRAME_W, 0, FRAME_W, FRAME_H);
    }
  }

  /** 프레임마다 불러도 된다: 외모가 바뀌었을 때만 다시 그린다 */
  update(look: AvatarLook): void {
    const key = lookKey(look);
    if (key === this.shown) return;
    this.shown = key;
    const src = this.art.canvas(look);
    const w = this.walk.context;
    w.clearRect(0, 0, this.walk.width, this.walk.height);
    w.drawImage(src, 0, 0, FRAME_W * SIT_COL, SHEET_H, 0, 0, FRAME_W * SIT_COL, SHEET_H);
    this.walk.refresh();
    const s = this.sit.context;
    s.clearRect(0, 0, this.sit.width, this.sit.height);
    // 앉기 열(세로 4칸) → 가로 한 줄
    for (let row = 0; row < DIR_ROWS; row++) s.drawImage(src, SIT_COL * FRAME_W, row * FRAME_H, FRAME_W, FRAME_H, row * FRAME_W, 0, FRAME_W, FRAME_H);
    this.sit.refresh();
    // 동작 시트도 같은 외모로(쓰러짐·휘두르기가 옷·머리를 그대로 따라온다)
    const act = this.art.composeAct(look);
    const a = this.act.context;
    a.clearRect(0, 0, this.act.width, this.act.height);
    a.putImageData(new ImageData(act.data as Uint8ClampedArray<ArrayBuffer>, act.w, act.h), 0, 0);
    this.act.refresh();
  }
}

export { SHEET_W, SHEET_H };
