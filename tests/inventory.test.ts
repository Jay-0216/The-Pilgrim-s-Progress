import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import type { Command, Inventory, WorldState } from '../src/sim/core/types';
import {
  BAG_CAPACITY,
  MAX_STACK,
  STARTING_ITEMS,
  gainItems,
  dropItems,
  itemCount,
  roomFor,
  sortItems,
  useItem,
  validateItems,
  type FoodEater,
} from '../src/sim/systems/inventory';
import type { GameContent, ItemDef } from '../src/sim/content/types';

const bag = (items: Inventory['items'], extra: Partial<Inventory> = {}): Inventory => ({ items, ...extra });
/** 실제 콘텐츠 + 도구·중요 아이템 하나씩(정렬·버리기 규칙 확인용) */
const C: GameContent = {
  ...CONTENT,
  items: {
    ...CONTENT.items,
    lamp: { id: 'lamp', name: '등불', description: '시험용 도구', category: 'tool' },
    scroll: { id: 'scroll', name: '두루마리', description: '시험용 중요 아이템', category: 'key' },
  },
};
/** 체력이 덜 찬 새 월드(가득이면 먹기가 거절된다) */
const world = (): WorldState => {
  const s = createWorld(1, C);
  return { ...s, combat: { ...s.combat, players: { p1: { ...s.combat.players.p1!, hp: 40 } } } };
};
const run = (s: WorldState, ...cmds: Command[]) => step(s, cmds, C);
const inv = (s: WorldState) => s.inventories.p1!;
/** 생성된 아이콘 파일 목록(npm run assets) */
const ICON_FILES = Object.keys(import.meta.glob('../public/assets/items/*.png'));

describe('아이템 정의(items.json)', () => {
  it('형식이 맞고 모든 아이템에 아이콘 PNG가 있다', () => {
    expect(validateItems(Object.values(CONTENT.items))).toEqual([]);
    for (const id of Object.keys(CONTENT.items)) expect(ICON_FILES, id).toContain(`../public/assets/items/${id}.png`);
  });
  it('잘못된 정의를 잡는다', () => {
    const bad: ItemDef[] = [
      { id: 'a', name: '', description: 'x', category: 'food' },
      { id: 'a', name: 'b', description: 'x', category: 'tool', heal: 5 },
      { id: 'c', name: 'c', description: 'x', category: 'weird' as ItemDef['category'] },
    ];
    const errors = validateItems(bad).join('\n');
    expect(errors).toMatch(/a: 이름/);
    expect(errors).toMatch(/a: 음식.*회복/);
    expect(errors).toMatch(/중복/);
    expect(errors).toMatch(/a: 회복량은 음식만/);
    expect(errors).toMatch(/c: 분류/);
  });
});

describe('새 월드의 가방', () => {
  it('시작 아이템(빵)만 있다', () => {
    expect(inv(world())).toEqual({ items: STARTING_ITEMS });
    expect(STARTING_ITEMS.find((i) => i.id === 'bread')!.count).toBeGreaterThan(1);
  });
});

describe('얻기(gainItems)', () => {
  it('같은 종류는 한 칸에 쌓고 새 종류는 끝에 붙인다', () => {
    let b = gainItems(bag([]), 'bread', 3, C);
    b = gainItems(b, 'stone', 1, C);
    b = gainItems(b, 'bread', 2, C);
    expect(b.items).toEqual([{ id: 'bread', count: 5 }, { id: 'stone', count: 1 }]);
  });
  it('한 칸 최대 개수를 넘는 몫은 받지 않는다', () => {
    const b = gainItems(bag([{ id: 'bread', count: MAX_STACK - 2 }]), 'bread', 10, C);
    expect(itemCount(b, 'bread')).toBe(MAX_STACK);
    expect(roomFor(b, 'bread', C)).toBe(0);
  });
  it('칸이 가득 차면 새 종류는 받지 않지만 있던 종류는 쌓인다', () => {
    const full = bag(Array.from({ length: BAG_CAPACITY }, (_, i) => ({ id: i === 0 ? 'bread' : `x${i}`, count: 1 })));
    expect(roomFor(full, 'stone', C)).toBe(0);
    expect(gainItems(full, 'stone', 1, C)).toBe(full);
    expect(itemCount(gainItems(full, 'bread', 1, C), 'bread')).toBe(2);
  });
  it('없는 아이템·0 이하·소수 개수는 무시', () => {
    const b = bag([]);
    expect(gainItems(b, 'nope', 1, C)).toBe(b);
    expect(gainItems(b, 'bread', 0, C)).toBe(b);
    expect(gainItems(b, 'bread', -2, C)).toBe(b);
    expect(gainItems(b, 'bread', 1.5, C)).toBe(b);
  });
});

