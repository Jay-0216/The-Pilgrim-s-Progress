import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * 테스트용 최소 DOM. storyOverlay가 쓰는 것만 흉내 낸다(요소 트리·hidden·classList·style·이벤트 등록).
 * 실제 브라우저 동작이 아니라 "처음에 무엇이 보이는가"를 확인하는 용도다.
 */
class FakeEl {
  hidden = false;
  className = '';
  textContent = '';
  children: FakeEl[] = [];
  style: Record<string, string> & { setProperty(k: string, v: string): void } = Object.assign(Object.create(null), {
    setProperty(this: Record<string, string>, k: string, v: string) {
      this[k] = v;
    },
  });
  attrs: Record<string, string> = {};
  classList = {
    set: new Set<string>(),
    toggle(c: string, on?: boolean) {
      if (on ?? !this.set.has(c)) this.set.add(c);
      else this.set.delete(c);
    },
    add(c: string) {
      this.set.add(c);
    },
    remove(c: string) {
      this.set.delete(c);
    },
    contains(c: string) {
      return this.set.has(c);
    },
  };
  constructor(public tag: string) {}
  replaceChildren() {
    this.children = [];
  }
  append(...cs: FakeEl[]) {
    this.children.push(...cs);
  }
  appendChild(c: FakeEl) {
    this.children.push(c);
    return c;
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  addEventListener() {}
  removeEventListener() {}
  remove() {}
  focus() {}
  get offsetWidth() {
    return 0;
  }
  /** className으로 자손 찾기 */
  find(cls: string): FakeEl | undefined {
    for (const c of this.children) {
      if (c.className.split(' ').includes(cls)) return c;
      const d = c.find(cls);
      if (d) return d;
    }
    return undefined;
  }
}

let body: FakeEl;
const g = globalThis as unknown as Record<string, unknown>;
beforeEach(() => {
  body = new FakeEl('body');
  g.document = { body, createElement: (tag: string) => new FakeEl(tag) };
  g.window = {
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    removeEventListener() {},
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
  };
});
afterEach(() => {
  delete g.document;
  delete g.window;
});

describe('storyOverlay 초기 상태', { timeout: 30000 }, () => { // 첫 import가 무거워 부하가 있으면 5초를 넘는다
  it('컷신이 없으면(저장에서 시작) 대사창·내레이션·이름 입력창이 처음부터 숨겨져 있다', async () => {
    const { createStoryOverlay } = await import('../src/game/story/storyOverlay');
    const ui = createStoryOverlay({ advance() {}, submitName() {} });
    ui.update(null);
    const root = body.find('story')!;
    expect(root.find('story-say')!.hidden).toBe(true);
    expect(root.find('story-narrate')!.hidden).toBe(true);
    expect(root.find('story-ask')!.hidden).toBe(true);
    expect(root.classList.contains('story-on')).toBe(false);
  });

  it('목표가 없으면 목표 칩(왼쪽 위)이 빈 채로 떠 있지 않고, 목표가 생기면 보였다가 사라지면 다시 숨는다', async () => {
    const { createStoryOverlay } = await import('../src/game/story/storyOverlay');
    const ui = createStoryOverlay({ advance() {}, submitName() {} });
    const goal = body.find('story')!.find('story-goal')!;
    expect(goal.hidden).toBe(true);
    ui.goal(null);
    expect(goal.hidden).toBe(true);
    ui.goal({ title: '밭일', items: [['감자', '1/3', false]] });
    expect(goal.hidden).toBe(false);
    ui.goal(null);
    expect(goal.hidden).toBe(true);
  });

  it('맵이 보이는 장면의 내레이션은 아래로(행동을 가리지 않게), 검은 화면에서는 가운데', async () => {
    const { createStoryOverlay } = await import('../src/game/story/storyOverlay');
    const ui = createStoryOverlay({ advance() {}, submitName() {} });
    const narrate = body.find('story-narrate')!;
    ui.update({ eventId: 'e', index: 0, screen: 'clear', fadeMs: 0, kind: 'narrate', text: '핀은 별이 되었다.' });
    expect(narrate.classList.contains('story-narrate-low')).toBe(true);
    ui.update({ eventId: 'e', index: 1, screen: 'black', fadeMs: 0, kind: 'narrate', text: '긴장이 풀렸다.' });
    expect(narrate.classList.contains('story-narrate-low')).toBe(false);
  });
});
