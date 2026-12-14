// 전투 그리기: 몬스터 스프라이트, 예고(빨간 바닥·몸 번쩍임), 플레이어 동작 모션, 검기, 데미지 숫자.
// 상태는 sim(WorldState.combat)만 읽는다. 일회성 연출은 이벤트(combat.events)로 시작한다.
import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import type { Direction, WorldState } from '../../sim/core/types';
import { motionsOf } from '../actionMotion';
import { motionAt, motionLength } from '../motion';
import { monsterVisible } from '../../sim/systems/combat';
import { COMBO, COUNTER, DASH, ROLL } from '../../sim/systems/combatData';
import { currentPattern } from '../../sim/systems/combatDamage';
import { DEATH_TICKS } from '../../sim/systems/combatMonsters';
import { maxHpFor, stepTicks } from '../../sim/systems/difficulty';
import { FIN_ASSIST } from '../../sim/systems/finAssist';
import type { Area, CombatEvent, Monster } from '../../sim/systems/combatTypes';
import { nextFood } from '../../sim/systems/food';
import { foodTexture } from './foodSlotView';
import { assetUrl } from '../assetUrl';

const TILE = 32;
/** 캐릭터 발은 시뮬 좌표 + 6px(WorldScene FOOT_OFFSET과 같음) */
const FOOT = 6;
/** 바닥 예고는 deco(-10) 위, 캐릭터(깊이 = 타일 y ≥ 0) 아래 */
const DEPTH_GROUND = -5;
const DEPTH_FX = 4_000;

interface SheetSpec {
  w: number;
  h: number;
  /** 시트 안 발 위치(px, 위에서) */
  foot: number;
  idle: number[];
  move: number[];
  telegraph: number;
  attack: number;
  hurt: number;
  /** 오른쪽을 보는 그림이면 true(왼쪽일 때 뒤집음) */
  sideways: boolean;
  /** 공중에 떠 있는 높이(px) */
  hover: number;
}

