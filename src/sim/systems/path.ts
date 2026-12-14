import type { GameContent } from '../content/types';
import type { PathStep } from '../core/types';
import type { TileMap } from './movement';
import { walkGrid } from './collision';

type Point = { x: number; y: number };

/**
 * 4방향 BFS. 시작·목표 타일을 포함한 타일 중심 좌표 목록, 갈 수 없으면 []. 이웃 순서 고정(결정적).
 * 칸과 칸 사이 이동 가능 여부는 정밀 충돌로 만든 walkGrid를 따른다. 시작 칸은 걸을 수 없는 칸이어도
 * 된다(쫓아가다 멈춘 곳 등): 그때는 이웃 칸이 걸을 수 있으면 나간다.
 */
export function findPath(map: TileMap, from: Point, to: Point): Point[] {
  const index = (p: Point) => Math.floor(p.y) * map.width + Math.floor(p.x);
  const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < map.width && p.y < map.height;
  const grid = walkGrid(map);
  if (!inMap(from) || !inMap(to)) return [];
  // 큰 맵은 청크마다 처음 필요할 때 격자를 계산한다
  grid.ensure(from.x, from.y);
  grid.ensure(to.x, to.y);
  if (!grid.cell[index(to)]) return [];
  const w = map.width;
  const edge = (a: number, b: number): boolean => {
    if (!grid.cell[a]) return a === start && grid.cell[b]!;
    if (b === a + 1) return grid.right[a]!;
    if (b === a - 1) return grid.right[b]!;
    if (b === a + w) return grid.down[a]!;
    return grid.down[b]!;
  };

  const start = index(from);
  const goal = index(to);
  const parent = new Map<number, number>([[start, start]]);
  const queue = [start];
  for (let head = 0; head < queue.length && !parent.has(goal); head++) {
    const cur = queue[head]!;
    const cx = cur % map.width;
    const cy = Math.floor(cur / map.width);
    for (const [x, y] of [[cx, cy - 1], [cx - 1, cy], [cx + 1, cy], [cx, cy + 1]] as const) {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
      const next = y * map.width + x;
      if (parent.has(next)) continue;
      grid.ensure(x, y);
      if (!edge(cur, next)) continue;
      parent.set(next, cur);
      queue.push(next);
    }
  }
  if (!parent.has(goal)) return [];

  const path: Point[] = [];
  for (let cur = goal; ; cur = parent.get(cur)!) {
    path.unshift({ x: (cur % map.width) + 0.5, y: Math.floor(cur / map.width) + 0.5 });
    if (cur === start) return path;
  }
}

type MapPoint = { map: string; x: number; y: number };

/**
 * 맵을 넘는 경로. 같은 맵이면 findPath, 아니면 문을 따라 맵 단위 BFS.
 * 결과의 map 있는 걸음은 문 통과(그 맵의 도착 칸 중심으로 순간이동). 갈 수 없으면 [].
 */
export function findRoute(content: GameContent, from: MapPoint, to: MapPoint): PathStep[] {
  const tiles = (map: string) => content.maps[map]?.tiles;
  const start = tiles(from.map);
  if (!start || !tiles(to.map)) return [];
  if (from.map === to.map) return findPath(start, from, to);

  const seen = new Set([from.map]);
  const queue: { map: string; at: Point; steps: PathStep[] }[] = [{ map: from.map, at: from, steps: [] }];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    for (const warp of content.maps[cur.map]!.warps) {
      const next = warp.to.map;
      if (seen.has(next) || !tiles(next)) continue;
      const leg = findPath(tiles(cur.map)!, cur.at, { x: warp.x + 0.5, y: warp.y + 0.5 });
      if (leg.length === 0) continue;
      const arrive = { x: warp.to.x + 0.5, y: warp.to.y + 0.5 };
      const steps = [...cur.steps, ...leg, { map: next, ...arrive }];
      if (next === to.map) {
        const last = findPath(tiles(next)!, arrive, to);
        if (last.length > 0) return [...steps, ...last.slice(1)];
        continue;
      }
      seen.add(next);
      queue.push({ map: next, at: arrive, steps });
    }
  }
  return [];
}
