// 타이틀 배경: 맑은 낮의 바다와 섬 마을(Canvas 2D). 그림은 게임과 같은 픽셀 톤(384x216 레이어를 정수배 없이 키움).
// 파란 하늘, 천천히 흐르는 흰 구름, 반짝이는 바다, 섬 위 마을(정착 뒤엔 집이 늘고 굴뚝 연기), 지나가는 갈매기.
// 레이어마다 깊이가 달라 마우스를 따라 살짝 움직인다(패럴랙스). 옛 밤·번개 연출은 src/game/_archive/titleArt.night.legacy.ts.

export const ART_W = 384;
export const ART_H = 216;
const HORIZON = 118;
/** 패럴랙스 최대 이동(그림 픽셀, 깊이 1 기준) */
const PARALLAX = 1.6;

export interface TitleArtOptions {
  /** OS "동작 줄이기": 패럴랙스 끔, 구름·반짝임 느리게 */
  reducedMotion: boolean;
  /** (옛 번개 연출 호환용. 낮 배경은 번쩍임이 없다) */
  reduceFlash?: () => boolean;
  onLightning?: (strength: number, x: number) => void;
}

export interface TitleArt {
  readonly canvas: HTMLCanvasElement;
  /** 마우스 위치(-1~1). null이면 가운데로 돌아간다(키보드 사용) */
  setPointer(p: { x: number; y: number } | null): void;
  /** 번쩍임(낮에는 항상 0) */
  flash(): number;
  /** 개발·확인용(낮에는 아무 일도 없다) */
  strike(): void;
  start(): void;
  stop(): void;
  /** 한 프레임 그리기(rAF가 멈춘 환경에서 확인용) */
  renderAt(ms: number): void;
  destroy(): void;
}

// ---- 도구 ----

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function layer(w = ART_W, h = ART_H): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return { c, g };
}

const px = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) => {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};

/** 픽셀 타원(테두리 없이) */
function blob(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string): void {
  g.fillStyle = color;
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2)));
    g.fillRect(Math.round(cx - half), Math.round(cy + y), half * 2, 1);
  }
}

// ---- 레이어 만들기 ----

/** 구름띠: 폭 2배 캔버스에 [0,W) 그림을 한 번 더 이어 붙여 가로로 끊김 없이 흐르게 한다 */
function buildClouds(seed: number, band: [number, number], count: number, scale: number): HTMLCanvasElement {
  const r = rng(seed);
  const { c, g } = layer(ART_W * 2, ART_H);
  for (let i = 0; i < count; i++) {
    const x = r() * ART_W;
    const y = band[0] + r() * (band[1] - band[0]);
    const w = (24 + r() * 40) * scale;
    const h = (6 + r() * 7) * scale;
    for (let k = 0; k < 5; k++) {
      const bx = x + (k - 2) * w * 0.22 + (r() - 0.5) * 5;
      const by = y - Math.sin((k / 4) * Math.PI) * h * 0.6;
      const rx = Math.max(3, Math.round(w * (0.22 + r() * 0.12)));
      const ry = Math.max(2, Math.round(h * (0.5 + r() * 0.3)));
      for (const dx of [-ART_W, 0, ART_W, ART_W * 2]) {
        blob(g, bx + dx, by + 1, rx, ry, '#dcebf8'); // 아래쪽 그늘
        blob(g, bx + dx, by - 0.5, rx, Math.max(1, ry - 1), '#ffffff');
      }
    }
    // 구름 바닥을 평평하게
    for (const dx of [-ART_W, 0, ART_W, ART_W * 2]) px(g, x - w * 0.5 + dx, y + h * 0.5, w, 3, 'rgba(0,0,0,0)');
  }
  return c;
}

function buildSea(): HTMLCanvasElement {
  const r = rng(7);
  const { c, g } = layer();
  const stops = ['#5cc0e4', '#3f9fd2', '#2b7fb8', '#206aa3'];
  for (let y = HORIZON; y < ART_H; y++) {
    const t = (y - HORIZON) / (ART_H - HORIZON);
    px(g, 0, y, ART_W, 1, stops[Math.min(stops.length - 1, Math.floor(t * stops.length))]!);
  }
  // 수평선 위 연한 빛띠
  px(g, 0, HORIZON, ART_W, 1, '#bfe9f6');
  px(g, 0, HORIZON + 1, ART_W, 1, '#8dd2ec');
  // 물결 줄무늬(멀수록 짧고 촘촘)
  for (let y = HORIZON + 4; y < ART_H; y += 3) {
    const t = (y - HORIZON) / (ART_H - HORIZON);
    const n = 6 + Math.round(t * 8);
    for (let i = 0; i < n; i++) px(g, r() * ART_W, y + (r() < 0.4 ? 1 : 0), 4 + t * 12 + r() * 6, 1, r() < 0.5 ? '#7fd0ec' : '#2b78b0');
  }
  return c;
}