/** tools/art/monsters.mjs의 프레임 배치와 맞춘다 */
const SHEETS: Record<string, SheetSpec> = {
  slime_green: { w: 32, h: 32, foot: 29, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  slime_blue: { w: 32, h: 32, foot: 29, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  slime_big: { w: 48, h: 32, foot: 29, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  shadow_blob: { w: 32, h: 32, foot: 28, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  shadow_bat: { w: 32, h: 32, foot: 29, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  shadow_wolf: { w: 48, h: 32, foot: 29, idle: [0], move: [1, 2], telegraph: 3, attack: 4, hurt: 5, sideways: true, hover: 0 },
  scarecrow: { w: 32, h: 48, foot: 45, idle: [0, 0, 1], move: [0], telegraph: 2, attack: 3, hurt: 4, sideways: false, hover: 0 },
  scarecrow_swing: { w: 32, h: 48, foot: 45, idle: [0, 0, 1], move: [0], telegraph: 2, attack: 3, hurt: 4, sideways: true, hover: 0 },
  dusk: { w: 48, h: 48, foot: 45, idle: [0, 1], move: [0, 1], telegraph: 2, attack: 3, hurt: 4, sideways: true, hover: 0 },
};
/** 슬라임 몸 색(죽을 때 퐁 터지는 방울 색). tools/art/monsters.mjs SLIME 팔레트의 base·light */
const SLIME_COLORS: Record<string, readonly [number, number]> = {
  slime_green: [0x6cc444, 0xc8f59a],
  slime_blue: [0x4a8ee0, 0xb4dcff],
  slime_big: [0x34a89c, 0xa4ecdf],
};
const isSlime = (kind: string) => kind in SLIME_COLORS;
/** 슬라임 한 번 통통 뛰는 시간(ms)·높이(px) */
const HOP_MS = 300;
const HOP_PX = 4;

/** 보스 잠수 프레임(바닥에 반쯤 가라앉음) */
const DUSK_SINK = 5;

function applyLook(sprite: Phaser.GameObjects.Sprite, bar: Phaser.GameObjects.Graphics, l: MonsterLook): void {
  if (l.frame !== undefined) sprite.setFrame(l.frame);
  if (l.alpha !== undefined) sprite.setAlpha(Math.max(0, Math.min(1, l.alpha)));
  if (l.scaleX !== undefined || l.scaleY !== undefined) sprite.setScale(l.scaleX ?? 1, l.scaleY ?? 1);
  if (l.dx || l.dy) sprite.setPosition(sprite.x + (l.dx ?? 0), sprite.y + (l.dy ?? 0));
  if (l.flipX !== undefined) sprite.setFlipX(l.flipX);
  if (l.tint !== undefined) sprite.setTint(l.tint);
  bar.clear();
}

export function preloadCombat(load: Phaser.Loader.LoaderPlugin): void {
  for (const [id, s] of Object.entries(SHEETS)) load.spritesheet(`mon_${id}`, assetUrl(`sprites/${id}.png`), { frameWidth: s.w, frameHeight: s.h });
  load.spritesheet('fx_slash', assetUrl('fx/slash.png'), { frameWidth: 48, frameHeight: 48 });
  load.spritesheet('ui_icons', assetUrl('ui/icons.png'), { frameWidth: 16, frameHeight: 16 });
}

interface Fx {
  obj: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
  age: number;
  life: number;
  update?: (fx: Fx) => void;
}

/**
 * 컷신 연출이 몬스터 그림을 잠깐 바꾸는 값(src/game/story/storyStage.ts). sim 상태는 그대로, 그림만.
 * keep: 사라진(쓰러진) 몬스터도 계속 그린다(쓰러진 보스가 컷신 대사 중에 보이게)
 */
export interface MonsterLook {
  frame?: number;
  alpha?: number;
  scaleX?: number;
  scaleY?: number;
  dx?: number;
  dy?: number;
  flipX?: boolean;
  tint?: number;
  keep?: boolean;
}

export class CombatView {
  /** 컷신 연출이 덮어쓰는 몬스터 그림(없으면 null) */
  look: ((m: Monster, world: WorldState) => MonsterLook | null) | null = null;
  private monsters = new Map<string, { sprite: Phaser.GameObjects.Sprite; bar: Phaser.GameObjects.Graphics; decoys: Phaser.GameObjects.Sprite[]; carry?: Phaser.GameObjects.Image }>();
  private ground: Phaser.GameObjects.Graphics;
  private stance: Phaser.GameObjects.Graphics;
  private food: Phaser.GameObjects.Image;
  private fx: Fx[] = [];
  private flashMs = new Map<string, number>();
  private clock = 0;
  private trailClock = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly content: GameContent,
    private readonly playerId: string,
    private readonly reducedMotion: boolean,
  ) {
    this.ground = scene.add.graphics().setDepth(DEPTH_GROUND);
    this.stance = scene.add.graphics().setDepth(DEPTH_FX - 1);
    this.food = scene.add.image(0, 0, 'ui_icons', 3).setDepth(DEPTH_FX).setVisible(false); // 먹는 중 머리 위 음식(가방 아이콘으로 바꿔 그림)
    if (!scene.textures.exists('fx_dot')) scene.make.graphics({}, false).fillStyle(0xffffff).fillRect(0, 0, 3, 3).generateTexture('fx_dot', 3, 3).destroy();
  }

  /** 이번 프레임 틱들에서 나온 이벤트로 일회성 연출 시작 */
  handle(events: readonly CombatEvent[], world: WorldState, playerSprite: Phaser.GameObjects.Sprite): void {
    for (const e of events) {
      switch (e.type) {
        case 'swing': {
          const pc = world.combat.players[e.playerId];
          if (pc && e.playerId === this.playerId) this.spawnSlash(playerSprite, pc.action.ax, pc.action.ay, e.combo === 3);
          break;
        }
        case 'hit': {
          this.flashMs.set(e.target === 'monster' ? e.id : `player:${e.id}`, 90);
          this.damageNumber(e.x, e.y, e.damage, e.target === 'player' ? '#ff6b7a' : e.heavy ? '#ffd25a' : '#ffffff', e.heavy);
          if (e.target === 'monster') this.sparks(e.x, e.y, e.heavy);
          break;
        }
        case 'counter': {
          const p = world.players[e.playerId];
          const pc = world.combat.players[e.playerId];
          if (p && pc) {
            this.popup(p.x, p.y - 1.4, '반격!', '#ffe27a');
            this.spawnSlash(playerSprite, pc.action.ax, pc.action.ay, true);
          }
          break;
        }
        case 'monster_dead': {
          const m = world.combat.monsters[e.monsterId];
          if (m && isSlime(m.kind)) this.slimePop(m.x, m.y, m.kind);
          break;
        }
        case 'decoy_pop': {
          this.popup(e.x, e.y - 1.2, '펑! 가짜다', '#d8c8f0');
          this.sparks(e.x, e.y, false);
          break;
        }
        case 'perfect_dodge': {
          const p = world.players[e.playerId];
          if (p) this.popup(p.x, p.y - 1.4, '완벽 회피!', '#bfe4ff');
          break;
        }
        case 'whiff': {
          const p = world.players[e.playerId];
          if (p && e.action === 'counter') this.popup(p.x, p.y - 1.4, '빗나감', '#b8b0c8');
          break;
        }
        case 'stance': {
          const p = world.players[e.playerId];
          if (p && e.playerId === this.playerId) this.popup(p.x, p.y - 1.6, e.on ? (e.auto ? (e.den ? '사냥터!' : '전투 시작!') : '전투하기 ON') : e.auto ? '다시 평소로' : e.quiet ? '전투하기 OFF — 잠시 자동 켜짐 꺼둠' : '전투하기 OFF', e.on ? '#ffd08a' : '#bfe4ff');
          break;
        }
        case 'loot':
          if (e.playerId === this.playerId) this.lootPopup(e);
          break;
        case 'eat': {
          const p = world.players[e.playerId];
          if (p) this.popup(p.x, p.y - 1.4, `+${e.heal}`, '#8ff0a0');
          break;
        }
        case 'assist': {
          // 핀 보조(src/sim/systems/finAssist.ts). 말은 말풍선이 맡고 여기선 몸짓만
          if (e.act === 'toss' && e.tx !== undefined && e.ty !== undefined) this.tossFood(e.x, e.y, e.tx, e.ty);
          else if (e.act === 'heal' && e.amount) this.popup(e.x, e.y - 1.4, `+${e.amount}`, '#8ff0a0');
          else if (e.act === 'taunt') this.popup(e.x, e.y - 1.5, '!', '#ffe27a', 16);
          else if (e.act === 'flee') this.popup(e.x, e.y - 1.5, '후다닥!', '#bfe4ff');
          break;
        }
        case 'telegraph': {
          // 보스(페이즈가 둘 이상) 예고 시작: 머리 위 "!"로 한 번 더 알린다
          const m = world.combat.monsters[e.monsterId];
          const def = m ? this.content.monsters?.[m.kind] : undefined;
          if (m && def && def.phases.length > 1 && !m.hidden) this.popup(m.x, m.y - 1.9, '!', '#ff6b7a', 18);
          break;
        }
        default:
          break;
      }
    }
  }

  /** 핀이 던진 주먹밥: (x, y) → (tx, ty) 포물선. 길이는 sim의 비행 틱(FIN_ASSIST.food.flight)과 맞춘다 */
  private tossFood(x: number, y: number, tx: number, ty: number): void {
    const key = foodTexture('rice_ball');
    if (!this.scene.textures.exists(key)) return;
    const img = this.scene.add.image(x * TILE, y * TILE - 20, key).setDepth(DEPTH_FX + 1).setScale(0.8);
    const life = (FIN_ASSIST.food.flight / 20) * 1000;
    this.fx.push({
      obj: img,
      age: 0,
      life,
      update: (fx) => {
        const k = Math.min(1, fx.age / fx.life);
        fx.obj.x = (x + (tx - x) * k) * TILE;
        fx.obj.y = (y + (ty - y) * k) * TILE - 20 - Math.sin(k * Math.PI) * 38;
        fx.obj.setRotation(k * Math.PI * 3);
      },
    });
  }

  draw(world: WorldState, shownMap: string, playerSprite: Phaser.GameObjects.Sprite, delta: number, slowed: boolean): void {
    this.clock += delta;
    for (const [k, v] of this.flashMs) this.flashMs.set(k, v - delta);
    this.drawMonsters(world, shownMap);
    this.drawPlayer(world, playerSprite, delta, slowed);
    this.updateFx(delta);
  }

  // ------------------------------------------------------------------ 몬스터

  /** 컷신 중에는 몬스터가 멈춰 있다: 얼어붙은 빨간 예고 장판이 대사 위에 남지 않게 그리지 않는다 */
  private frozenByCutscene = false;

  private drawMonsters(world: WorldState, shownMap: string): void {
    this.ground.clear();
    this.frozenByCutscene = !!world.story.cutscene;
    const seen = new Set<string>();
    for (const m of Object.values(world.combat.monsters)) {
      const look0 = this.content.monsters?.[m.kind]?.look;
      const sheet = look0?.sheet ?? m.kind;
      const spec = SHEETS[sheet];
      if (!spec || m.map !== shownMap || (!monsterVisible(m) && !this.look?.(m, world)?.keep)) continue;
      seen.add(m.id);
      let view = this.monsters.get(m.id);
      if (!view) {
        const sprite = this.scene.add.sprite(0, 0, `mon_${sheet}`, 0).setOrigin(0.5, spec.foot / spec.h);
        const bar = this.scene.add.graphics();
        view = { sprite, bar, decoys: [] };
        this.monsters.set(m.id, view);
      }
      this.drawMonster(view.sprite, view.bar, m, spec);
      // 변형 몬스터: 색·크기 (그림 시트는 같다)
      if (look0?.tint !== undefined) view.sprite.setTint(look0.tint);
      if (look0?.scale !== undefined) view.sprite.setScale(view.sprite.scaleX * look0.scale, view.sprite.scaleY * look0.scale);
      this.drawDecoys(view, m, spec, world);
      this.drawCarry(view, m);
      const look = this.look?.(m, world);
      if (look) applyLook(view.sprite, view.bar, look);
    }
    for (const [id, v] of this.monsters) {
      if (seen.has(id)) continue;
      v.sprite.destroy();
      v.bar.destroy();
      for (const d of v.decoys) d.destroy();
      v.carry?.destroy();
      this.monsters.delete(id);
    }
  }

  /** 짐을 진 몬스터(동료 부탁의 들쥐): 등에 보따리가 보인다. 쓰러지면 보따리도 사라진다(되찾은 짐은 좌판에 쌓인다) */
  private drawCarry(view: { sprite: Phaser.GameObjects.Sprite; carry?: Phaser.GameObjects.Image }, m: Monster): void {
    if (!this.content.monsters?.[m.kind]?.carry || !this.scene.textures.exists('req_carrier_sack')) return;
    view.carry ??= this.scene.add.image(0, 0, 'req_carrier_sack').setOrigin(0.5, 0.75);
    const s = view.sprite;
    view.carry.setVisible(m.mode !== 'dead').setPosition(s.x + (s.flipX ? 5 : -5), s.y - s.displayHeight * 0.42).setDepth(s.depth + 0.01).setAlpha(s.alpha);
  }

  /**
   * 보스 분신: 진짜와 같은 그림. 관찰 퍼즐 단서는 그림자 방향(진짜만 왼쪽 위, 분신은 오른쪽 아래로 그림자가 진다).
   * 예고·공격도 분신 자리에서 목표를 겨눠 그린다(sim의 decoyAim과 같은 식)
   */
  private drawDecoys(view: { sprite: Phaser.GameObjects.Sprite; decoys: Phaser.GameObjects.Sprite[] }, m: Monster, spec: SheetSpec, world: WorldState): void {
    const spots = m.decoys ?? [];
    // 진짜와 같은 그림 시트(몬스터 id가 아니라 look.sheet: 그림자 졸개 대장은 dusk 시트를 색만 바꿔 쓴다)
    const key = view.sprite.texture.key;
    for (const s of view.decoys) if (s.texture.key !== key) s.setTexture(key);
    while (view.decoys.length < spots.length) view.decoys.push(this.scene.add.sprite(0, 0, key, 0).setOrigin(0.5, spec.foot / spec.h));
    while (view.decoys.length > spots.length) view.decoys.pop()!.destroy();
    const def = this.content.monsters?.[m.kind];
    const step = def ? currentPattern(def, m)?.steps[m.stepIndex] : undefined;
    const target = m.target ? world.players[m.target] : undefined;
    // 색·크기도 진짜와 같게(구별 단서는 그림자 방향뿐)
    const tint = def?.look?.tint;
    spots.forEach((d, i) => {
      const s = view.decoys[i]!;
      s.setFrame(view.sprite.frame.name as unknown as number).setPosition(Math.round(d.x * TILE), Math.round(d.y * TILE + FOOT)).setDepth(d.y).setFlipX(view.sprite.flipX).setScale(view.sprite.scaleX, view.sprite.scaleY);
      if (tint !== undefined) s.setTint(tint).setTintMode(Phaser.TintModes.MULTIPLY);
      else s.clearTint();
      this.ground.fillStyle(0x140c1e, 0.45).fillEllipse(d.x * TILE + 7, d.y * TILE + FOOT + 1, 22, 6);
      const len = target ? Math.hypot(target.x - d.x, target.y - d.y) || 1 : 1;
      const ax = target ? (target.x - d.x) / len : m.ax;
      const ay = target ? (target.y - d.y) / len : m.ay;
      if (step?.kind === 'telegraph' && step.area) this.drawArea(step.area, d.x, d.y, ax, ay, Math.min(1, m.t / stepTicks(step, m.kind, m.map)));
      if (step?.kind === 'attack' && step.hitbox?.shape === 'fan') this.drawLances(step.hitbox, d.x, d.y, ax, ay, m.t / stepTicks(step, m.kind, m.map));
    });
    if (spots.length > 0) this.ground.fillStyle(0x140c1e, 0.45).fillEllipse(m.x * TILE - 7, m.y * TILE + FOOT - 1, 22, 6);
  }

  /** 그림자 창 발사: 갈래마다 끝으로 날아가는 창 */
  private drawLances(area: Extract<Area, { shape: 'fan' }>, x: number, y: number, ax: number, ay: number, progress: number): void {
    const g = this.ground;
    const px = x * TILE;
    const py = y * TILE + FOOT / 2;
    for (let i = 0; i < area.count; i++) {
      const deg = area.count === 1 ? 0 : -area.spread / 2 + (area.spread * i) / (area.count - 1);
      const r = Phaser.Math.DegToRad(deg);
      const bx = ax * Math.cos(r) - ay * Math.sin(r);
      const by = ax * Math.sin(r) + ay * Math.cos(r);
      const head = area.length * TILE * Math.min(1, 0.35 + progress);
      const tail = Math.max(0, head - TILE * 1.6);
      g.lineStyle(4, 0x2a1c3e, 0.9).lineBetween(px + bx * tail, py + by * tail, px + bx * head, py + by * head);
      g.lineStyle(2, 0xb89ae8, 1).lineBetween(px + bx * tail, py + by * tail, px + bx * head, py + by * head);
      g.fillStyle(0xf0e0ff, 1).fillCircle(px + bx * head, py + by * head, 2);
    }
  }

  private drawMonster(sprite: Phaser.GameObjects.Sprite, bar: Phaser.GameObjects.Graphics, m: Monster, spec: SheetSpec): void {
    const def = this.content.monsters?.[m.kind];
    const step = def ? currentPattern(def, m)?.steps[m.stepIndex] : undefined;
    const phase = step?.kind ?? null;
    const anim = (frames: number[], ms: number) => frames[Math.floor(this.clock / ms) % frames.length]!;
    let frame = anim(spec.idle, 260);
    if (m.mode === 'chase' || m.mode === 'return') frame = anim(spec.move, m.kind === 'shadow_bat' ? 110 : 150);
    if (m.kind === 'shadow_bat') frame = anim(spec.move, phase === 'recover' ? 200 : 110);
    if (phase === 'telegraph') frame = spec.telegraph;
    if (phase === 'attack') frame = spec.attack;
    if (m.mode === 'hurt' || m.mode === 'stagger' || m.mode === 'dead') frame = spec.hurt;
    // 보스 잠수: 바닥에 가라앉은 그림자만
    if (m.hidden && m.kind === 'dusk') frame = DUSK_SINK;

    let bob = m.kind === 'shadow_bat' && phase !== 'attack' ? Math.sin(this.clock / 160) * 2 : 0;
    // 슬라임: 움직일 땐 통통 튀며(땅에 닿는 순간 눌린 프레임), 공격은 살짝 떠서 덮친다. 그림자는 바닥에 남는다
    const slime = isSlime(m.kind);
    let hop = 0;
    if (slime && m.mode !== 'dead' && m.mode !== 'hurt' && m.mode !== 'stagger' && phase !== 'telegraph') {
      if (phase === 'attack') hop = 3;
      else if (m.mode === 'chase' || m.mode === 'return' || phase === 'recover') {
        const k = Math.abs(Math.sin((this.clock / HOP_MS) * Math.PI + m.spawnX));
        hop = this.reducedMotion ? 0 : Math.round(k * HOP_PX);
        frame = k < 0.25 ? spec.idle[1]! : spec.idle[0]!;
      }
      bob = -hop;
    }
    // 예고 중에는 살짝 떨린다
    const shake = phase === 'telegraph' && !this.reducedMotion ? Math.sin(this.clock / 22) * 1 : 0;
    sprite
      .setFrame(frame)
      .setPosition(Math.round(m.x * TILE + shake), Math.round(m.y * TILE + FOOT - spec.hover + bob))
      .setDepth(m.y)
      .setFlipX(spec.sideways && m.ax < 0);
    if (slime && m.mode !== 'dead') {
      // 바닥 그림자: 뛰어오르면 작고 옅어진다(밤·비에도 발밑이 읽히게)
      const k = 1 - hop / (HOP_PX * 2);
      this.ground.fillStyle(0x140c1e, 0.38 * k).fillEllipse(m.x * TILE, m.y * TILE + FOOT - 1, spec.w * 0.6 * k, 6 * k);
    }

    // 색: 피격 흰색 번쩍임 > 예고 번쩍임 > 경직(푸른빛) > 기본
    sprite.clearTint();
    const flash = this.flashMs.get(m.id) ?? 0;
    if (flash > 0) sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    else if (phase === 'telegraph') {
      const on = Math.floor(this.clock / 70) % 2 === 0;
      if (on && !this.reducedMotion) sprite.setTint(0xffe0e6).setTintMode(Phaser.TintModes.FILL);
      else sprite.setTint(0xff7080);
    } else if (m.mode === 'stagger') sprite.setTint(0x9fc4ff);

    // 죽음: 슬라임은 옆으로 퍼지며 퐁 터지고(방울은 handle의 monster_dead), 나머지는 작아지며 사라짐
    if (m.mode === 'dead' && slime) {
      const k = Math.min(1, m.t / Math.max(1, DEATH_TICKS * 0.5));
      sprite.setAlpha(1 - k).setScale(1 + k * 0.7, 1 - k * 0.6);
    } else if (m.mode === 'dead') {
      const k = 1 - m.t / DEATH_TICKS;
      sprite.setAlpha(k).setScale(1 + (1 - k) * 0.3, k);
    } else if (slime && (m.mode === 'hurt' || m.mode === 'stagger')) {
      // 맞으면 찌그러졌다가 출렁이며 돌아온다
      const w = this.reducedMotion ? 0 : Math.sin(this.clock / 45) * 0.06;
      sprite.setAlpha(1).setScale(1.12 + w, 0.88 - w);
    } else sprite.setAlpha(m.hidden ? 0.55 : 1).setScale(1);

    // 예고 영역
    if (phase === 'telegraph' && step?.area && !this.frozenByCutscene) {
      const progress = Math.min(1, m.t / stepTicks(step, m.kind, m.map));
      this.drawArea(step.area, m.x, m.y, m.ax, m.ay, progress);
    }
    if (phase === 'attack' && step?.hitbox?.shape === 'fan') this.drawLances(step.hitbox, m.x, m.y, m.ax, m.ay, m.t / stepTicks(step, m.kind, m.map));

    // 체력 바(맞은 뒤에만)
    bar.clear();
    // 보스는 위쪽 큰 체력 바(BossHud)만: 머리 위 바가 있으면 분신과 진짜가 바로 구별된다
    if (def && m.mode !== 'dead' && m.hp < maxHpFor(def, m.map) && m.kind !== 'dusk') {
      const w = 22;
      const x = Math.round(m.x * TILE - w / 2);
      const y = Math.round(m.y * TILE + FOOT - spec.foot - 5 + bob);
      bar.fillStyle(0x1a1020, 0.85).fillRect(x - 1, y - 1, w + 2, 5);
      bar.fillStyle(0xe0475e, 1).fillRect(x, y, Math.max(1, Math.round((w * m.hp) / maxHpFor(def, m.map))), 3);
      bar.setDepth(m.y + 0.01);
    }
  }

  private drawArea(area: Area, x: number, y: number, ax: number, ay: number, progress: number): void {
    const g = this.ground;
    const px = x * TILE;
    const py = y * TILE + FOOT / 2;
    const fill = 0.16 + 0.28 * progress;
    g.fillStyle(0xff2a44, fill);
    // 테두리는 두껍게, 터지기 직전(80%~)엔 흰 테두리로 "지금!"을 알린다(동작 줄이기면 깜빡이지 않고 고정)
    const last = progress >= 0.8 && (this.reducedMotion || Math.floor(this.clock / 60) % 2 === 0);
    g.lineStyle(2, last ? 0xffffff : 0xff6070, last ? 0.95 : 0.6 + 0.4 * progress);
    const angle = Math.atan2(ay, ax);
    if (area.shape === 'fan') {
      // 갈래마다 직선 예고(보스 그림자 창)
      for (let i = 0; i < area.count; i++) {
        const deg = area.count === 1 ? 0 : -area.spread / 2 + (area.spread * i) / (area.count - 1);
        const r = Phaser.Math.DegToRad(deg);
        const bx = ax * Math.cos(r) - ay * Math.sin(r);
        const by = ax * Math.sin(r) + ay * Math.cos(r);
        this.drawArea({ shape: 'line', length: area.length, width: area.width }, x, y, bx, by, progress);
      }
      return;
    }
    if (area.shape === 'circle') {
      const cx = px + ax * area.forward * TILE;
      const cy = py + ay * area.forward * TILE;
      g.fillCircle(cx, cy, area.radius * TILE);
      g.strokeCircle(cx, cy, area.radius * TILE);
      // 차오르는 안쪽 원: 언제 터지는지 읽기 쉽게
      g.fillStyle(0xff2a44, 0.25).fillCircle(cx, cy, area.radius * TILE * progress);
    } else if (area.shape === 'line') {
      const len = area.length * TILE;
      const hw = (area.width * TILE) / 2;
      const nx = -ay;
      const ny = ax;
      const pts = [
        new Phaser.Math.Vector2(px + nx * hw, py + ny * hw),
        new Phaser.Math.Vector2(px + ax * len + nx * hw, py + ay * len + ny * hw),
        new Phaser.Math.Vector2(px + ax * len - nx * hw, py + ay * len - ny * hw),
        new Phaser.Math.Vector2(px - nx * hw, py - ny * hw),
      ];
      g.fillPoints(pts, true);
      g.strokePoints(pts, true);
      // 진행 막대
      const fillLen = len * progress;
      g.fillStyle(0xff2a44, 0.3).fillPoints(
        [
          new Phaser.Math.Vector2(px + nx * hw, py + ny * hw),
          new Phaser.Math.Vector2(px + ax * fillLen + nx * hw, py + ay * fillLen + ny * hw),
          new Phaser.Math.Vector2(px + ax * fillLen - nx * hw, py + ay * fillLen - ny * hw),
          new Phaser.Math.Vector2(px - nx * hw, py - ny * hw),
        ],
        true,
      );
    } else {
      const half = Phaser.Math.DegToRad(area.angle / 2);
      g.beginPath();
      g.slice(px, py, area.radius * TILE, angle - half, angle + half, false);
      g.closePath();
      g.fillPath();
      g.strokePath();
      g.fillStyle(0xff2a44, 0.25);
      g.beginPath();
      g.slice(px, py, area.radius * TILE * progress, angle - half, angle + half, false);
      g.closePath();
      g.fillPath();
    }
  }

  // ------------------------------------------------------------------ 플레이어

  private drawPlayer(world: WorldState, sprite: Phaser.GameObjects.Sprite, delta: number, slowed: boolean): void {
    const pc = world.combat.players[this.playerId];
    sprite.clearTint().setAngle(0).setScale(1).setAlpha(1);
    this.stance.clear();
    this.food.setVisible(false);
    // 컷신 중에는 전투가 멈춰 있다: 멈춘 휘두르기·피격 자세를 그대로 그리지 않고 평소 모습으로
    if (!pc || world.story.cutscene) return;
    const a = pc.action;
    switch (a.kind) {
      case 'attack': {
        // 칼 휘두르기: 뒤로 젖힘 → 베기 → 휘두른 뒤 프레임(동작 표 sword_swing). 판정 단계(선딜·판정·후딜)에 맞춘다
        const def = COMBO[Math.min(Math.max(a.combo, 1), COMBO.length) - 1]!;
        const ms = a.t < def.startup ? 20 : a.t < def.startup + def.active ? 100 : 200;
        const dir: Direction = Math.abs(a.ax) >= Math.abs(a.ay) ? (a.ax < 0 ? 'left' : 'right') : a.ay < 0 ? 'up' : 'down';
        motionsOf(this.scene).hold(this.playerId, 'sword_swing', dir, ms);
        sprite.x += Math.round(a.ax * 2);
        sprite.y += Math.round(a.ay * 2);
        break;
      }
      case 'roll': {
        // 뛰어들기 → 몸 말기 → 등으로 넘어가기 → 무릎으로 일어서기(동작 표 roll). 등으로 넘어간 프레임은 반대로 그려 반 바퀴 돈 모습
        const ms = (a.t / ROLL.ticks) * motionLength('roll');
        const side: Direction = a.ax < 0 || (a.ax === 0 && a.ay < 0) ? 'left' : 'right';
        const over = motionAt('roll', ms).frame === 'roll2';
        motionsOf(this.scene).hold(this.playerId, 'roll', over ? (side === 'left' ? 'right' : 'left') : side, ms);
        break;
      }
      case 'dash':
        if (a.t < DASH.startup) sprite.setScale(1.1, 0.88);
        else if (a.t < DASH.startup + DASH.active) {
          sprite.setScale(1.15, 0.92);
          this.trailClock += delta;
          if (this.trailClock > 30) {
            this.trailClock = 0;
            this.afterimage(sprite);
          }
        }
        break;
      case 'counter':
        if (a.t < COUNTER.window) {
          // 자세: 발밑에 푸른 원, 몸은 푸르게
          const k = 1 - a.t / COUNTER.window;
          this.stance.lineStyle(2, 0x9fd0ff, 0.4 + 0.6 * k).strokeCircle(sprite.x, sprite.y - 14, 16 + 4 * (1 - k));
          sprite.setTint(0xbfe0ff);
        } else sprite.setTint(0x9a90a8); // 빈틈: 칙칙하게
        break;
      case 'counter_strike':
        sprite.setScale(1.08, 0.95);
        break;
      case 'eat':
        sprite.y -= Math.abs(Math.sin(a.t * 0.8)) * 2;
        {
          // 지금 먹고 있는 음식 = 다 먹는 순간 가방에서 고를 음식
          const id = nextFood(world.inventories[this.playerId], this.content);
          const key = id ? foodTexture(id) : null;
          if (key && this.scene.textures.exists(key) && this.food.texture.key !== key) this.food.setTexture(key);
          this.food.setPosition(sprite.x, sprite.y - 44).setVisible(true);
        }
        break;
      case 'hurt':
        // 맞은 자세(뒤로 젖히며 눈을 질끈)는 동작 시트 프레임
        motionsOf(this.scene).hold(this.playerId, 'hurt', world.players[this.playerId]?.dir ?? 'down', 0);
        break;
      case 'down':
        // 쓰러짐은 몸 자세 시트의 기절 프레임이 그린다(src/game/characterPose.ts)
        break;
      default:
        break;
    }
    // 무적 깜빡임(구르기·쓰러짐 제외)
    if (pc.invuln > 0 && a.kind !== 'roll' && a.kind !== 'counter_strike' && Math.floor(this.clock / 60) % 2 === 0) sprite.setAlpha(0.45);
    if (a.kind === 'roll' && pc.invuln > 0) sprite.setAlpha(0.7);
    const flash = this.flashMs.get(`player:${this.playerId}`) ?? 0;
    // 슬로우 색은 곱하기로(번쩍임의 FILL 모드가 남으면 몸 전체가 크림색 실루엣이 된다)
    if (flash > 0) sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    else if (slowed && !this.reducedMotion) sprite.setTint(0xfff2c0).setTintMode(Phaser.TintModes.MULTIPLY);
  }

  // ------------------------------------------------------------------ 효과

  private spawnSlash(sprite: Phaser.GameObjects.Sprite, ax: number, ay: number, heavy: boolean): void {
    const x = sprite.x + ax * 14;
    const y = sprite.y - 16 + ay * 14;
    const base = heavy ? 3 : 0;
    const s = this.scene.add.sprite(x, y, 'fx_slash', base).setRotation(Math.atan2(ay, ax)).setDepth(DEPTH_FX).setOrigin(14 / 48, 0.5);
    if (heavy) s.setScale(1.2);
    this.fx.push({
      obj: s,
      age: 0,
      life: 150,
      update: (fx) => (fx.obj as Phaser.GameObjects.Sprite).setFrame(base + Math.min(2, Math.floor((fx.age / fx.life) * 3))),
    });
  }

  private afterimage(sprite: Phaser.GameObjects.Sprite): void {
    const g = this.scene.add
      .image(sprite.x, sprite.y, sprite.texture.key, sprite.frame.name)
      .setOrigin(sprite.originX, sprite.originY)
      .setScale(sprite.scaleX, sprite.scaleY)
      .setDepth(sprite.depth - 0.01)
      .setTint(0x9fd0ff)
      .setTintMode(Phaser.TintModes.FILL)
      .setAlpha(0.5);
    this.fx.push({ obj: g, age: 0, life: 160, update: (fx) => fx.obj.setAlpha(0.5 * (1 - fx.age / fx.life)) });
  }

  private sparks(x: number, y: number, heavy: boolean): void {
    const n = heavy ? 8 : 5;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + this.clock;
      const sp = (heavy ? 1.3 : 0.9) * (0.6 + ((i * 37) % 10) / 20);
      const dot = this.scene.add
        .image(x * TILE, y * TILE - 8, 'fx_dot')
        .setDepth(DEPTH_FX)
        .setTint(heavy ? 0xffd25a : 0xffffff)
        .setTintMode(Phaser.TintModes.FILL);
      const vx = Math.cos(ang) * sp;
      const vy = Math.sin(ang) * sp;
      this.fx.push({
        obj: dot,
        age: 0,
        life: 220,
        update: (fx) => {
          fx.obj.x += vx;
          fx.obj.y += vy;
          fx.obj.setAlpha(1 - fx.age / fx.life);
        },
      });
    }
  }

  /** 슬라임이 쓰러지면 퐁! 몸 색 방울이 사방으로 튄다 */
  private slimePop(x: number, y: number, kind: string): void {
    const [base, light] = SLIME_COLORS[kind]!;
    const n = this.reducedMotion ? 6 : 12;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const sp = 1.1 + ((i * 53) % 7) / 10;
      const dot = this.scene.add
        .image(x * TILE, y * TILE - 6, 'fx_dot')
        .setDepth(DEPTH_FX)
        .setScale(i % 3 === 0 ? 1.4 : 1)
        .setTint(i % 2 === 0 ? base : light)
        .setTintMode(Phaser.TintModes.FILL);
      const vx = Math.cos(ang) * sp;
      let vy = Math.sin(ang) * sp * 0.7 - 1.2;
      this.fx.push({
        obj: dot,
        age: 0,
        life: 380,
        update: (fx) => {
          fx.obj.x += vx;
          fx.obj.y += vy;
          vy += 0.12;
          fx.obj.setAlpha(1 - fx.age / fx.life);
        },
      });
    }
    this.popup(x, y - 0.6, '퐁!', '#e8fff0', 11);
  }

  private damageNumber(x: number, y: number, value: number, color: string, heavy: boolean): void {
    this.popup(x, y - 1, String(value), color, heavy ? 16 : 12);
  }

  /** 싸움 보상: 쓰러진 자리(습격은 덤불) 위에 「+n닢」과 받은 아이템 아이콘·수를 차례로 띄운다 */
  private lootPopup(e: Extract<CombatEvent, { type: 'loot' }>): void {
    const big = e.boss || e.clear;
    const life = big ? 2600 : 1600;
    const x = e.x * TILE;
    const top = (e.y - 1.3) * TILE;
    const rise = (obj: Phaser.GameObjects.Image, y0: number, delay: number) => {
      obj.setAlpha(0);
      this.fx.push({
        obj,
        age: -delay,
        life,
        update: (fx) => {
          const k = Math.max(0, fx.age) / fx.life;
          fx.obj.y = y0 - (this.reducedMotion ? 0 : 14 * Math.sqrt(k));
          fx.obj.setAlpha(fx.age < 0 ? 0 : k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25);
        },
      });
    };
    const label = (text: string, y: number, color: string, size: number) =>
      this.scene.add.text(x, y, text, { fontFamily: 'sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#1a1020', strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(DEPTH_FX + 2);
    let y = top;
    let delay = 0;
    if (e.clear) {
      const t = label('습격을 막았다!', y - 22, '#ffe27a', 14) as unknown as Phaser.GameObjects.Image;
      rise(t, y - 22, 0);
      delay = 120;
    }
    if (e.nip > 0) {
      const t = label(`+${e.nip}닢`, y, '#ffd25a', big ? 15 : 12) as unknown as Phaser.GameObjects.Image;
      rise(t, y, delay);
      delay += 140;
      y += 6;
    }
    const n = e.items.length;
    e.items.forEach((it, i) => {
      const cx = x + (i - (n - 1) / 2) * 26;
      const key = foodTexture(it.id);
      if (this.scene.textures.exists(key)) {
        const img = this.scene.add.image(cx, y + 6, key).setDepth(DEPTH_FX + 1).setScale(big ? 1.5 : 1.1);
        rise(img, y + 6, delay + i * 100);
      }
      if (it.count > 1) {
        const t = label(`×${it.count}`, y + 16, '#ffffff', 10) as unknown as Phaser.GameObjects.Image;
        t.x = cx + 8;
        rise(t, y + 16, delay + i * 100);
      }
    });
  }

  private popup(x: number, y: number, text: string, color: string, size = 12): void {
    const t = this.scene.add
      .text(x * TILE, y * TILE, text, { fontFamily: 'sans-serif', fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#1a1020', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_FX + 1);
    const y0 = t.y;
    this.fx.push({
      obj: t as unknown as Phaser.GameObjects.Image,
      age: 0,
      life: 650,
      update: (fx) => {
        const k = fx.age / fx.life;
        fx.obj.y = y0 - 18 * Math.sqrt(k);
        fx.obj.setAlpha(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      },
    });
  }

  private updateFx(delta: number): void {
    this.fx = this.fx.filter((fx) => {
      fx.age += delta;
      if (fx.age >= fx.life) {
        fx.obj.destroy();
        return false;
      }
      fx.update?.(fx);
      return true;
    });
  }

  /** 맵 전환 등으로 화면을 비울 때 */
  clear(): void {
    for (const v of this.monsters.values()) {
      v.sprite.destroy();
      v.bar.destroy();
    }
    this.monsters.clear();
    for (const fx of this.fx) fx.obj.destroy();
    this.fx = [];
    this.ground.clear();
  }
}
