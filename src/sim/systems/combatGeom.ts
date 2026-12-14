// 전투 기하: 판정 영역 겹침, 충돌하며 미끄러지기.
import type { Direction } from '../core/types';
import type { Area } from './combatTypes';
import type { TileMap } from './movement';
import { bodyBox, boxBlocked } from './collision';

export function dirVec(dir: Direction): { x: number; y: number } {
  return dir === 'left' ? { x: -1, y: 0 } : dir === 'right' ? { x: 1, y: 0 } : dir === 'up' ? { x: 0, y: -1 } : { x: 0, y: 1 };
}

export function vecDir(x: number, y: number, prev: Direction): Direction {
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'left' : 'right';
  if (y !== 0) return y < 0 ? 'up' : 'down';
  return prev;
}

export function normalize(x: number, y: number): { x: number; y: number } | null {
  const len = Math.hypot(x, y);
  return len === 0 ? null : { x: x / len, y: y / len };
}

/**
 * (ox, oy)에서 aim 방향으로 놓인 영역이 (tx, ty) 반경 tr인 원과 겹치는지.
 * aim은 단위 벡터.
 */
export function areaHits(area: Area, ox: number, oy: number, ax: number, ay: number, tx: number, ty: number, tr: number): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  if (area.shape === 'circle') {
    const cx = ox + ax * area.forward;
    const cy = oy + ay * area.forward;
    return Math.hypot(tx - cx, ty - cy) <= area.radius + tr;
  }
  if (area.shape === 'fan') {
    // 갈래마다 aim을 돌려 직선 판정
    for (let i = 0; i < area.count; i++) {
      const deg = area.count === 1 ? 0 : -area.spread / 2 + (area.spread * i) / (area.count - 1);
      const r = (deg * Math.PI) / 180;
      const bx = ax * Math.cos(r) - ay * Math.sin(r);
      const by = ax * Math.sin(r) + ay * Math.cos(r);
      if (areaHits({ shape: 'line', length: area.length, width: area.width }, ox, oy, bx, by, tx, ty, tr)) return true;
    }
    return false;
  }
  // aim 기준 좌표: along = 앞쪽 거리, side = 옆 거리
  const along = dx * ax + dy * ay;
  const side = -dx * ay + dy * ax;
  if (area.shape === 'line') {
    return along >= -tr && along <= area.length + tr && Math.abs(side) <= area.width / 2 + tr;
  }
  const dist = Math.hypot(dx, dy);
  if (dist > area.radius + tr) return false;
  if (dist <= tr) return true;
  const half = ((area.angle / 2) * Math.PI) / 180;
  const angle = Math.atan2(side, along);
  // 원 반경만큼 각도 여유
  return Math.abs(angle) <= half + Math.asin(Math.min(1, tr / dist));
}

/**
 * r = 'body'이면 플레이어 발 상자(movement.ts와 같은 정밀 충돌), 숫자면 그 반경의 정사각형.
 * 둘 다 막힌 칸·맵 밖·기물 충돌 상자(collision.ts)를 본다. 나는 몬스터는 맵 밖만 막힌다.
 */
function blockedBox(map: TileMap, x: number, y: number, r: number | 'body', flying: boolean): boolean {
  if (r === 'body') return boxBlocked(map, bodyBox(x, y));
  if (flying) return x - r < 0 || y - r < 0 || x + r > map.width || y + r > map.height;
  return boxBlocked(map, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
}

/** 축 분리 이동(벽에 막히면 그 축만 멈춤). movement.ts와 같은 방식 */
export function slide(map: TileMap, x: number, y: number, vx: number, vy: number, r: number | 'body', flying = false): { x: number; y: number } {
  let nx = x;
  let ny = y;
  if (vx !== 0 && !blockedBox(map, nx + vx, ny, r, flying)) nx += vx;
  if (vy !== 0 && !blockedBox(map, nx, ny + vy, r, flying)) ny += vy;
  return { x: nx, y: ny };
}