function tree(g: CanvasRenderingContext2D, x: number, y: number): void {
  px(g, x, y + 3, 1, 3, '#7a5230');
  blob(g, x, y + 1, 3, 3, '#2f7a3c');
  blob(g, x - 1, y, 2, 2, '#4f9f4c');
}

const ISLAND = { cx: 294, rx: 76, top: 92 };
const surfaceY = (x: number) => {
  const k = 1 - ((x - ISLAND.cx) / ISLAND.rx) ** 2;
  return k <= 0 ? HORIZON + 6 : HORIZON + 6 - (HORIZON + 6 - ISLAND.top) * Math.sqrt(k);
};

interface Scene {
  cloudsFar: HTMLCanvasElement;
  cloudsNear: HTMLCanvasElement;
  sea: HTMLCanvasElement;
  farIsle: HTMLCanvasElement;
  island: HTMLCanvasElement;
  glints: { x: number; y: number; p: number; w: number }[];
}

function buildScene(): Scene {
  const r = rng(13);
  // 먼 작은 섬(푸른 안개 속)
  const far = layer();
  for (let x = 40; x <= 132; x++) {
    const k = 1 - ((x - 86) / 46) ** 2;
    if (k > 0) px(far.g, x, HORIZON - 14 * Math.sqrt(k), 1, 14 * Math.sqrt(k) + 1, '#8fb9d6');
  }
  blob(far.g, 78, HORIZON - 15, 4, 3, '#86b2cf');

  // 섬
  const { c: island, g } = layer();
  for (let x = ISLAND.cx - ISLAND.rx; x <= ISLAND.cx + ISLAND.rx; x++) {
    const y = Math.round(surfaceY(x));
    const bottom = HORIZON + 8;
    px(g, x, y, 1, 2, '#92d36c'); // 윗면 햇빛
    const dark = y + Math.max(2, Math.round((bottom - y) * 0.45));
    px(g, x, y + 2, 1, Math.max(0, dark - y - 2), '#5fb35a');
    px(g, x, dark, 1, Math.max(0, bottom - dark), '#3f8a46');
  }
  // 모래 둘레 + 물가 포말
  for (let x = ISLAND.cx - ISLAND.rx - 6; x <= ISLAND.cx + ISLAND.rx + 6; x++) {
    px(g, x, HORIZON + 4, 1, 4, '#efd79c');
    px(g, x, HORIZON + 8, 1, 1, '#c9ac6a');
  }
  px(g, ISLAND.cx - ISLAND.rx - 8, HORIZON + 9, ISLAND.rx * 2 + 16, 1, '#ffffff99');
  // 나무
  for (const x of [ISLAND.cx - 62, ISLAND.cx - 48, ISLAND.cx + 58, ISLAND.cx + 66, ISLAND.cx + 12]) tree(g, x, Math.round(surfaceY(x)) - 4);
  // 바다 반짝임 자리
  const glints = Array.from({ length: 70 }, () => ({ x: r() * ART_W, y: HORIZON + 3 + r() * (ART_H - HORIZON - 6), p: r() * 6.28, w: 1 + Math.floor(r() * 3) }));
  return { cloudsFar: buildClouds(3, [14, 66], 6, 0.8), cloudsNear: buildClouds(5, [30, 96], 4, 1.2), sea: buildSea(), farIsle: far.c, island, glints };
}

