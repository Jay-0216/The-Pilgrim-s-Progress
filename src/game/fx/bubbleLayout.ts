// 말풍선 자리 계산(순수). 걸을 때 글자가 떨리지 않게 하고, 여럿이 한꺼번에 말해도 겹치지 않게 위로 쌓는다.

/**
 * 줄에 묶인 듯 따라가기: 목표가 slack 안에서 움직이면 그대로 있고, 벗어난 만큼만 끌려간다.
 * 캐릭터는 도트에 맞춰 반올림하고 카메라는 따로 움직여서, 걷는 동안 둘의 차이가 매 프레임 ±1도트씩 흔들린다.
 */
export function follow(pos: number, target: number, slack: number): number {
  const d = target - pos;
  return Math.abs(d) <= slack ? pos : target - Math.sign(d) * slack;
}

export interface BubbleBox {
  /** 가운데 x, 아래 끝 y */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BubblePlace {
  /** 올릴 높이(px) */
  lift: number;
  /** 옆으로 비킨 거리(px). 위로 너무 높이 올라갈 때만 */
  dx: number;
}

type Wall = BubbleBox & { id?: string };

/** 말풍선 하나를 장애물 위로 올렸을 때의 아래 끝 y */
function climb(b: BubbleBox, gap: number, walls: readonly BubbleBox[]): number {
  let y = b.y;
  for (let guard = 0; guard <= walls.length; guard++) {
    const hit = walls.find((p) => Math.abs(p.x - b.x) < (p.w + b.w) / 2 && y > p.y - p.h - gap && y - b.h < p.y + gap);
    if (!hit) break;
    y = hit.y - hit.h - gap;
  }
  return y;
}

/**
 * 앞에서부터 자리를 잡고, 겹치면 먼저 잡은 말풍선 위로 올린다. 순서대로 자리를 돌려준다.
 * obstacles = 말풍선이 덮으면 안 되는 것(다른 사람의 몸). 말하는 사람 자신은 각 말풍선에서 뺀다(skip).
 * 사람이 위로 줄지어 있어 maxLift보다 높이 올라가면(화면 밖으로 날아간다) 옆으로 비키고,
 * 옆도 없으면 몸은 무시하고 말풍선끼리만 피한다.
 */
export function stackBubbles(
  boxes: readonly BubbleBox[],
  gap: number,
  obstacles: readonly Wall[] = [],
  skip: readonly (string | undefined)[] = [],
  maxLift = Infinity,
): BubblePlace[] {
  const placed: BubbleBox[] = [];
  return boxes.map((b, i) => {
    const walls = [...obstacles.filter((o) => o.id === undefined || o.id !== skip[i]), ...placed];
    let out: BubblePlace | null = null;
    // 옆으로 비킬 거리: 말풍선 반폭 + 가장 넓은 장애물 반폭(몸 바깥까지 확실히)
    const side = b.w / 2 + Math.max(0, ...walls.map((w) => w.w)) / 2 + 4;
    for (const dx of [0, side, -side]) {
      const lift = b.y - climb({ ...b, x: b.x + dx }, gap, walls);
      if (lift <= maxLift) {
        out = { lift, dx };
        break;
      }
    }
    out ??= { lift: b.y - climb(b, gap, placed), dx: 0 };
    placed.push({ ...b, x: b.x + out.dx, y: b.y - out.lift });
    return out;
  });
}

/** 말풍선끼리(와 obstacles) 겹치지 않게 올릴 높이만 */
export function stackLifts(boxes: readonly BubbleBox[], gap: number, obstacles: readonly Wall[] = [], skip: readonly (string | undefined)[] = []): number[] {
  return stackBubbles(boxes, gap, obstacles, skip).map((p) => p.lift);
}
