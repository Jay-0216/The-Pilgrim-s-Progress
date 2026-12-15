// 마법의 땅 졸음 게이지: 화면 위쪽 가운데 작은 바. 값은 sim(drowseRatio)만 읽는다.
import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { drowseRatio } from '../../sim/systems/drowse';

const BAR_W = 160;

export class DrowseHud {
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;
  private shown = 0;

  constructor(scene: Phaser.Scene, private readonly content: GameContent, depth: number) {
    this.bar = scene.add.graphics().setScrollFactor(0).setDepth(depth);
    this.label = scene.add
      .text(0, 0, '졸음', { fontFamily: 'sans-serif', fontSize: '12px', color: '#e8e0ff', stroke: '#140c1e', strokeThickness: 4 })
      .setOrigin(1, 0.5)
      .setScrollFactor(0)
      .setDepth(depth);
  }

  update(world: WorldState, playerId: string, hidden: boolean, w: number, delta: number): void {
    const k = drowseRatio(world, this.content, playerId);
    this.shown += ((k !== null && !hidden ? 1 : 0) - this.shown) * Math.min(1, delta / 250);
    this.bar.clear();
    this.label.setAlpha(this.shown);
    if (k === null || this.shown < 0.02) return;
    const x = Math.round(w / 2 - BAR_W / 2) + 18;
    const y = 14;
    this.label.setPosition(x - 6, y + 4);
    this.bar.setAlpha(this.shown);
    this.bar.fillStyle(0x140c1e, 0.85).fillRect(x - 2, y - 2, BAR_W + 4, 12);
    this.bar.fillStyle(0x2a2a48, 1).fillRect(x, y, BAR_W, 8);
    // 많이 차면 붉어진다
    const color = k > 0.75 ? 0xd06a8a : k > 0.45 ? 0xb08ad8 : 0x8a9ad8;
    this.bar.fillStyle(color, 1).fillRect(x, y, Math.max(1, Math.round(BAR_W * k)), 8);
  }
}
