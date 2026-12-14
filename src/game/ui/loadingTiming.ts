// 불러오는 중 막의 순수 규칙(DOM 없음): 누가 나오고 무슨 말을 하는지, 얼마나 보여 줄지.

export const LOADING_TIMING = {
  /** 이 시간 안에 끝나는 로딩은 검은 막만(캐릭터·글자 없음) */
  revealAfterMs: 350,
  /** 캐릭터가 나왔으면 최소 이만큼은 보여 준다(나오자마자 사라지는 깜빡임 방지) */
  minVisibleMs: 1100,
} as const;

/** 지나가는 캐릭터와 한마디(팁 겸 개그). 스프라이트는 public/assets/sprites/<npc>.png.
 *  천로역정 인물(전도자·신실·소망 등)은 2단계 이후에 넣는다. 비어 있으면 글자만 나온다 */
export interface LoadingCastMember {
  npc: string;
  name: string;
  /** 처음부터 나오는지(아니면 met에 있어야 나온다) */
  always?: boolean;
  lines: readonly string[];
}
export const LOADING_CAST: readonly LoadingCastMember[] = [];

/**
 * n번째 로딩에 나올 캐릭터와 대사. 처음부터 나오는 인물과 이미 합류한 동료만 차례로, 대사는 캐릭터마다 차례로.
 * 나올 인물이 없으면 null.
 * @param met 합류한 동료 id(만나기 전 동료는 나오지 않는다)
 */
export function castFor(n: number, met: readonly string[] = [], list: readonly LoadingCastMember[] = LOADING_CAST): { npc: string; name: string; line: string } | null {
  const cast = list.filter((x) => x.always || met.includes(x.npc));
  if (cast.length === 0) return null;
  const c = cast[n % cast.length]!;
  const turn = Math.floor(n / cast.length);
  return { npc: c.npc, name: c.name, line: c.lines[turn % c.lines.length]! };
}

/** 막을 걷기 전에 더 기다릴 시간(ms) */
export function holdBeforeHide(t: { shownAt: number; revealedAt: number | null }, now: number): number {
  if (t.revealedAt === null) return 0;
  return Math.max(0, LOADING_TIMING.minVisibleMs - (now - t.revealedAt));
}
