// 도구 휘두르기·앉기·낚시 같은 동작을 캐릭터 스프라이트에 입힌다. 동작 시트(`char_<id>_act`)의 프레임을 표(src/game/motion.ts)대로
// 갈아 끼울 뿐, 도구 이미지를 따로 띄워 돌리거나 몸을 회전시키지 않는다(도구도 프레임에 그려져 있다).
// 쓰는 법: start()로 시작(시간으로 진행, loop 동작은 stop까지) / hold()로 이번 프레임만 직접 시간 지정(전투처럼 sim 틱에 맞출 때).
// 장면이 캐릭터를 그린 뒤 apply()를 불러야 한다(없으면 평소 걷기 그림이 남는다).
import Phaser from 'phaser';
import type { Direction } from '../sim/core/types';
import { ACT_CELL, ACT_FOOT, actFrameIndex, hasMotion, motionAt } from './motion';

interface Active {
  motion: string;
  dir: Direction;
  ms: number;
  /** 끝난 뒤 마지막 프레임에 더 머무는 시간 */
  linger: number;
  /** hold: 이 프레임만 유효 */
  held: boolean;
  /** 마지막으로 입힌 프레임 이름 */
  frame: string | null;
}

const registry = new WeakMap<Phaser.Scene, ActionMotions>();
/** 장면마다 하나: 밭·채집·낚시·전투 뷰가 같은 곳에 동작을 건다 */
export function motionsOf(scene: Phaser.Scene): ActionMotions {
  let m = registry.get(scene);
  if (!m) registry.set(scene, (m = new ActionMotions(scene)));
  return m;
}

export class ActionMotions {
  private readonly active = new Map<string, Active>();

  constructor(private readonly scene: Phaser.Scene) {}

  /** 동작 시작(같은 캐릭터에 진행 중인 다른 동작은 대체). 같은 동작이 이미 돌고 있으면 방향만 갱신하고 계속한다 */
  start(id: string, motion: string, dir: Direction, linger = 0): void {
    const cur = this.active.get(id);
    if (cur && cur.motion === motion && !cur.held) {
      cur.dir = dir;
      return;
    }
    this.active.set(id, { motion, dir, ms: 0, linger, held: false, frame: null });
  }

  /** 이번 프레임만 ms 지점의 프레임으로 고정(다음 프레임에 안 부르면 풀린다) */
  hold(id: string, motion: string, dir: Direction, ms: number): void {
    this.active.set(id, { motion, dir, ms, linger: 0, held: true, frame: null });
  }

  /** 반복 동작 등을 멈춘다(motion을 주면 그 동작일 때만) */
  stop(id: string, motion?: string): void {
    const cur = this.active.get(id);
    if (cur && (!motion || cur.motion === motion)) this.active.delete(id);
  }

  playing(id: string): string | null {
    return this.active.get(id)?.motion ?? null;
  }

  /** 지금 보이는 프레임 이름(낚싯대 끝 위치를 읽을 때) */
  frameOf(id: string): string | null {
    return this.active.get(id)?.frame ?? null;
  }

  /** 이 캐릭터의 동작 프레임을 스프라이트에 입힌다. 입혔으면 true */
  apply(id: string, sprite: Phaser.GameObjects.Sprite, actKey: string, delta: number): boolean {
    const a = this.active.get(id);
    if (!a || !hasMotion(a.motion) || !this.scene.textures.exists(actKey)) return false;
    const { frame, done } = motionAt(a.motion, a.ms);
    a.frame = frame;
    if (a.held) this.active.delete(id);
    else {
      a.ms += delta;
      if (done) {
        a.linger -= delta;
        if (a.linger < 0) this.active.delete(id);
      }
    }
    sprite.setTexture(actKey, actFrameIndex(frame, a.dir)).setOrigin(0.5, ACT_FOOT / ACT_CELL).setFlipX(false);
    return true;
  }
}
