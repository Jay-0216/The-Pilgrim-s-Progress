import Phaser from 'phaser';
import type { GameContent, MapObject } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { fillLine } from '../../sim/story/text';
import type { Action } from '../ui/interactView';
import { follow, stackBubbles, type BubbleBox } from './bubbleLayout';
import './bubbles.css';

const TILE = 32;
/** 캐릭터 머리 위(발 기준점에서 위로) */
const HEAD_OFFSET = 44;
/** 말풍선이 덮지 않게 비켜 갈 사람 몸(이름표 포함, 월드 px) */
const BODY_W = 22;
const BODY_H = 54;
/** 몸을 피해 말풍선을 올리는 최대 높이(월드 px). 넘으면 옆으로 */
const MAX_LIFT = 70;
/** deco(-10) 바로 위, 캐릭터(깊이 = 타일 y ≥ 0) 아래 */
const DEPTH_FX = -9;

interface CharacterView {
  sprite: Phaser.GameObjects.Sprite;
  /** 화면 밖일 때 말풍선 앞에 붙일 이름 */
  name: string;
}

/** 말풍선이 따라 움직이지 않는 여유(월드 px). 반올림 떨림 ±1도트보다 조금 크게 */
const BUBBLE_SLACK = 1.6;

interface BubbleEntry {
  el: HTMLElement;
  key: string;
  x: number;
  y: number;
  /** 겹치지 않게 올린 높이 */
  lift: number;
  w: number;
  h: number;
  scale?: number;
}

/**
 * 상호작용 연출. 시뮬 상태(interact 말풍선·밀려남)와 맵 사물을 읽기만 한다.
 *   - 머리 위 한국어 말풍선(DOM, 대화창과 별개). 화면 밖 NPC의 고함은 화면 가장자리에 붙여 보여 준다
 *   - "[E] 앉기" 같은 사물 안내(NPC 대화 안내는 대화창이 그린다)
 *   - 꽃·작물 밟으면 흔들림, 분수 물 튀김, 뜨거움 번쩍임, 모닥불·벽난로 불빛과 불티
 */
export class WorldFx {
  private root = document.createElement('div');
  private prompt = document.createElement('div');
  private bubbleEls = new Map<string, BubbleEntry>();
  private rectKey = '';
  private map: Phaser.Tilemaps.Tilemap | null = null;
  private mapId = '';
  private ambient: Phaser.GameObjects.GameObject[] = [];
  private ambientTimers: Phaser.Time.TimerEvent[] = [];
  private lastCell = '';
  private seenFx = new Set<string>();
  private wasPushed = false;

  constructor(
    private scene: Phaser.Scene,
    private content: GameContent,
    private playerId: string,
  ) {
    this.root.className = 'ui-root fx-root';
    this.prompt.className = 'ui-prompt fx-prompt';
    this.prompt.hidden = true;
    this.root.appendChild(this.prompt);
    document.body.appendChild(this.root);
  }

  destroy(): void {
    this.clearAmbient();
    this.root.remove();
  }

  private objects(): MapObject[] {
    return this.content.maps[this.mapId]?.objects ?? [];
  }

  /** 맵이 바뀌면 그 맵의 불빛을 새로 깐다 */
  setMap(id: string, map: Phaser.Tilemaps.Tilemap): void {
    this.clearAmbient();
    this.map = map;
    this.mapId = id;
    this.lastCell = '';
    for (const o of this.objects()) if (o.kind === 'hot') this.addFireGlow(o);
  }

  private clearAmbient(): void {
    for (const t of this.ambientTimers) t.remove();
    for (const g of this.ambient) g.destroy();
    this.ambientTimers = [];
    this.ambient = [];
  }

