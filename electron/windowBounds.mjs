// 창 위치 안전장치(순수 함수, Electron import 없음 → tests/windowBounds.test.ts).
// 창이 어떤 디스플레이와도 충분히 겹치지 않으면(화면 밖·뽑힌 모니터) 주 화면 가운데로 옮긴다.

/** 이만큼(px) 이상 보이면 사용자가 잡아 옮길 수 있다고 본다 */
export const MIN_VISIBLE = { width: 120, height: 40 };

/** @typedef {{ x: number; y: number; width: number; height: number }} Rect */

/** 두 사각형이 겹치는 가로·세로 길이 */
function overlap(/** @type {Rect} */ a, /** @type {Rect} */ b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { width: Math.max(0, w), height: Math.max(0, h) };
}

/**
 * 창이 보이는가: 어느 한 디스플레이 작업 영역과 MIN_VISIBLE 이상 겹치면 true.
 * @param {Rect} bounds
 * @param {readonly Rect[]} workAreas
 */
export function isVisibleOnSomeDisplay(bounds, workAreas) {
  const need = { width: Math.min(MIN_VISIBLE.width, bounds.width), height: Math.min(MIN_VISIBLE.height, bounds.height) };
  return workAreas.some((area) => {
    const o = overlap(bounds, area);
    return o.width >= need.width && o.height >= need.height;
  });
}

/**
 * 보이면 그대로, 아니면 주 화면 작업 영역 가운데(크기는 작업 영역 안으로 줄임).
 * @param {Rect} bounds
 * @param {readonly Rect[]} workAreas 모든 디스플레이 작업 영역
 * @param {Rect} primary 주 화면 작업 영역
 * @returns {Rect}
 */
export function ensureOnScreen(bounds, workAreas, primary) {
  if (isVisibleOnSomeDisplay(bounds, workAreas)) return bounds;
  const width = Math.min(bounds.width, primary.width);
  const height = Math.min(bounds.height, primary.height);
  return {
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
    width,
    height,
  };
}
