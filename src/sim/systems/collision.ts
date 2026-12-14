import type { TileMap } from './movement';

/** 타일 단위 직사각형(왼쪽 위 + 크기) */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 캐릭터 발 충돌 상자(타일 단위, 발 위치 기준). 몸 폭만큼 좁고 위아래로 납작하다.
 * 렌더러는 발을 위치보다 6px 아래에 그리므로(WorldScene FOOT_OFFSET) 상자가 발 그림을 감싼다.
 */
export const BODY = { halfW: 0.28, up: 0.12, down: 0.25 } as const;

export function bodyBox(x: number, y: number): Rect {
  return { x: x - BODY.halfW, y: y - BODY.up, w: BODY.halfW * 2, h: BODY.up + BODY.down };
}

/** 변이 맞닿는 것은 겹침이 아니다 */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** 점에서 직사각형까지 거리(안이면 0) */
export function distanceToRect(px: number, py: number, r: Rect): number {
  const dx = Math.max(r.x - px, 0, px - (r.x + r.w));
  const dy = Math.max(r.y - py, 0, py - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** 칸이 막혔는가(맵 밖은 막힘). solid(평면)가 있으면 그것을, 없으면 blocked 이차원 배열을 본다 */
export function blockedAt(map: TileMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return true;
  return map.solid ? map.solid[y * map.width + x] === 1 : map.blocked[y]?.[x] ?? true;
}

/** 칸 → 그 칸에 걸친 부분 충돌 상자(희소). 충돌 상자 배열(콘텐츠)이 같으면 같은 색인을 쓴다: 파생 맵(숲 지우기)마다 다시 만들지 않는다 */
const cellIndex = new WeakMap<Rect[], Map<number, Rect[]>>();
const NO_RECTS: Rect[] = [];

function rectsByCell(map: TileMap): Map<number, Rect[]> {
  const list = map.colliders ?? NO_RECTS;
  let index = cellIndex.get(list);
  if (index) return index;
  index = new Map();
  for (const r of list) {
    for (let cy = Math.max(0, Math.floor(r.y)); cy <= Math.min(map.height - 1, Math.ceil(r.y + r.h) - 1); cy++)
      for (let cx = Math.max(0, Math.floor(r.x)); cx <= Math.min(map.width - 1, Math.ceil(r.x + r.w) - 1); cx++) {
        const k = cy * map.width + cx;
        const at = index.get(k);
        if (at) at.push(r);
        else index.set(k, [r]);
      }
  }
  cellIndex.set(list, index);
  return index;
}

/** 상자가 맵 밖·막힌 칸·부분 충돌 상자 중 하나라도 겹치면 true */
export function boxBlocked(map: TileMap, box: Rect): boolean {
  if (box.x < 0 || box.y < 0 || box.x + box.w > map.width || box.y + box.h > map.height) return true;
  const index = rectsByCell(map);
  for (let cy = Math.floor(box.y); cy <= Math.ceil(box.y + box.h) - 1; cy++)
    for (let cx = Math.floor(box.x); cx <= Math.ceil(box.x + box.w) - 1; cx++) {
      if (blockedAt(map, cx, cy)) return true;
      const rects = index.get(cy * map.width + cx);
      if (rects) for (const r of rects) if (overlaps(box, r)) return true;
    }
  return false;
}

/** 발 위치 (x, y)에 서 있을 수 있는가 */
export function standable(map: TileMap, x: number, y: number): boolean {
  return !boxBlocked(map, bodyBox(x, y));
}

/** 두 점 사이를 직선(축 방향)으로 걸을 때 쓸고 지나가는 영역이 비었는가 */
export function sweepFree(map: TileMap, ax: number, ay: number, bx: number, by: number): boolean {
  const a = bodyBox(ax, ay);
  const b = bodyBox(bx, by);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return !boxBlocked(map, { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y });
}

export interface WalkGrid {
  /** 칸 중심에 설 수 있고 NPC가 피하는 칸이 아님 */
  cell: boolean[];
  /** i → i+1(오른쪽) 이동 가능 */
  right: boolean[];
  /** i → i+width(아래) 이동 가능 */
  down: boolean[];
  /**
   * (x, y)가 든 청크의 격자를 계산한다(이미 했으면 그대로). 청크가 없는 작은 맵은 처음에 전부 계산돼 있다.
   * 큰 맵의 cell·right·down은 계산한 청크 칸만 믿을 수 있으니, 읽기 전에 ensure를 부른다(path.ts)
   */
  ensure(x: number, y: number): void;
  /** 모든 청크를 계산(테스트·검증용) */
  ensureAll(): void;
  /** 지금까지 새로 계산한 청크 수와 파생 맵에서 그대로 가져온 청크 수(측정용) */
  readonly stats: { computed: number; inherited: number };
}

const walkCache = new WeakMap<TileMap, WalkGrid>();

/**
 * NPC 경로 탐색용 격자. 타일 격자를 유지하되, 칸 중심과 칸 사이 직선 이동을
 * 정밀 충돌(플레이어와 같은 발 상자)로 검사해 실제로 지나갈 수 있는 칸만 잇는다.
 * 청크가 있는 큰 맵은 청크마다 처음 필요할 때 계산하고, 숲 지우기·가구로 생긴 파생 맵(TileMap.derived)은
 * 바뀐 청크만 다시 계산해 나머지는 원래 맵 격자에서 그대로 가져온다.
 */
export function walkGrid(map: TileMap): WalkGrid {
  const cached = walkCache.get(map);
  if (cached) return cached;
  const { width, height } = map;
  const n = width * height;
  const size = map.chunk ?? Math.max(width, height);
  const cols = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  const cell: boolean[] = new Array<boolean>(n).fill(false);
  const right: boolean[] = new Array<boolean>(n).fill(false);
  const down: boolean[] = new Array<boolean>(n).fill(false);
  const done = new Uint8Array(cols * rows);
  const stats = { computed: 0, inherited: 0 };
  const cellOk = (x: number, y: number): boolean => !blockedAt(map, x, y) && !map.avoid?.[y]?.[x] && standable(map, x + 0.5, y + 0.5);

  const fill = (c: number): void => {
    const x0 = (c % cols) * size;
    const y0 = Math.floor(c / cols) * size;
    const x1 = Math.min(width, x0 + size);
    const y1 = Math.min(height, y0 + size);
    const derived = map.derived;
    if (derived && map.chunk && !derived.dirty.has(c) && derived.from.width === width && derived.from.chunk === map.chunk) {
      // 바뀌지 않은 청크: 원래 맵 격자에서 복사
      const src = walkGrid(derived.from);
      src.ensure(x0, y0);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * width + x;
          cell[i] = src.cell[i]!;
          right[i] = src.right[i]!;
          down[i] = src.down[i]!;
        }
      stats.inherited++;
      return;
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cell[y * width + x] = cellOk(x, y);
    // 청크 가장자리의 이웃 칸은 아직 계산 전일 수 있어 직접 본다
    const ok = (x: number, y: number): boolean => (x < x1 && y < y1 ? cell[y * width + x]! : cellOk(x, y));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * width + x;
        right[i] = x + 1 < width && cell[i]! && ok(x + 1, y) && sweepFree(map, x + 0.5, y + 0.5, x + 1.5, y + 0.5);
        down[i] = y + 1 < height && cell[i]! && ok(x, y + 1) && sweepFree(map, x + 0.5, y + 0.5, x + 0.5, y + 1.5);
      }
    stats.computed++;
  };

  const grid: WalkGrid = {
    cell,
    right,
    down,
    stats,
    ensure(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const c = Math.floor(y / size) * cols + Math.floor(x / size);
      if (done[c]) return;
      done[c] = 1;
      fill(c);
    },
    ensureAll() {
      for (let c = 0; c < cols * rows; c++)
        if (!done[c]) {
          done[c] = 1;
          fill(c);
        }
    },
  };
  walkCache.set(map, grid);
  // 청크가 없는 작은 맵은 예전처럼 한 번에 전부
  if (!map.chunk) grid.ensureAll();
  return grid;
}

/**
 * 기본 맵 + 가구 충돌 상자. 큰 맵(청크)이면 derived로 상자가 닿는 청크(한 칸 둘레 포함)만 경로 격자를 다시 계산하게 한다.
 * blocked 이차원 배열은 기본 맵 것을 그대로 쓴다(상자는 colliders에만 더한다)
 */
export function withColliders(base: TileMap, extra: readonly Rect[]): TileMap {
  if (extra.length === 0) return base;
  const dirty = new Set<number>();
  if (base.chunk) {
    for (const r of extra) {
      const size = base.chunk;
      const cols = Math.ceil(base.width / size);
      const rows = Math.ceil(base.height / size);
      for (let cy = Math.max(0, Math.floor((r.y - 1) / size)); cy <= Math.min(rows - 1, Math.floor((r.y + r.h + 1) / size)); cy++)
        for (let cx = Math.max(0, Math.floor((r.x - 1) / size)); cx <= Math.min(cols - 1, Math.floor((r.x + r.w + 1) / size)); cx++) dirty.add(cy * cols + cx);
    }
  }
  const { blocked: _ignored, ...rest } = Object.getOwnPropertyDescriptors(base);
  void _ignored;
  const out = Object.defineProperties({}, rest) as TileMap;
  Object.defineProperty(out, 'blocked', { get: () => base.blocked, enumerable: true, configurable: true });
  out.colliders = [...(base.colliders ?? []), ...extra];
  out.root = base.root ?? base;
  if (base.chunk) out.derived = { from: base, dirty };
  else delete out.derived;
  return out;
}