describe('버리기(dropItems)', () => {
  it('개수를 줄이고 0이 되면 칸을 비운다(뒤 칸이 앞으로)', () => {
    const b = bag([{ id: 'bread', count: 3 }, { id: 'stone', count: 1 }]);
    expect(dropItems(b, 'bread', 1, C).items).toEqual([{ id: 'bread', count: 2 }, { id: 'stone', count: 1 }]);
    expect(dropItems(b, 'bread', 9, C).items).toEqual([{ id: 'stone', count: 1 }]);
  });
  it('중요 아이템은 버릴 수 없다', () => {
    const b = bag([{ id: 'scroll', count: 1 }]);
    expect(dropItems(b, 'scroll', 1, C)).toBe(b);
  });
  it('가지고 있지 않으면 그대로', () => {
    const b = bag([]);
    expect(dropItems(b, 'bread', 1, C)).toBe(b);
  });
});

describe('정렬(sortItems)', () => {
  it('분류(음식→재료→도구→중요) 다음 정의 순서. 결정적이다', () => {
    const b = bag([
      { id: 'scroll', count: 1 },
      { id: 'stone', count: 2 },
      { id: 'lamp', count: 1 },
      { id: 'apple', count: 1 },
      { id: 'branch', count: 4 },
      { id: 'bread', count: 3 },
    ]);
    const ids = sortItems(b, C).items.map((i) => i.id);
    expect(ids).toEqual(['bread', 'apple', 'branch', 'stone', 'lamp', 'scroll']);
    expect(sortItems(sortItems(b, C), C)).toEqual(sortItems(b, C));
  });
  it('이미 정렬돼 있으면 같은 객체를 돌려준다', () => {
    const b = bag([{ id: 'bread', count: 1 }, { id: 'stone', count: 1 }]);
    expect(sortItems(b, C)).toBe(b);
  });
});

describe('사용(useItem): 음식 먹기', () => {
  it('음식 1개를 먹고 회복량을 체력 훅에 넘긴다', () => {
    const calls: [string, number][] = [];
    const eat: FoodEater = (s, pid, heal) => (calls.push([pid, heal]), s);
    const s = useItem(world(), 'p1', 'bread', CONTENT, eat);
    expect(itemCount(inv(s), 'bread')).toBe(itemCount(inv(world()), 'bread') - 1);
    expect(calls).toEqual([['p1', CONTENT.items.bread!.heal]]);
  });
  it('체력 훅이 거절(null)하면 아이템을 쓰지 않는다(예: 체력이 가득)', () => {
    const w = world();
    expect(useItem(w, 'p1', 'bread', CONTENT, () => null)).toBe(w);
  });
  it('음식이 아니거나 없는 아이템은 쓰지 않는다', () => {
    const w = { ...world(), inventories: { p1: bag([{ id: 'stone', count: 1 }]) } };
    expect(useItem(w, 'p1', 'stone', C)).toBe(w);
    expect(useItem(w, 'p1', 'bread', C)).toBe(w);
    expect(useItem(w, 'nobody', 'bread', C)).toBe(w);
  });
  it('마지막 1개를 먹으면 칸이 빈다', () => {
    const w = { ...world(), inventories: { p1: bag([{ id: 'bread', count: 1 }]) } };
    expect(inv(useItem(w, 'p1', 'bread', C)).items).toEqual([]);
  });
});

describe('step의 가방 명령', () => {
  it('얻기·먹기·버리기·정렬이 Command로 처리되고 입력 상태를 바꾸지 않는다', () => {
    const w0 = world();
    const before = JSON.stringify(w0);
    let s = run(w0, { type: 'gain_item', playerId: 'p1', itemId: 'stone', count: 2 });
    s = run(s, { type: 'use_item', playerId: 'p1', itemId: 'bread' });
    s = run(s, { type: 'drop_item', playerId: 'p1', itemId: 'stone', count: 1 });
    s = run(s, { type: 'gain_item', playerId: 'p1', itemId: 'apple', count: 1 });
    s = run(s, { type: 'sort_items', playerId: 'p1' });
    expect(inv(s).items).toEqual([
      { id: 'bread', count: STARTING_ITEMS[0]!.count - 1 },
      { id: 'apple', count: 1 },
      { id: 'stone', count: 1 },
    ]);
    expect(JSON.stringify(w0)).toBe(before);
  });
  it('정지(가방이 열린 동안)에도 처리되고 시간은 흐르지 않는다', () => {
    const paused = run(world(), { type: 'set_paused', paused: true });
    const s = run(paused, { type: 'use_item', playerId: 'p1', itemId: 'bread' });
    expect(itemCount(inv(s), 'bread')).toBe(STARTING_ITEMS[0]!.count - 1);
    expect(s.tick).toBe(paused.tick); // 플레이 틱이 멈춘다(현실 시계는 안 멈춤)
  });
  it('같은 입력이면 같은 결과(결정적)', () => {
    const cmds: Command[] = [
      { type: 'gain_item', playerId: 'p1', itemId: 'branch', count: 3 },
      { type: 'use_item', playerId: 'p1', itemId: 'bread' },
      { type: 'sort_items', playerId: 'p1' },
    ];
    expect(run(world(), ...cmds)).toEqual(run(world(), ...cmds));
  });
  it('가방이 없는 플레이어에게 온 명령은 무시', () => {
    const w = world();
    expect(run(w, { type: 'gain_item', playerId: 'ghost', itemId: 'bread', count: 1 }).inventories).toEqual(w.inventories);
  });
});
