// 어둠 그리기: 주인공 둘레만 둥글게 보이는 검은 막. 막은 주인공을 따라가고(화면보다 넉넉히 커서 맵 가장자리에서도 덮는다),
// 짙기는 darknessRule이 정하고 부드럽게 바뀐다.
import Phaser from 'phaser';
import type { WorldState } from '../sim/core/types';
import { darknessAlpha } from './darknessRule';

const KEY = 'darkness_veil';
const W = 1600;
const H = 1000;
/** 보이는 반지름(px). 32px 타일로 약 3칸 */
const INNER = 70;
const OUTER = 112;
/** 짙기가 바뀌는 빠르기(1초에 얼마) */
const FADE_PER_SEC = 1.6;

export class Darkness {
  private readonly veil: Phaser.GameObjects.Image;
  private alpha = 0;

  constructor(scene: Phaser.Scene, depth: number) {
    if (!scene.textures.exists(KEY)) {
      const tex = scene.textures.createCanvas(KEY, W, H)!;
      const ctx = tex.context;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'destination-out';
      const g = ctx.createRadialGradient(W / 2, H / 2, INNER, W / 2, H / 2, OUTER);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, OUTER, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      tex.refresh();
    }
    this.veil = scene.add.image(0, 0, KEY).setDepth(depth).setAlpha(0).setVisible(false);
  }

  update(world: WorldState, shownMap: string, x: number, y: number, deltaMs: number): void {
    const target = darknessAlpha(world, shownMap);
    const step = (FADE_PER_SEC * deltaMs) / 1000;
    this.alpha += Math.max(-step, Math.min(step, target - this.alpha));
    this.veil.setPosition(x, y).setAlpha(this.alpha).setVisible(this.alpha > 0.01);
  }

  /** 맵을 막 옮겼을 때: 페이드 없이 바로 */
  snap(world: WorldState, shownMap: string): void {
    this.alpha = darknessAlpha(world, shownMap);
  }
}
