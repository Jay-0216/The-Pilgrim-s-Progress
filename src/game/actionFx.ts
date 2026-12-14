// actionCues(순수)가 고른 동작을 캐릭터에 걸고, 받은·먹는 아이템 아이콘을 머리 위에 잠깐 띄운다.
// 동작 프레임은 actionMotion.ts가 입힌다(장면이 캐릭터를 그린 뒤 apply).
import Phaser from 'phaser';
import type { GameContent } from '../sim/content/types';
import type { Direction, WorldState } from '../sim/core/types';
import type { CombatEvent } from '../sim/systems/combatTypes';
import { actionCues, type ActionCue } from './actionCues';
import { motionsOf } from './actionMotion';
import { assetUrl } from './assetUrl';

const itemIconKey = (id: string) => `icon_${id}`;

const DEPTH_FX = 4_000;
const ICON_MS = 1100;
const HEAD = 46;
/** 걸으면 바로 끊는 동작(제자리에서 하는 것) */
const STILL = new Set(['give', 'take', 'pickup', 'eat', 'work', 'cheer', 'startle']);

interface Icon {
  actor: string;
  img: Phaser.GameObjects.Image;
  age: number;
  offset: number;
}

const toward = (from: { x: number; y: number }, to: { x: number; y: number }): Direction => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
};

export class ActionFx {
  private prev: WorldState | null = null;
  private icons: Icon[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly content: GameContent,
    private readonly playerId: string,
    private readonly reducedMotion: boolean,
  ) {}

  /** 상태가 바뀐 것을 보고 동작·아이콘을 건다(프레임마다 한 번) */
  update(world: WorldState, events: readonly CombatEvent[], sprites: Readonly<Record<string, Phaser.GameObjects.Sprite>>, delta: number): void {
    const prev = this.prev;
    this.prev = world;
    // 불러오기·새 게임처럼 다른 세계로 바뀐 첫 프레임은 비교하지 않는다
    if (prev && prev.seed === world.seed && world.tick >= prev.tick) for (const c of actionCues(prev, world, events, this.playerId, this.content)) this.play(world, c, sprites);
    const motions = motionsOf(this.scene);
    for (const [id, who] of Object.entries(sprites)) {
      const moving = (world.players[id] ?? world.npcs[id])?.moving;
      const playing = motions.playing(id);
      if (moving && playing && STILL.has(playing) && who.visible) motions.stop(id);
    }
    this.icons = this.icons.filter((i) => {
      i.age += delta;
      const who = sprites[i.actor];
      if (i.age >= ICON_MS || !who) {
        i.img.destroy();
        return false;
      }
      const rise = this.reducedMotion ? 8 : Math.min(8, i.age / 30);
      i.img.setPosition(who.x + i.offset, who.y - HEAD - rise).setAlpha(Math.min(1, (ICON_MS - i.age) / 250)).setVisible(who.visible);
      return true;
    });
  }

  private play(world: WorldState, c: ActionCue, sprites: Readonly<Record<string, Phaser.GameObjects.Sprite>>): void {
    const who = world.players[c.actor] ?? world.npcs[c.actor];
    if (!who || !sprites[c.actor]) return;
    const motions = motionsOf(this.scene);
    motions.stop(c.actor);
    motions.start(c.actor, c.motion, c.face ? toward(who, c.face) : who.dir);
    // 한 번에 여러 개를 받으면 세 개까지만 나란히
    const items = (c.items ?? []).slice(0, 3);
    items.forEach((item, k) => this.icon(c.actor, item, (k - (items.length - 1) / 2) * 18));
  }

  private icon(actor: string, item: string, offset: number): void {
    if (!this.content.items[item]) return;
    const key = itemIconKey(item);
    const add = (): void => {
      this.icons.push({ actor, offset, age: 0, img: this.scene.add.image(-100, -100, key).setDepth(DEPTH_FX).setOrigin(0.5, 1) });
    };
    if (this.scene.textures.exists(key)) return add();
    // 아이콘은 필요할 때 읽는다(상점·줍기 아이템만 미리 읽혀 있다)
    this.scene.load.image(key, assetUrl(`items/${item}.png`));
    this.scene.load.once(`filecomplete-image-${key}`, add);
    this.scene.load.start();
  }

  destroy(): void {
    for (const i of this.icons) i.img.destroy();
    this.icons = [];
  }
}
