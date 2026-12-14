// 몸 자세 그리기(넘어짐·엎드림·일어나기·잠·기절). 주인공·NPC 공용.
// 자세 자체는 sim이 정한다(src/sim/systems/bodyPose.ts). 여기서는 자세가 바뀐 순간부터의 시간으로
// 동작 표(src/game/motion.ts)의 프레임을 고르고 먼지·Zzz를 낸다. 쓰러진 모습은 회전이 아니라 미리 그린 프레임.
import Phaser from 'phaser';
import type { Direction } from '../sim/core/types';
import type { BodyPose } from '../sim/story/types';
import { ACT_CELL, ACT_FOOT, actFrameIndex, poseFrame } from './motion';

const DEPTH_FX = 4_000;
/** 동작 표 getup의 첫 프레임(flat) 길이 */
const GETUP_FROM_BACK_MS = 220;

interface Track {
  pose: BodyPose;
  ms: number;
  /** 이번 자세에서 이미 낸 일회성 효과(먼지) */
  dust: boolean;
  /** 다음 Zzz·별까지 남은 시간 */
  puff: number;
}

export class CharacterPoses {
  private tracks = new Map<string, Track>();
  private fx: { obj: Phaser.GameObjects.GameObject & { alpha: number; x: number; y: number; destroy(): void; setAlpha(a: number): unknown }; age: number; life: number; vx: number; vy: number }[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reducedMotion: boolean,
  ) {}

  /**
   * 그 캐릭터에 자세를 입힌다(평소 그림을 그린 뒤 부른다). 자세가 없거나 다 일어났으면 false(평소 그림 그대로).
   * id는 자세 시간 추적용(캐릭터마다 하나)
   */
  apply(id: string, sprite: Phaser.GameObjects.Sprite, walkKey: string, pose: BodyPose | null, dir: Direction, delta: number): boolean {
    let tr = this.tracks.get(id);
    if (!pose) {
      this.tracks.delete(id);
      return false;
    }
    if (!tr || tr.pose !== pose) {
      // 반듯이 누워 있다(기절·잠) 일어날 때는 첫 '엎드림' 프레임을 건너뛰고 바로 윗몸을 든다
      const onBack = tr?.pose === 'faint' || tr?.pose === 'sleep';
      tr = { pose, ms: pose === 'getup' && onBack ? GETUP_FROM_BACK_MS : 0, dust: false, puff: 0 };
      this.tracks.set(id, tr);
    } else tr.ms += delta;
    // 주저앉은 모습은 앉기 시트(4방향 1줄)
    if (pose === 'sit') {
      const sit = `${walkKey}_sit`;
      if (!this.scene.textures.exists(sit)) return false;
      sprite.setTexture(sit, ['down', 'left', 'right', 'up'].indexOf(dir)).setAngle(0).setFlipX(false);
      return true;
    }
    // 쓰러진 모습은 동작 시트에 미리 그려 둔 프레임이다(누운 그림은 방향별 행에 머리 방향까지 들어 있다)
    const key = `${walkKey}_act`;
    const frame = poseFrame(pose, tr.ms);
    if (frame === null || !this.scene.textures.exists(key)) return false;
    sprite.setTexture(key, actFrameIndex(frame, dir)).setOrigin(0.5, ACT_FOOT / ACT_CELL).setAngle(0).setFlipX(false);
    this.effects(tr, sprite, dir, delta);
    return true;
  }

  private effects(tr: Track, sprite: Phaser.GameObjects.Sprite, dir: Direction, delta: number): void {
    // 누운 그림의 머리 쪽: down·right 행은 오른쪽, left·up 행은 왼쪽
    const headSide = dir === 'left' || dir === 'up' ? -1 : 1;
    // 바닥에 닿는 순간·일어서는 순간 먼지 퐁
    const landAt = tr.pose === 'fall' ? 230 : tr.pose === 'getup' ? 220 : -1;
    if (!tr.dust && landAt >= 0 && tr.ms >= landAt) {
      tr.dust = true;
      this.dust(sprite.x, sprite.y - 4);
    }
    if (tr.pose !== 'sleep' && tr.pose !== 'faint') return;
    tr.puff -= delta;
    if (tr.puff > 0) return;
    tr.puff = tr.pose === 'sleep' ? 1100 : 700;
    if (tr.pose === 'sleep') this.zzz(sprite.x + headSide * 12, sprite.y - 20);
    else this.star(sprite.x + headSide * 13, sprite.y - 16);
  }

  private push(obj: Phaser.GameObjects.Image | Phaser.GameObjects.Text, life: number, vx: number, vy: number): void {
    this.fx.push({ obj, age: 0, life, vx, vy });
  }

  private dust(x: number, y: number): void {
    const n = this.reducedMotion ? 4 : 8;
    for (let i = 0; i < n; i++) {
      const left = i % 2 === 0 ? -1 : 1;
      const dot = this.scene.add
        .image(x + left * (4 + (i % 4) * 3), y, 'fx_dot')
        .setDepth(DEPTH_FX)
        .setScale(1.2 + (i % 3) * 0.4)
        .setTint(0xd8c8a8)
        .setTintMode(Phaser.TintModes.FILL)
        .setAlpha(0.85);
      this.push(dot, 420, left * (0.35 + (i % 3) * 0.15), -0.25 - (i % 2) * 0.15);
    }
  }

  private zzz(x: number, y: number): void {
    const t = this.scene.add
      .text(x, y, 'z', { fontFamily: 'sans-serif', fontSize: '11px', fontStyle: 'bold', color: '#e8f0ff', stroke: '#2e2130', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_FX);
    this.push(t, 1500, 0.18, -0.35);
  }

  private star(x: number, y: number): void {
    const s = this.scene.add.image(x, y, 'fx_dot').setDepth(DEPTH_FX).setTint(0xffe27a).setTintMode(Phaser.TintModes.FILL).setScale(1.3);
    this.push(s, 600, Math.cos(x) * 0.3, -0.3);
  }

  /** 프레임마다: 효과 움직이기 */
  update(delta: number): void {
    const k = delta / 16.67;
    this.fx = this.fx.filter((f) => {
      f.age += delta;
      if (f.age >= f.life) {
        f.obj.destroy();
        return false;
      }
      f.obj.x += f.vx * k;
      f.obj.y += f.vy * k;
      f.obj.setAlpha(Math.min(1, 1.6 * (1 - f.age / f.life)));
      return true;
    });
  }
}