  private addFireGlow(o: MapObject): void {
    const campfire = o.props.source === 'campfire';
    // 모닥불은 영역 가운데, 벽난로·화덕은 영역 바로 위(벽에 붙은 불)
    const x = (o.x + o.w / 2) * TILE;
    const y = campfire ? (o.y + o.h / 2) * TILE : o.y * TILE - 10;
    const glow = this.scene.add.circle(x, y, campfire ? 26 : 18, 0xffa040, 0.18).setDepth(DEPTH_FX).setBlendMode(Phaser.BlendModes.ADD);
    this.scene.tweens.add({ targets: glow, alpha: 0.32, scale: 1.12, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.ambient.push(glow);
    if (!campfire) return;
    const timer = this.scene.time.addEvent({
      delay: 260,
      loop: true,
      callback: () => {
        const ember = this.scene.add.rectangle(x + Phaser.Math.Between(-6, 6), y - 4, 2, 2, 0xffd04a).setDepth(5_000);
        this.scene.tweens.add({
          targets: ember,
          y: y - Phaser.Math.Between(22, 36),
          x: ember.x + Phaser.Math.Between(-6, 6),
          alpha: 0,
          duration: Phaser.Math.Between(600, 900),
          onComplete: () => ember.destroy(),
        });
      },
    });
    this.ambientTimers.push(timer);
  }

  /** 밟은 꽃·작물 타일을 잠깐 스프라이트로 바꿔 흔든다 */
  private sway(cx: number, cy: number): void {
    const layer = this.map?.getLayer('deco')?.tilemapLayer;
    const tile = layer?.getTileAt(cx, cy);
    const tileset = this.map?.tilesets[0];
    if (!tile || tile.index < 0 || !tileset || tile.alpha < 1) return;
    const tex = this.scene.textures.get('tiles_village');
    const frame = `deco_${tile.index}`;
    if (!tex.has(frame)) {
      const id = tile.index - tileset.firstgid;
      tex.add(frame, 0, (id % tileset.columns) * TILE, Math.floor(id / tileset.columns) * TILE, TILE, TILE);
    }
    const img = this.scene.add.image(cx * TILE + 16, cy * TILE + 30, 'tiles_village', frame).setOrigin(0.5, 30 / 32).setDepth(DEPTH_FX);
    tile.setAlpha(0);
    this.scene.tweens.add({
      targets: img,
      angle: { from: 16, to: 0 },
      ease: 'Elastic.easeOut',
      duration: 750,
      onComplete: () => {
        tile.setAlpha(1);
        img.destroy();
      },
    });
  }

  private splash(near: { x: number; y: number }): void {
    const src = this.objects()
      .filter((o) => o.props.fx === 'splash')
      .sort((a, b) => Math.hypot(a.x + a.w / 2 - near.x, a.y + a.h / 2 - near.y) - Math.hypot(b.x + b.w / 2 - near.x, b.y + b.h / 2 - near.y))[0];
    if (!src) return;
    const x = (src.x + src.w / 2) * TILE;
    const y = (src.y + src.h * 0.75) * TILE;
    for (let i = 0; i < 10; i++) {
      const drop = this.scene.add.rectangle(x, y, 3, 3, i % 3 ? 0x9ad3f0 : 0xffffff).setDepth(5_000);
      const ang = -Math.PI / 2 + (i / 9 - 0.5) * 2.2;
      const dist = Phaser.Math.Between(14, 26);
      this.scene.tweens.add({
        targets: drop,
        x: x + Math.cos(ang) * dist,
        y: { value: y + Math.sin(ang) * dist + 10, ease: 'Quad.easeIn' },
        alpha: 0,
        duration: Phaser.Math.Between(380, 560),
        onComplete: () => drop.destroy(),
      });
    }
  }

  private hotFlash(sprite: Phaser.GameObjects.Sprite): void {
    sprite.setTint(0xff9a7a);
    this.scene.time.delayedCall(160, () => sprite.clearTint());
    for (let i = 0; i < 4; i++) {
      const puff = this.scene.add.circle(sprite.x + Phaser.Math.Between(-6, 6), sprite.y - 30, 3, 0xd8d2dc, 0.8).setDepth(5_000);
      this.scene.tweens.add({ targets: puff, y: puff.y - 14, scale: 2, alpha: 0, duration: 500, delay: i * 60, onComplete: () => puff.destroy() });
    }
  }

  /** 매 프레임: 연출 트리거와 DOM 말풍선·안내 위치 */
  update(world: WorldState, views: Record<string, CharacterView>, action: Action | null, rect: DOMRect): void {
    this.layout(rect);
    const me = world.players[this.playerId];
    const mine = views[this.playerId];
    if (!me || !mine) return;
    const here = me.map === this.mapId;

    // 꽃·작물 밟기(앉아 있을 때는 제외)
    const cell = `${me.map}:${Math.floor(me.x)},${Math.floor(me.y)}`;
    if (here && cell !== this.lastCell && !world.interact.seated[this.playerId]) {
      const cx = Math.floor(me.x);
      const cy = Math.floor(me.y);
      if (this.lastCell && this.objects().some((o) => (o.kind === 'flower' || o.kind === 'crop') && Math.floor(o.x) === cx && Math.floor(o.y) === cy))
        this.sway(cx, cy);
    }
    this.lastCell = here ? cell : '';

    // 새로 밀려나기 시작했으면 번쩍
    const pushed = world.interact.pushes[this.playerId] !== undefined;
    if (pushed && !this.wasPushed && here) this.hotFlash(mine.sprite);
    this.wasPushed = pushed;

    // 말풍선 효과(한 말풍선에 한 번)
    for (const [id, b] of Object.entries(world.interact.bubbles)) {
      const key = `${id}:${b.until}`;
      if (!b.fx || this.seenFx.has(key)) continue;
      this.seenFx.add(key);
      if (b.fx === 'splash' && here) this.splash(me);
    }
    if (this.seenFx.size > 64) this.seenFx.clear();

    this.drawBubbles(world, views, rect);
    const talking = world.dialogues[this.playerId] !== undefined;
    const label = action && action.type !== 'talk' && !talking && !world.paused ? `[E] ${action.label}` : '';
    this.prompt.hidden = !label;
    if (label && this.prompt.textContent !== label) this.prompt.textContent = label;
  }

  private layout(rect: DOMRect): void {
    const k = `${rect.left},${rect.top},${rect.width},${rect.height}`;
    if (k === this.rectKey) return;
    this.rectKey = k;
    Object.assign(this.root.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    this.root.style.setProperty('--u', `${rect.width / 640}px`);
  }

  private drawBubbles(world: WorldState, views: Record<string, CharacterView>, rect: DOMRect): void {
    const cam = this.scene.cameras.main;
    const k = rect.width / cam.width;
    const live = new Set<string>();
    const shown: BubbleEntry[] = [];
    const speakers: string[] = [];
    for (const [id, b] of Object.entries(world.interact.bubbles)) {
      const owner = world.players[id] ?? world.npcs[id];
      const view = views[id];
      if (!owner || !view || owner.map !== this.mapId) continue;
      live.add(id);
      let entry = this.bubbleEls.get(id);
      const key = `${b.until}:${b.text}`;
      if (!entry || entry.key !== key) {
        entry?.el.remove();
        const el = document.createElement('div');
        el.className = 'fx-bubble';
        el.setAttribute('role', 'status');
        // 말풍선이 동료 위로 비켜 올라가면 누구 말인지 헷갈린다: NPC 말풍선엔 이름을 단다
        if (id !== this.playerId) el.dataset.who = view.name;
        this.root.appendChild(el);
        entry = { el, key, x: NaN, y: NaN, lift: 0, w: 0, h: 0 };
        this.bubbleEls.set(id, entry);
      }
      const sx = (view.sprite.x - cam.worldView.x) * k;
      const sy = (view.sprite.y - HEAD_OFFSET - cam.worldView.y) * k;
      // 화면 밖(멀리서 고함)이면 가장자리에 붙이고 이름을 앞에 단다
      const margin = 70 * (rect.width / 640);
      const inside = sx > 0 && sx < rect.width && sy > 0 && sy < rect.height;
      const cx = Math.min(Math.max(sx, margin), rect.width - margin);
      const cy = Math.min(Math.max(sy, margin * 0.6), rect.height - margin * 0.3);
      // 말풍선도 대사 치환({hero}·{hero|조사}·{gender|남|여})을 거친다
      const line = fillLine(b.text, world.story.heroName, this.content.avatar?.default.gender ?? null);
      const text = inside ? line : `${view.name}: ${line}`;
      const resized = entry.el.textContent !== text || entry.scale !== k;
      if (entry.el.textContent !== text) entry.el.textContent = text;
      entry.el.classList.toggle('fx-bubble-far', !inside);
      // 크기는 글이나 화면 배율이 바뀔 때만 잰다(매 프레임 재면 레이아웃을 다시 계산한다)
      if (resized) Object.assign(entry, { w: entry.el.offsetWidth, h: entry.el.offsetHeight, scale: k });
      const slack = BUBBLE_SLACK * k;
      entry.x = Number.isNaN(entry.x) ? cx : follow(entry.x, cx, slack);
      entry.y = Number.isNaN(entry.y) ? cy : follow(entry.y, cy, slack);
      shown.push(entry);
      speakers.push(id);
    }
    const bodies = Object.entries(views)
      .filter(([id]) => (world.players[id] ?? world.npcs[id])?.map === this.mapId)
      .filter(([, v]) => v.sprite.visible)
      .map(([id, v]) => ({ id, x: (v.sprite.x - cam.worldView.x) * k, y: (v.sprite.y - cam.worldView.y) * k, w: BODY_W * k, h: BODY_H * k }));
    const places = stackBubbles(shown.map((e): BubbleBox => ({ x: e.x, y: e.y, w: e.w, h: e.h })), 5 * k, bodies, speakers, MAX_LIFT * k);
    shown.forEach((e, i) => {
      const { lift: want, dx } = places[i]!;
      e.lift = Math.abs(want - e.lift) < 1 ? want : e.lift + (want - e.lift) * 0.25;
      // 옆으로 비켰으면 꼬리는 말하는 사람 쪽에 남긴다
      e.el.style.setProperty('--tail', `${Math.round(Math.min(Math.max(e.w / 2 - dx, 12), e.w - 12))}px`);
      e.el.style.left = `${Math.round(e.x + dx)}px`;
      e.el.style.top = `${Math.round(e.y - e.lift)}px`;
    });
    for (const [id, entry] of this.bubbleEls) {
      if (live.has(id)) continue;
      entry.el.remove();
      this.bubbleEls.delete(id);
    }
  }
}
