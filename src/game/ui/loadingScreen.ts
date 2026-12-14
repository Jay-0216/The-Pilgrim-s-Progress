// 불러오는 중 막(타이틀 → 게임, 게임 → 타이틀). 검은 막 위로 합류한 동료가 번갈아 걸어 지나가며 한마디(인물이 없으면 글자만),
// "불러오는 중…" 글자는 물결처럼 통통 튄다. 짧은 로딩은 검은 막만(캐릭터 안 나옴), 나왔으면 최소 표시 시간.
// 설정의 흔들림 줄이기 → 통통·물결 없음, OS 동작 줄이기 → 걷지 않고 가운데 서 있음. 번쩍임 줄이기 → 막이 더 천천히 바뀜.
import { assetUrl } from '../assetUrl';
import { getSettings } from '../settings/runtime';
import { LOADING_TIMING, castFor, holdBeforeHide } from './loadingTiming';
import './loading.css';

export interface LoadingScreen {
  /** 막을 친다(이미 쳐져 있으면 그대로) */
  show(): void;
  /** 막을 걷는다. 캐릭터가 나왔으면 최소 표시 시간을 채운 뒤. 다 걷히면 resolve */
  hide(): Promise<void>;
  /** 막이 완전히 덮일 때까지(화면을 바꾸기 전에 기다린다) */
  covered(): Promise<void>;
  /** "불러오는 중…" 아래 가는 곳(지역 이름). null이면 숨김. 막을 걷으면 지워진다 */
  place(name: string | null): void;
  /** 합류한 동료 id. 만나기 전 동료는 막에 나오지 않는다 */
  cast(met: readonly string[]): void;
}

const FADE_MS = 500;
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

export function createLoadingScreen(): LoadingScreen {
  const root = document.createElement('div');
  root.className = 'ld';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.setAttribute('aria-hidden', 'true');
  const stage = document.createElement('div');
  stage.className = 'ld-stage';
  const walker = document.createElement('div');
  walker.className = 'ld-walker';
  const body = document.createElement('div');
  body.className = 'ld-body';
  const shadow = document.createElement('div');
  shadow.className = 'ld-shadow';
  const bubble = document.createElement('div');
  bubble.className = 'ld-bubble';
  const who = document.createElement('b');
  const line = document.createElement('span');
  bubble.append(who, line);
  walker.append(bubble, shadow, body);
  stage.appendChild(walker);
  const text = document.createElement('div');
  text.className = 'ld-text';
  for (const [i, ch] of [...'불러오는 중…'].entries()) {
    const s = document.createElement('span');
    s.textContent = ch === ' ' ? '\u00a0' : ch;
    s.style.setProperty('--i', String(i));
    text.appendChild(s);
  }
  const where = document.createElement('div');
  where.className = 'ld-place';
  where.hidden = true;
  root.append(stage, text, where);
  document.body.appendChild(root);

  let count = 0;
  let met: readonly string[] = [];
  let on = false;
  let shownAt = 0;
  let revealedAt: number | null = null;
  let revealTimer: number | undefined;
  let coveredAt = 0;

  const reveal = () => {
    const c = castFor(count++, met);
    const s = getSettings();
    walker.hidden = !c;
    if (!c) {
      root.setAttribute('aria-label', '불러오는 중');
      root.classList.add('is-revealed');
      revealedAt = performance.now();
      return;
    }
    root.classList.toggle('is-still', s.reduceShake || reducedMotion());
    root.classList.toggle('is-standing', reducedMotion());
    walker.dataset.npc = c.npc;
    body.style.backgroundImage = `url("assets/${assetUrl(`sprites/${c.npc}.png`)}")`;
    who.textContent = c.name;
    line.textContent = c.line;
    root.setAttribute('aria-label', `불러오는 중. ${c.name}: ${c.line}`);
    // 걷기 애니메이션을 처음부터 다시
    walker.classList.remove('is-walking');
    void walker.offsetWidth;
    walker.classList.add('is-walking');
    root.classList.add('is-revealed');
    revealedAt = performance.now();
  };

  return {
    cast(ids) {
      met = ids;
    },
    place(name) {
      where.hidden = !name;
      where.textContent = name ? `— ${name} —` : '';
    },
    show() {
      if (on) return;
      on = true;
      shownAt = performance.now();
      revealedAt = null;
      const slow = getSettings().reduceFlash;
      root.style.setProperty('--ld-fade', `${slow ? FADE_MS * 1.6 : FADE_MS}ms`);
      coveredAt = shownAt + (reducedMotion() ? 0 : slow ? FADE_MS * 1.6 : FADE_MS);
      root.classList.add('is-on');
      root.removeAttribute('aria-hidden');
      window.clearTimeout(revealTimer);
      revealTimer = window.setTimeout(reveal, LOADING_TIMING.revealAfterMs);
    },
    async covered() {
      const left = coveredAt - performance.now();
      if (left > 0) await wait(left);
    },
    async hide() {
      if (!on) return;
      window.clearTimeout(revealTimer);
      const hold = holdBeforeHide({ shownAt, revealedAt }, performance.now());
      if (hold > 0) await wait(hold);
      on = false;
      root.classList.remove('is-on');
      root.setAttribute('aria-hidden', 'true');
      await wait(reducedMotion() ? 0 : FADE_MS);
      if (!on) {
        root.classList.remove('is-revealed');
        walker.classList.remove('is-walking');
      }
    },
  };
}
