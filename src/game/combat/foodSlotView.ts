// 전투 HUD의 음식 칸: 가방의 빠른 음식(H로 먹을 음식)과 남은 개수. 음식의 원본은 가방(src/sim/systems/food.ts).
import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import { keyLabel } from './input';
import { assetUrl } from '../assetUrl';

export const FOOD_SLOT_WIDTH = 40;

/** 음식 아이콘 텍스처 키(가방 아이콘 PNG와 같은 그림) */
export const foodTexture = (itemId: string) => `item_${itemId}`;

/** 받은 아이템을 화면에 띄울 아이콘(모든 아이템) */
export function preloadLootIcons(load: Phaser.Loader.LoaderPlugin, content: GameContent): void {
  for (const def of Object.values(content.items)) if (def.category !== 'food') load.image(foodTexture(def.id), assetUrl(`items/${def.id}.png`));
}

/** 음식 아이템 아이콘을 불러온다(경로 기준: assets/) */
export function preloadFoodIcons(load: Phaser.Loader.LoaderPlugin, content: GameContent): void {
  for (const def of Object.values(content.items)) if (def.category === 'food') load.image(foodTexture(def.id), assetUrl(`items/${def.id}.png`));
}

/** 그릴 값: 먹을 음식(없으면 null)과 개수 */
export interface FoodSlotInfo {
  itemId: string | null;
  count: number;
}

export class FoodSlotView {
  private icon: Phaser.GameObjects.Image;
  private text: Phaser.GameObjects.Text;

  constructor(private readonly scene: Phaser.Scene, depth: number) {
    this.icon = scene.add.image(0, 0, '__MISSING').setScrollFactor(0).setDepth(depth + 1);
    this.text = scene.add
      .text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '9px', color: '#fff', stroke: '#1a1020', strokeThickness: 3 })
      .setScrollFactor(0)
      .setDepth(depth + 1);
  }

  /** (x, cy): 왼쪽 끝·세로 가운데. 배경은 호출한 쪽 Graphics에 그린다 */
  draw(g: Phaser.GameObjects.Graphics, food: FoodSlotInfo, x: number, cy: number, alpha: number): void {
    g.fillStyle(0x1a1020, 0.85 * alpha).fillRoundedRect(x, cy - 12, FOOD_SLOT_WIDTH, 24, 5);
    const key = food.itemId ? foodTexture(food.itemId) : null;
    const hasIcon = key !== null && this.scene.textures.exists(key);
    if (hasIcon && this.icon.texture.key !== key) this.icon.setTexture(key);
    this.icon.setPosition(x + 10, cy).setAlpha(alpha).setVisible(hasIcon && alpha > 0);
    this.text.setText(`${food.itemId ? `×${food.count}` : '없음'}\n${keyLabel('eat')}`).setPosition(x + 20, cy - 12).setAlpha(food.itemId ? alpha : 0.5 * alpha);
    if (!food.itemId) g.lineStyle(1, 0x6a5a80, 0.8 * alpha).strokeCircle(x + 10, cy, 6);
  }

  setVisible(v: boolean): void {
    this.icon.setVisible(v);
    this.text.setVisible(v);
  }
}