export function createTitleArt(opts: TitleArtOptions): TitleArt {
  const canvas = document.createElement('canvas');
  canvas.className = 'title-art';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d')!;
  const scene = buildScene();
  let raf = 0;
  let running = false;
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  let lastMs = 0;
  let size = { w: 0, h: 0, dpr: 1 };

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    if (w === size.w && h === size.h && dpr === size.dpr) return;
    size = { w, h, dpr };
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };

  const render = (ms: number) => {
    resize();
    const dt = Math.min(100, ms - lastMs || 16);
    lastMs = ms;
    const t = ms / 1000;
    const motion = opts.reducedMotion ? 0.35 : 1;
    const k = 1 - Math.exp(-dt / 260);
    par.x += (par.tx - par.x) * k;
    par.y += (par.ty - par.y) * k;

    const W = canvas.width;
    const H = canvas.height;
    const s = Math.max(W / ART_W, H / ART_H) * 1.06;
    const ox = (W - ART_W * s) / 2;
    const oy = (H - ART_H * s) / 2;
    const at = (depth: number) => ({ x: ox - par.x * depth * PARALLAX * s, y: oy - par.y * depth * PARALLAX * 0.6 * s });
    const draw = (img: CanvasImageSource, depth: number, sx = 0, sw = ART_W) => {
      const o = at(depth);
      ctx.drawImage(img, sx, 0, sw, ART_H, o.x, o.y, ART_W * s, ART_H * s);
    };
    ctx.imageSmoothingEnabled = false;

    // 하늘
    const sky = ctx.createLinearGradient(0, 0, 0, oy + HORIZON * s);
    sky.addColorStop(0, '#2f8fe0');
    sky.addColorStop(0.6, '#79c6f2');
    sky.addColorStop(1, '#cdeefa');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // 해와 빛무리
    {
      const o = at(0.15);
      const sx = o.x + 80 * s;
      const sy = o.y + 38 * s;
      const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, 90 * s);
      halo.addColorStop(0, 'rgba(255,248,210,0.75)');
      halo.addColorStop(0.35, 'rgba(255,240,180,0.25)');
      halo.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(sx - 90 * s, sy - 90 * s, 180 * s, 180 * s);
      // 해: 한 줄씩 그린 픽셀 원
      for (const [r, c] of [[9, '#ffe98a'], [7, '#fff6c4']] as const)
        for (let dy = -r; dy < r; dy++) {
          const half = Math.round(Math.sqrt(r * r - (dy + 0.5) ** 2));
          ctx.fillStyle = c;
          ctx.fillRect(Math.round(sx - half * s), Math.round(sy + dy * s), Math.round(half * 2 * s), Math.ceil(s));
        }
    }
    // 구름(멀리·가까이 다른 속도로 천천히)
    draw(scene.cloudsFar, 0.2, Math.floor((t * 2.2 * motion) % ART_W));
    draw(scene.farIsle, 0.35);
    draw(scene.cloudsNear, 0.45, Math.floor((t * 4.5 * motion) % ART_W));
    // 바다
    draw(scene.sea, 0.7);
    // 반짝임: 하얀 점이 사인으로 깜빡인다
    {
      const o = at(0.7);
      for (const gl of scene.glints) {
        const a = Math.sin(t * 1.7 * motion + gl.p);
        if (a < 0.35) continue;
        ctx.fillStyle = `rgba(255,255,255,${(a * 0.85).toFixed(2)})`;
        ctx.fillRect(Math.round(o.x + gl.x * s), Math.round(o.y + gl.y * s), Math.round(gl.w * s), Math.max(1, Math.round(s * 0.8)));
      }
    }
    // 섬 마을
    draw(scene.island, 0.9);
    // 갈매기
    {
      const o = at(0.5);
      for (let i = 0; i < 3; i++) {
        const prog = (((t * 0.012 * motion + i * 0.37) % 1) + 1) % 1;
        const x = -20 + prog * (ART_W + 40);
        const y = 40 + i * 16 + Math.sin(t * 0.8 + i * 2) * 3;
        const flap = Math.sin(t * 5 + i) > 0 ? 1 : 0;
        ctx.fillStyle = '#2c3f58';
        const bx = o.x + x * s;
        const by = o.y + y * s;
        ctx.fillRect(Math.round(bx), Math.round(by), Math.round(s), Math.round(s));
        ctx.fillRect(Math.round(bx - 2 * s), Math.round(by - flap * s), Math.round(2 * s), Math.round(s));
        ctx.fillRect(Math.round(bx + s), Math.round(by - flap * s), Math.round(2 * s), Math.round(s));
      }
    }
    // 앞 물결(밀려왔다 가는 포말)
    {
      const o = at(1.1);
      for (let row = 0; row < 3; row++) {
        const y = 186 + row * 10;
        ctx.fillStyle = `rgba(255,255,255,${(0.5 - row * 0.12).toFixed(2)})`;
        for (let i = 0; i < 9; i++) {
          const x = ((i * 53 + row * 17 + t * (5 + row * 2) * motion) % (ART_W + 40)) - 20;
          ctx.fillRect(Math.round(o.x + x * s), Math.round(o.y + (y + Math.sin(t * 0.9 + i + row) * 1.5) * s), Math.round((10 + row * 4) * s), Math.max(1, Math.round(s)));
        }
      }
    }
    // 왼쪽 아래를 살짝 어둡게: 메뉴 글자가 낮 하늘 위에서도 읽힌다
    const v = ctx.createLinearGradient(0, H * 0.4, W * 0.55, H);
    v.addColorStop(0, 'rgba(8,28,56,0)');
    v.addColorStop(1, 'rgba(8,28,56,0.5)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  };

  const loop = (ms: number) => {
    if (!running) return;
    render(ms);
    raf = requestAnimationFrame(loop);
  };

  return {
    canvas,
    setPointer(p) {
      const amp = opts.reducedMotion ? 0 : 1;
      par.tx = p ? p.x * amp : 0;
      par.ty = p ? p.y * amp : 0;
    },
    flash: () => 0,
    strike() {},
    start() {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    renderAt: render,
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      canvas.remove();
    },
  };
}
