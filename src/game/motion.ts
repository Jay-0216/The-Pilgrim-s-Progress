// 동작 ↔ 프레임 표를 읽는 순수 함수(Phaser·DOM 없음). 표 원본은 tools/art/motions.mjs의 MOTIONS → src/content/motions.json.
// 동작 시트(`<id>_act` 이미지, 칸 48x48, 열 = frames 순서, 행 = down·left·right·up)의 어느 칸을 보여줄지만 정한다.
// 통째 회전·기울이기로 흉내 내지 않는다: 쓰러짐·휘두르기도 전부 미리 그린 프레임이다.
import data from '../content/motions.json';
import type { Direction } from '../sim/core/types';
import type { BodyPose } from '../sim/story/types';

export const ACT_CELL = data.cell.w;
/** 칸 안 발 기준점 y(걷기 시트와 같은 46) */
export const ACT_FOOT = data.cell.footY;
export const ACT_FRAMES: readonly string[] = data.frames;

type FrameStep = readonly [string, number];
export interface MotionDef {
  frames: readonly FrameStep[];
  loop?: boolean;
}
const MOTIONS = data.motions as unknown as Record<string, MotionDef>;
const ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };

export const hasMotion = (id: string): boolean => id in MOTIONS;

/** 동작이 한 번 도는 시간(ms) */
export function motionLength(id: string): number {
  return MOTIONS[id]!.frames.reduce((s, [, ms]) => s + ms, 0);
}

/** 시작부터 ms 뒤의 프레임 이름. 반복이 아니면 끝난 뒤 마지막 프레임에 머물고 done = true */
export function motionAt(id: string, ms: number): { frame: string; done: boolean } {
  const m = MOTIONS[id]!;
  const total = motionLength(id);
  const done = !m.loop && ms >= total;
  let t = m.loop ? ms % total : Math.min(ms, total - 1e-6);
  for (const [frame, len] of m.frames) {
    if (t < len) return { frame, done };
    t -= len;
  }
  return { frame: m.frames[m.frames.length - 1]![0], done };
}

/** 프레임 이름 + 방향 → 시트 칸 번호(Phaser 스프라이트시트 프레임 번호) */
export function actFrameIndex(frame: string, dir: Direction): number {
  const col = ACT_FRAMES.indexOf(frame);
  if (col < 0) throw new Error(`동작 프레임 없음: ${frame}`);
  return ROW[dir] * ACT_FRAMES.length + col;
}

/**
 * 몸 자세(sim이 정한다) → 자세 시작부터의 시간(ms)에 보일 프레임 이름. null이면 이미 다 일어나 평소 그림.
 * 넘어짐: 발 걸림 → 고꾸라짐 → 납작 엎드림(그다음은 '쓰러져 있음' 반복: 가끔 다리 꿈틀)
 */
export function poseFrame(pose: BodyPose, ms: number): string | null {
  switch (pose) {
    case 'fall': {
      const fall = motionAt('fall', ms);
      return fall.done ? motionAt('down', ms - motionLength('fall')).frame : fall.frame;
    }
    case 'down':
      return motionAt('down', ms).frame;
    case 'getup': {
      const g = motionAt('getup', ms);
      return g.done ? null : g.frame;
    }
    case 'sleep':
      return motionAt('sleep', ms).frame;
    case 'sit':
      return null; // 앉기 시트를 쓴다(characterPose)
    case 'faint':
      return motionAt('faint', ms).frame;
  }
}

const ROD_TIPS = (data as unknown as { rodTips: Record<string, Record<Direction, [number, number]>> }).rodTips;
/** 낚싯대 끝(낚싯줄이 나가는 곳): 캐릭터 발 기준점에서의 오프셋(px). 낚싯대가 안 그려진 프레임이면 낚시 기다림 프레임 값 */
export function rodTip(frame: string | null, dir: Direction): [number, number] {
  return (ROD_TIPS[frame ?? ''] ?? ROD_TIPS['fish_wait']!)[dir];
}
