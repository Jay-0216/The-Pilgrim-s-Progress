// 타격감용 시간 조절: 히트스톱(시뮬 틱을 잠깐 멈춤)과 슬로우(시뮬 시간 비율 낮춤).
// 시뮬은 결정적으로 그대로이고, 렌더가 틱을 몇 번 돌릴지만 바뀐다. Phaser 의존 없음(단위 테스트 가능).
import type { CombatEvent } from '../../sim/systems/combatTypes';

export interface FeelOptions {
  reducedMotion: boolean;
  playerId: string;
  /** 설정의 흔들림·번쩍임 줄이기(매번 읽는다: 게임 중 바꿔도 바로 반영) */
  motion?: () => { reduceShake: boolean; reduceFlash: boolean };
}

/** 이벤트 → 연출 강도표(ms). 손맛 조정은 여기서 */
export const FEEL = {
  hitstopLight: 45,
  hitstopHeavy: 90,
  hitstopHurt: 70,
  slowMs: 420,
  slowScale: 0.3,
  shakeLight: { ms: 90, intensity: 0.004 },
  shakeHeavy: { ms: 160, intensity: 0.009 },
  shakeHurt: { ms: 180, intensity: 0.012 },
} as const;

export interface FeelRequest {
  shake?: { ms: number; intensity: number };
  /** 화면 번쩍임(카메라 flash) */
  flash?: { ms: number; color: [number, number, number] };
}

export class TimeFeel {
  private stopMs = 0;
  private slowMs = 0;

  constructor(private readonly opts: FeelOptions) {}

  /** 프레임 delta → 시뮬에 넘길 delta */
  scale(deltaMs: number): number {
    if (this.stopMs > 0) {
      this.stopMs = Math.max(0, this.stopMs - deltaMs);
      return 0;
    }
    if (this.slowMs > 0) {
      this.slowMs = Math.max(0, this.slowMs - deltaMs);
      return deltaMs * FEEL.slowScale;
    }
    return deltaMs;
  }

  get slowed(): boolean {
    return this.slowMs > 0;
  }

  /** 이번 프레임 이벤트로 히트스톱·슬로우를 걸고, 화면 효과 요청을 돌려준다 */
  react(events: readonly CombatEvent[]): FeelRequest {
    const rm = this.opts.reducedMotion;
    const m = this.opts.motion?.() ?? { reduceShake: false, reduceFlash: false };
    const shakeScale = m.reduceShake ? 0.15 : rm ? 0.25 : 1;
    let req: FeelRequest = {};
    const shake = (s: { ms: number; intensity: number }) => {
      if (!req.shake || req.shake.intensity < s.intensity * shakeScale) req = { ...req, shake: { ms: s.ms, intensity: s.intensity * shakeScale } };
    };
    for (const e of events) {
      if (e.type === 'hit' && e.target === 'monster') {
        this.stop(e.heavy ? FEEL.hitstopHeavy : FEEL.hitstopLight);
        shake(e.heavy ? FEEL.shakeHeavy : FEEL.shakeLight);
      }
      if (e.type === 'hit' && e.target === 'player' && e.id === this.opts.playerId) {
        this.stop(FEEL.hitstopHurt);
        shake(FEEL.shakeHurt);
        req = { ...req, flash: { ms: rm ? 60 : 120, color: [180, 30, 50] } };
      }
      if ((e.type === 'counter' || e.type === 'perfect_dodge') && e.playerId === this.opts.playerId) {
        this.slowMs = Math.max(this.slowMs, rm ? FEEL.slowMs / 2 : FEEL.slowMs);
        if (e.type === 'counter') req = { ...req, flash: { ms: rm ? 60 : 140, color: [255, 255, 255] } };
      }
    }
    if (m.reduceFlash) delete req.flash;
    return req;
  }

  /** 부대 명령 순간의 짧은 느려짐(쉬운 난이도 옵션) */
  slowFor(ms: number): void {
    this.slowMs = Math.max(this.slowMs, ms);
  }

  /** 보스 마무리: 긴 슬로우(줄어든 동작이면 짧게) */
  finisher(): void {
    this.slowMs = Math.max(this.slowMs, this.opts.reducedMotion ? 600 : 1400);
  }

  private stop(ms: number): void {
    this.stopMs = Math.max(this.stopMs, ms);
  }
}
