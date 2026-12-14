// 전투 중 마우스 조준선: 마우스를 쓰고 있고 싸우는 중이면 커서가 십자로 바뀌고, 주인공 발밑에서 커서 쪽으로 짧은 조준선.
// 렌더 전용(sim 상태를 바꾸지 않는다).
import Phaser from 'phaser';

/** 마우스를 마지막으로 움직이거나 누른 뒤 이 시간 동안은 "마우스로 하는 중" */
const MOUSE_IDLE_MS = 4000;
/** 조준선 길이(px) */
const LINE = 58;

export class AimView {
  private readonly g: Phaser.GameObjects.Graphics;
  private lastMouseMs = -Infinity;
  private shown = 0;
  private cursorOn = false;
  private readonly onMove = () => {
    this.lastMouseMs = performance.now();
  };

  constructor(private readonly scene: Phaser.Scene, depth: number) {
    this.g = scene.add.graphics().setDepth(depth);
    scene.input.on('pointermove', this.onMove);
    scene.input.on('pointerdown', this.onMove);
  }

  /** engaged: 전투 중이고 조작할 수 있는 상태. (px, py) = 주인공 발밑(월드 px) */
  update(engaged: boolean, px: number, py: number, delta: number): void {
    const usingMouse = performance.now() - this.lastMouseMs < MOUSE_IDLE_MS;
    const on = engaged && usingMouse;
    this.setCursor(on);
    this.shown += ((on ? 1 : 0) - this.shown) * Math.min(1, delta / 120);
    this.g.clear();
    if (this.shown < 0.03) return;
    const p = this.scene.input.activePointer;
    const w = this.scene.cameras.main.getWorldPoint(p.x, p.y);
    const dx = w.x - px;
    const dy = w.y - py;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ux = dx / len;
    const uy = dy / len;
    const a = this.shown;
    // 점선 4토막(어두운 테두리 + 밝은 선이라 밝은 바닥에서도 보인다) + 끝 화살촉
    for (let i = 0; i < 4; i++) {
      const s = 14 + i * 11;
      const x0 = px + ux * s;
      const y0 = py + uy * s;
      const x1 = px + ux * (s + 7);
      const y1 = py + uy * (s + 7);
      this.g.lineStyle(4, 0x1a1020, 0.45 * a).lineBetween(x0, y0, x1, y1);
      this.g.lineStyle(2, 0xfff1b8, 0.9 * a).lineBetween(x0, y0, x1, y1);
    }
    const tipX = px + ux * LINE;
    const tipY = py + uy * LINE;
    const tri = [tipX + ux * 8, tipY + uy * 8, tipX - uy * 5, tipY + ux * 5, tipX + uy * 5, tipY - ux * 5] as const;
    this.g.fillStyle(0x1a1020, 0.5 * a).fillTriangle(tri[0] + ux, tri[1] + uy, tri[2] - ux, tri[3] - uy, tri[4] - ux, tri[5] - uy);
    this.g.fillStyle(0xfff1b8, 0.95 * a).fillTriangle(...tri);
  }

  private setCursor(on: boolean): void {
    if (on === this.cursorOn) return;
    this.cursorOn = on;
    this.scene.game.canvas.style.cursor = on ? 'crosshair' : '';
  }

  destroy(): void {
    this.setCursor(false);
    this.scene.input.off('pointermove', this.onMove);
    this.scene.input.off('pointerdown', this.onMove);
    this.g.destroy();
  }
}
