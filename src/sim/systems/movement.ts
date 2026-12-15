import type { Direction, Player } from '../core/types';
import { boxBlocked, bodyBox, type Rect } from './collision';

export const PLAYER_SPEED_TILES_PER_SEC = 4;
/** 달리기(Shift를 누르는 동안) 속도 배수. 스태미나 없음 */
export const RUN_SPEED_MULTIPLIER = 1.6;

export interface TileMap {
  width: number;
  height: number;
  /**
   * blocked[y][x] === true 면 칸 전체가 통과 불가(벽·물). tiledToTileMap이 만든 맵에서는 solid에서 처음 읽을 때 만드는
   * 읽기 전용 뷰다. 시뮬 코어는 blockedAt()을 쓴다(큰 맵은 이 이차원 배열을 만들지 않는다)
   */
  blocked: boolean[][];
  /** 평면 충돌(y*width+x, 1 = 막힘). 정적 콘텐츠(저장 안 됨). 없으면 blocked를 본다(손으로 만든 작은 맵·테스트) */
  solid?: Uint8Array;
  /** 칸 일부만 막는 충돌 상자(타일 단위). 통·나무 줄기·울타리 막대처럼 그림 모양에 맞춘다 */
  colliders?: Rect[];
  /** NPC 경로가 피하는 칸(밭 등). 플레이어는 지나갈 수 있다 */
  avoid?: boolean[][];
  /** 구역(청크) 한 변 칸 수. 있으면 큰 맵: 경로 격자를 청크 단위로 계산한다 */
  chunk?: number;
  /** 파생 맵: from과 dirty 청크(청크 번호)만 다르다. 경로 격자 캐시가 나머지 청크를 그대로 가져온다 */
  derived?: { from: TileMap; dirty: ReadonlySet<number> };
  /** withColliders로 상자를 더하기 전의 맵 */
  root?: TileMap;
}

function directionOf(dx: number, dy: number, prev: Direction): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  if (dy !== 0) return dy < 0 ? 'up' : 'down';
  return prev;
}

/**
 * 입력 벡터로 한 틱 이동. 축 분리 충돌(발 상자 기준), 대각선 속도 정규화.
 * 이미 막힌 곳에 끼어 있으면(맵이 바뀐 옛 저장 등) 빠져나올 수 있게 그 틱은 충돌을 보지 않는다.
 * run이면 RUN_SPEED_MULTIPLIER배로 간다. speedMul은 지닌 물건 효과(짐).
 */
export function movePlayer(
  player: Player,
  dx: number,
  dy: number,
  map: TileMap,
  ticksPerSecond: number,
  run = false,
  speedMul = 1,
): Player {
  const len = Math.hypot(dx, dy);
  if (len === 0) return { ...player, moving: false };
  const stepLen = (PLAYER_SPEED_TILES_PER_SEC * (run ? RUN_SPEED_MULTIPLIER : 1) * speedMul) / ticksPerSecond;
  const vx = (dx / len) * stepLen;
  const vy = (dy / len) * stepLen;
  let { x, y } = player;
  const stuck = boxBlocked(map, bodyBox(x, y));
  const inside = (nx: number, ny: number) => nx > 0 && ny > 0 && nx < map.width && ny < map.height;
  const free = (nx: number, ny: number) => (stuck ? inside(nx, ny) : !boxBlocked(map, bodyBox(nx, ny)));
  // 한 걸음이 막히면 부딪히는 지점까지만 간다(이분 탐색) → 그림 가장자리에 딱 붙는다
  const reach = (ok: (t: number) => boolean): number => {
    if (ok(1)) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (ok(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  if (vx !== 0) x += vx * reach((t) => free(x + vx * t, y));
  if (vy !== 0) y += vy * reach((t) => free(x, y + vy * t));
  const moved = x !== player.x || y !== player.y;
  return { ...player, x, y, moving: moved, dir: directionOf(dx, dy, player.dir) };
}
