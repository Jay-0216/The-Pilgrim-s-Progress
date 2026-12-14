// 전투 HUD: 전투 중에만 화면 아래 가운데에 나타난다(판정은 engagement.ts).
// 체력 바(받은 피해가 천천히 줄어드는 잔상) · 기술 쿨타임 원형 게이지 · 가방의 빠른 음식 칸(foodSlotView.ts).
// 화면 고정(scrollFactor 0). 값은 sim 상태만 읽는다.
import Phaser from 'phaser';
import type { PlayerCombat } from '../../sim/systems/combatTypes';
import { COUNTER, DASH, ROLL } from '../../sim/systems/combatData';
import { keyLabel } from './input';
import { FOOD_SLOT_WIDTH, FoodSlotView, type FoodSlotInfo } from './foodSlotView';

const SLOTS = [
  { skill: 'roll', icon: 0 },
  { skill: 'dash', icon: 1 },
  { skill: 'counter', icon: 2 },
] as const;
const R = 13;
const SLOT_GAP = 8;
const HP_W = 150;
const HP_H = 9;
/** 나타나고 사라지는 시간 */
const FADE_MS = 220;
/** 아래 여백 */
const BOTTOM = 14;

/** 표시값 계산(테스트용으로 분리). 0 = 바로 쓸 수 있음, 1 = 방금 씀 */
export function cooldownRatio(pc: PlayerCombat, skill: 'roll' | 'dash' | 'counter'): number {
  const max = skill === 'roll' ? ROLL.cooldown : skill === 'dash' ? DASH.cooldown : COUNTER.cooldown;
  return Math.min(1, pc.cooldowns[skill] / max);
}

export class CombatHud {
  private g: Phaser.GameObjects.Graphics;
  private hpText: Phaser.GameObjects.Text;
  private icons: Phaser.GameObjects.Image[];
  private labels: Phaser.GameObjects.Text[];
  private food: FoodSlotView;
  /** 잔상 체력(천천히 따라감) */
  private lagHp = -1;
  /** 쿨타임이 막 끝난 칸 반짝임 */
  private readyFlash = [0, 0, 0];
  private prevRatio = [0, 0, 0];
  /** 0 숨김 ~ 1 보임 */
  private shown = 0;

  constructor(scene: Phaser.Scene, depth: number) {
    const text = (size: number) =>
      scene.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: `${size}px`, color: '#fff', stroke: '#1a1020', strokeThickness: 3 }).setScrollFactor(0).setDepth(depth + 1);
    this.g = scene.add.graphics().setScrollFactor(0).setDepth(depth);
    this.hpText = text(10);
    this.icons = SLOTS.map((s) => scene.add.image(0, 0, 'ui_icons', s.icon).setScrollFactor(0).setDepth(depth + 1));
    this.labels = SLOTS.map((s) => text(9).setText(keyLabel(s.skill)).setOrigin(0.5, 0));
    this.food = new FoodSlotView(scene, depth);
  }

  /** 0 숨김 ~ 1 보임(검증용) */
  get visibleAmount(): number {
    return this.shown;
  }

  update(pc: PlayerCombat | undefined, food: FoodSlotInfo, engaged: boolean, screenW: number, screenH: number, delta: number): void {
    const g = this.g.clear();
    this.shown = Phaser.Math.Clamp(this.shown + (engaged && pc ? 1 : -1) * (delta / FADE_MS), 0, 1);
    const visible = this.shown > 0 && pc !== undefined;
    for (const o of [this.hpText, ...this.icons, ...this.labels]) o.setVisible(visible);
    this.food.setVisible(visible);
    if (!pc) return;
    // 잔상은 숨겨져 있어도 따라가게 한다(다시 나타날 때 옛 값이 보이지 않게)
    if (this.lagHp < 0 || this.lagHp < pc.hp || !visible) this.lagHp = pc.hp;
    else this.lagHp = Math.max(pc.hp, this.lagHp - (delta / 1000) * 40);
    if (!visible) return;

    const a = this.shown;
    // 아래에서 살짝 올라오며 나타남
    const rise = Math.round((1 - a) * 10);
    const total = HP_W + 14 + SLOTS.length * (R * 2 + SLOT_GAP) + FOOD_SLOT_WIDTH;
    const x0 = Math.round((screenW - total) / 2);
    const cy = screenH - BOTTOM - R + rise;

    // 체력 바
    const y = Math.round(cy - HP_H / 2 + 4);
    const ratio = pc.hp / pc.maxHp;
    g.fillStyle(0x1a1020, 0.85 * a).fillRoundedRect(x0 - 3, y - 3, HP_W + 6, HP_H + 6, 4);
    g.fillStyle(0x3a2a44, a).fillRect(x0, y, HP_W, HP_H);
    g.fillStyle(0xfff0d0, 0.9 * a).fillRect(x0, y, Math.round((HP_W * this.lagHp) / pc.maxHp), HP_H);
    const color = ratio > 0.5 ? 0x5fd36a : ratio > 0.25 ? 0xf2c14e : 0xe5485f;
    g.fillStyle(color, a).fillRect(x0, y, Math.round(HP_W * ratio), HP_H);
    g.fillStyle(0xffffff, 0.25 * a).fillRect(x0, y, Math.round(HP_W * ratio), 2);
    this.hpText.setText(`체력 ${Math.ceil(pc.hp)}/${pc.maxHp}`).setPosition(x0, y - 15).setAlpha(a);

    // 기술 칸: 원 + 아이콘 + 쿨타임 부채꼴(남은 만큼 어둡게). 키 이름은 원 위에
    const sx = x0 + HP_W + 14 + R;
    SLOTS.forEach((s, i) => {
      const cx = sx + i * (R * 2 + SLOT_GAP);
      const locked = s.skill !== 'roll' && !pc.unlocked[s.skill];
      const r = cooldownRatio(pc, s.skill);
      if (this.prevRatio[i]! > 0 && r === 0) this.readyFlash[i] = 220;
      this.prevRatio[i] = r;
      this.readyFlash[i] = Math.max(0, this.readyFlash[i]! - delta);
      g.fillStyle(0x1a1020, 0.85 * a).fillCircle(cx, cy, R + 2);
      g.fillStyle(locked ? 0x2a2230 : 0x3e3458, a).fillCircle(cx, cy, R);
      if (r > 0) {
        g.fillStyle(0x0d0812, 0.7 * a);
        g.beginPath();
        g.slice(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * r, false);
        g.closePath();
        g.fillPath();
      }
      g.lineStyle(2, this.readyFlash[i]! > 0 ? 0xffffff : r > 0 ? 0x6a5a80 : 0xc9b6ff, a).strokeCircle(cx, cy, R);
      this.icons[i]!.setPosition(cx, cy).setAlpha((locked ? 0.25 : r > 0 ? 0.55 : 1) * a);
      this.labels[i]!.setPosition(cx, cy - R - 14).setText(locked ? '잠김' : keyLabel(s.skill)).setAlpha(a);
    });

    // 빠른 음식(가방)
    this.food.draw(g, food, sx + SLOTS.length * (R * 2 + SLOT_GAP) - R, cy, a);
  }
}
