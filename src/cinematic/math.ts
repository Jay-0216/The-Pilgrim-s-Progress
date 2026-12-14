/** 연출용 결정적 수학 도구. 같은 t면 같은 그림이 나오도록 Math.random을 쓰지 않는다 */

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** a~b 구간에서 0→1 (부드럽게) */
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** a~b 구간에서 0→1 (선형) */
export const ramp = (a: number, b: number, x: number) => clamp((x - a) / (b - a));
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const easeInOutCubic = (t: number) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeInCubic = (t: number) => Math.pow(clamp(t), 3);

/** 0~1 해시 */
export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}
/** -1~1 해시 */
export const shash = (n: number) => hash(n) * 2 - 1;

/** 부드러운 1차원 노이즈(-1~1) */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(shash(i + seed * 57.3), shash(i + 1 + seed * 57.3), u);
}

/** 여러 옥타브 노이즈(-1~1 근처) */
export function fbm(x: number, seed = 0, oct = 3): number {
  let v = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += a * noise1(x * f, seed + i * 13.1);
    f *= 2.03;
    a *= 0.5;
  }
  return v / (1 - Math.pow(0.5, oct));
}

/** 시각 t에 times의 순간들이 남긴 감쇠 펄스의 합 */
export function pulses(t: number, times: readonly number[], decay: number): number {
  let v = 0;
  for (const at of times) if (t >= at) v += Math.exp(-(t - at) / decay);
  return v;
}

export interface Pt {
  x: number;
  y: number;
}

/** 중점 변위로 만든 번개 경로(결정적) */
export function boltPath(seed: number, a: Pt, b: Pt, depth = 6, spread = 0.22): Pt[] {
  let pts: Pt[] = [a, b];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  let amp = len * spread;
  for (let d = 0; d < depth; d++) {
    const out: Pt[] = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const l = Math.hypot(dx, dy) || 1;
      const off = shash(seed * 31.7 + d * 7.3 + i * 1.91) * amp;
      out.push({ x: (p.x + q.x) / 2 + (-dy / l) * off, y: (p.y + q.y) / 2 + (dx / l) * off }, q);
    }
    pts = out;
    amp *= 0.52;
  }
  return pts;
}

/** 경로의 앞부분 비율 f만큼(0~1) */
export function partial(pts: Pt[], f: number): Pt[] {
  const n = Math.max(2, Math.ceil(pts.length * clamp(f)));
  return pts.slice(0, n);
}
