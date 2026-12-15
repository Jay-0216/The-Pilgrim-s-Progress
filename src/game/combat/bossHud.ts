// 보스전 화면: 위쪽 가운데 이름·체력 바, 2페이즈 어둠(조명이 어두워짐), 마무리 줌인.
// 상태는 sim(combat.monsters 중 몬스터 정의의 boss)만 읽는다.
import Phaser from 'phaser';
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import type { CombatEvent } from '../../sim/systems/combatTypes';
import { maxHpFor } from '../../sim/systems/difficulty';

const BAR_W = 260;

export class BossHud {
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly name: Phaser.GameObjects.Text;
  private readonly dark: Phaser.GameObjects.Rectangle;
  private darkness = 0;
  private shown = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly content: GameContent,
    depth: number,
    private readonly reducedMotion: boolean,
  ) {
    this.dark = scene.add.rectangle(0, 0, 10, 10, 0x0a0614, 1).setOrigin(0).setScrollFactor(0).setDepth(depth - 2).setAlpha(0);
    this.bar = scene.add.graphics().setScrollFactor(0).setDepth(depth);
    this.name = scene.add
      .text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '13px', color: '#f0e0ff', stroke: '#140c1e', strokeThickness: 4 })
      .setOrigin(0.5, 1)
      .setScrollFactor(0)
      .setDepth(depth);
  }

  /** 보스 몬스터(있으면) */
  private boss(world: WorldState) {
    const here = Object.values(world.players)[0]?.map;
    return Object.values(world.combat.monsters).find((m) => m.map === here && m.mode !== 'dead' && m.mode !== 'idle' && this.content.monsters?.[m.kind]?.boss);
  }

  /** 보스가 쓰러지면 마무리 줌인. 돌려준 true면 씬이 슬로우를 건다 */
  handle(events: readonly CombatEvent[], world: WorldState, cam: Phaser.Cameras.Scene2D.Camera): boolean {
    const dead = events.find((e) => e.type === 'monster_dead' && this.content.monsters?.[world.combat.monsters[e.monsterId]?.kind ?? '']?.boss);
    if (!dead || dead.type !== 'monster_dead') return false;
    const m = world.combat.monsters[dead.monsterId];
    if (m) cam.pan(m.x * 32, m.y * 32, this.reducedMotion ? 200 : 500, 'Sine.easeOut');
    cam.zoomTo(this.reducedMotion ? 1.2 : 1.7, this.reducedMotion ? 200 : 600, 'Sine.easeOut');
    // 컷신이 끝나면 원래 배율로
    this.scene.time.delayedCall(2600, () => cam.zoomTo(1, 500, 'Sine.easeInOut'));
    return true;
  }

  /** 보스 체력바가 떠 있는가(튜토리얼·부탁 카드는 그동안 접어 바를 가리지 않게) */
  get active(): boolean {
    return this.shown > 0.02;
  }

  update(world: WorldState, shownMap: string, cutscene: boolean, w: number, h: number, delta: number): void {
    const m = this.boss(world);
    const def = m ? this.content.monsters?.[m.kind] : undefined;
    const alive = !!m && !!def && m.mode !== 'dead' && m.map === shownMap;
    // 2페이즈: 조명이 어두워진다(천천히)
    const target = alive && m!.phase >= 1 ? 0.38 : alive ? 0.12 : 0;
    this.darkness += (target - this.darkness) * Math.min(1, delta / 600);
    this.dark.setSize(w, h).setAlpha(this.darkness);
    // 바는 등장 뒤 서서히
    this.shown += ((alive && !cutscene ? 1 : 0) - this.shown) * Math.min(1, delta / 250);
    this.bar.clear();
    this.name.setAlpha(this.shown);
    if (!alive || this.shown < 0.02) return;
    const x = Math.round(w / 2 - BAR_W / 2);
    const y = 34;
    const k = m!.hp / maxHpFor(def!, m!.map);
    this.name.setText(def!.name).setPosition(w / 2, y - 3);
    this.bar.setAlpha(this.shown);
    this.bar.fillStyle(0x140c1e, 0.85).fillRect(x - 2, y - 2, BAR_W + 4, 12);
    this.bar.fillStyle(0x3e2a5c, 1).fillRect(x, y, BAR_W, 8);
    this.bar.fillStyle(m!.phase >= 1 ? 0xb04aa0 : 0x8a6ac8, 1).fillRect(x, y, Math.max(1, Math.round(BAR_W * k)), 8);
    // 페이즈 경계 눈금(몬스터 정의의 hpBelow)
    for (const ph of def!.phases) if (ph.hpBelow < 1) this.bar.fillStyle(0xf0e0ff, 0.8).fillRect(x + Math.round(BAR_W * ph.hpBelow), y - 2, 1, 12);
  }

  destroy(): void {
    this.bar.destroy();
    this.name.destroy();
    this.dark.destroy();
  }
}
