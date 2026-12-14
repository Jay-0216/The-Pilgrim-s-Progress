import { HERO_NAME_MAX, validateHeroName } from '../../sim/story/heroName';
import { particle } from '../../sim/story/text';
import { isAction } from '../input/keys';
import type { CutsceneView } from './storyView';
import { speak } from '../audio';
import './story.css';

const TYPE_MS = 34;

export interface StoryOverlayActions {
  advance(eventId: string, index: number): void;
  /** 대답 고르기(밤 캠프): option = 고른 대답 번호 */
  choose?(eventId: string, index: number, option: number): void;
  submitName(name: string): void;
  /** 고향 마을 이름(확인을 거친 뒤에만 부른다) */
  /** 컷신 건너뛰기(Esc 길게). 이름 짓기 같은 입력 단계에서는 sim이 거기서 멈춘다. 없으면 건너뛰기 안내도 없다 */
  skip?(eventId: string): void;
}

/** Esc를 이만큼 누르고 있으면 컷신을 건너뛴다 */
export const SKIP_HOLD_MS = 700;

export interface StoryOverlay {
  /** 매 프레임 호출. 내용이 바뀔 때만 DOM을 고친다 */
  update(view: CutsceneView | null): void;
  /** 짧은 안내 문구(없으면 숨김) */
  hint(text: string | null): void;
  /** 계속 보이는 목표 칩(없으면 숨김). 항목마다 [이름, 진행 글, 끝났는지] */
  goal(goal: { title: string; items: [string, string, boolean][] } | null): void;
  layout(rect: DOMRect): void;
  destroy(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

/** 컷신 DOM 오버레이: 페이드·레터박스·대사·내레이션·이름 입력. 상태를 그리고 액션만 알린다 */
export function createStoryOverlay(actions: StoryOverlayActions): StoryOverlay {
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = el('div', 'story', document.body);
  const fade = el('div', 'story-fade', root);
  const barTop = el('div', 'story-bar story-bar-top', root);
  const barBottom = el('div', 'story-bar story-bar-bottom', root);

  const tip = el('div', 'story-hint', root);
  tip.setAttribute('role', 'status');
  let tipText = '';
  let tipTimer: number | undefined;
  /** 안내는 잠깐 보여 주고 사라진다(내용이 바뀌면 다시) */
  const TIP_MS = 9000;

  const say = el('div', 'story-say', root);
  say.setAttribute('role', 'dialog');
  const name = el('div', 'story-name', say);
  const text = el('div', 'story-text', say);
  text.setAttribute('aria-hidden', 'true');
  const more = el('div', 'story-more', say);
  more.textContent = 'E / Space ▸';

  // 대답 고르기: 대화 선택지(.dlg-choice)와 같은 모양 — "1. 글" 버튼, 위아래·숫자키·클릭
  const ask = el('div', 'story-say story-choice', root);
  ask.setAttribute('role', 'dialog');
  const askQuestion = el('div', 'story-text', ask);
  const askList = el('div', 'story-choices', ask);
  let askSelected = 0;
  const askButtons = () => [...askList.querySelectorAll<HTMLButtonElement>('button')];
  const askSelect = (i: number) => {
    const all = askButtons();
    if (all.length === 0) return;
    askSelected = (i + all.length) % all.length;
    all[askSelected]!.focus({ preventScroll: true });
  };

  const card = el('div', 'story-card', root);
  const cardTitle = el('div', 'story-card-title', card);
  const cardName = el('div', 'story-card-name', card);
  const fxLayer = el('div', 'story-fx', root);
  const goalEl = el('div', 'story-goal', root);
  goalEl.setAttribute('role', 'status');
  goalEl.hidden = true; // 목표가 정해지기 전엔 빈 칩이 떠 있지 않게(goal(null)은 같은 키라 조기 return한다)
  let goalKey = '';

  const narrate = el('div', 'story-narrate', root);
  narrate.setAttribute('aria-hidden', 'true');
  const spoken = el('div', 'story-sr', root);
  spoken.setAttribute('aria-live', 'polite');

  const form = el('form', 'story-ask', root);
  form.setAttribute('role', 'dialog');
  form.setAttribute('aria-label', '이름 입력');
  const label = el('label', 'story-ask-label', form);
  label.textContent = '이름';
  label.htmlFor = 'story-hero-name';
  const input = el('input', 'story-ask-input', form);
  input.id = 'story-hero-name';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = HERO_NAME_MAX + 4;
  input.placeholder = `한글·영문·숫자 ${HERO_NAME_MAX}자 이내`;
  const error = el('div', 'story-ask-error', form);
  error.setAttribute('role', 'alert');
  // 마을 이름: 한 번 정하면 못 바꾸므로 "정말 이걸로?"를 한 번 더 묻는다
  const confirmText = el('p', 'story-ask-confirm', form);
  confirmText.hidden = true;
  const back = el('button', 'story-ask-back', form);
  back.type = 'button';
  back.textContent = '다시 쓸래';
  back.hidden = true;
  // 확인 문구·다시 쓰기 다음에 '정했다' 버튼
  const ok = el('button', 'story-ask-ok', form);
  ok.type = 'submit';
  ok.textContent = '정했다';
  /** 확인을 기다리는 이름(지금은 쓰지 않는다: 주인공 이름은 바로 정한다) */
  const setConfirm = (name: string | null) => {
    confirmText.hidden = back.hidden = name === null;
    input.disabled = name !== null;
    ok.textContent = name === null ? '정했다' : '이걸로 정할래';
    if (name !== null) confirmText.textContent = `정말 '${name}'${particle(name, '으로')} 할까? 한 번 정하면 바꿀 수 없어.`;
  };
  back.addEventListener('click', () => {
    setConfirm(null);
    input.focus();
  });

  let view: CutsceneView | null = null;
  // null: 아직 한 번도 그리지 않음 → 첫 update(null)도 show를 불러 초기 상태(이름 칸 등)를 숨긴다
  let key: string | null = null;
  let typing: number | undefined;
  let full = '';

  const stopTyping = () => {
    window.clearInterval(typing);
    typing = undefined;
  };
  const target = () => (view?.kind === 'narrate' ? narrate : text);
  const finishLine = () => {
    stopTyping();
    target().textContent = full;
    more.hidden = false;
  };
  /** 지금 대사의 화자(NPC id·hero). 내레이션이면 null(목소리 없음) */
  let speaker: string | null = null;
  const typeLine = (node: HTMLElement, line: string) => {
    stopTyping();
    full = line;
    node.textContent = '';
    more.hidden = true;
    if (reduced()) return finishLine();
    let n = 0;
    const chars = [...line];
    typing = window.setInterval(() => {
      n += 1;
      node.textContent = chars.slice(0, n).join('');
      if (speaker) speak(speaker, line, n - 1);
      if (n >= chars.length) finishLine();
    }, TYPE_MS);
  };
  const advance = () => {
    if (!view || (view.kind !== 'say' && view.kind !== 'narrate')) return;
    if (typing !== undefined) return finishLine();
    actions.advance(view.eventId, view.index);
  };

  const validate = () => {
    const r = validateHeroName(input.value);
    error.textContent = input.value.trim() && !r.ok ? r.message : '';
    ok.disabled = !r.ok;
    return r;
  };
  input.addEventListener('input', validate);
  // 입력 중의 키가 게임(Phaser·메뉴)으로 새지 않게 막는다
  for (const type of ['keydown', 'keyup'] as const) input.addEventListener(type, (e) => e.stopPropagation());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = validate();
    if (!r.ok) {
      error.textContent = r.message;
      return;
    }
    actions.submitName(r.name);
  });

  say.addEventListener('click', advance);
  narrate.addEventListener('click', advance);
  const choose = (i: number) => {
    if (view?.kind === 'choice' && i >= 0 && i < view.options.length) actions.choose?.(view.eventId, view.index, i);
  };
  const onKey = (e: KeyboardEvent) => {
    if (view?.kind === 'choice') {
      const digit = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
      if (digit) choose(Number(digit[1]) - 1);
      else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') askSelect(askSelected + (e.code === 'ArrowUp' ? -1 : 1));
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || isAction(e, 'interact')) choose(askSelected);
      else return;
      e.preventDefault();
      return;
    }
    if (!view || (view.kind !== 'say' && view.kind !== 'narrate')) return;
    if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'NumpadEnter' && !isAction(e, 'interact')) return;
    e.preventDefault();
    if (!e.repeat) advance();
  };
  window.addEventListener('keydown', onKey);

  // 건너뛰기: 컷신 중 Esc를 길게(SKIP_HOLD_MS) 누르면. 짧게 누르면 아무 일 없음(실수로 넘기지 않게)
  const skipBox = el('div', 'story-skip', root);
  skipBox.setAttribute('aria-hidden', 'true');
  el('span', '', skipBox).textContent = 'Esc 길게: 건너뛰기';
  const skipBar = el('i', '', skipBox);
  let skipDown: number | null = null;
  let skipRaf = 0;
  const skipTick = () => {
    if (skipDown === null || !view) return;
    const k = Math.min(1, (performance.now() - skipDown) / SKIP_HOLD_MS);
    skipBar.style.transform = `scaleX(${k})`;
    if (k >= 1) {
      skipDown = null;
      skipBar.style.transform = 'scaleX(0)';
      actions.skip?.(view.eventId);
      return;
    }
    skipRaf = requestAnimationFrame(skipTick);
  };
  const skipKeyDown = (e: KeyboardEvent) => {
    const typingName = view?.kind === 'ask_name';
    if (e.code !== 'Escape' || !view || !actions.skip || typingName) return;
    e.preventDefault();
    if (skipDown !== null || e.repeat) return;
    skipDown = performance.now();
    skipRaf = requestAnimationFrame(skipTick);
  };
  const skipKeyUp = (e: KeyboardEvent) => {
    if (e.code !== 'Escape') return;
    skipDown = null;
    cancelAnimationFrame(skipRaf);
    skipBar.style.transform = 'scaleX(0)';
  };
  window.addEventListener('keydown', skipKeyDown);
  window.addEventListener('keyup', skipKeyUp);

  const show = (v: CutsceneView | null) => {
    root.classList.toggle('story-on', v !== null);
    skipBox.hidden = !v || !actions.skip || v.kind === 'ask_name';
    say.hidden = v?.kind !== 'say';
    ask.hidden = v?.kind !== 'choice';
    narrate.hidden = v?.kind !== 'narrate';
    form.hidden = v?.kind !== 'ask_name';
    card.hidden = v?.kind !== 'name_card';
    if (v?.kind === 'fx') {
      fxLayer.className = `story-fx story-fx-${v.name}`;
    } else fxLayer.className = 'story-fx';
    if (!v) {
      stopTyping();
      spoken.textContent = '';
      return;
    }
    if (v.kind === 'say') {
      name.textContent = v.speaker;
      name.classList.toggle('story-name-hero', v.hero);
      say.style.setProperty('--speaker', v.color ?? '#e8e2d6');
      say.setAttribute('aria-label', `${v.speaker}의 대사`);
      spoken.textContent = `${v.speaker}: ${v.text}`;
      speaker = v.speakerId;
      typeLine(text, v.text);
    } else if (v.kind === 'choice') {
      stopTyping();
      askQuestion.textContent = v.question;
      spoken.textContent = `${v.question} ${v.options.map((o, i) => `${i + 1}. ${o}`).join(' ')}`;
      askList.replaceChildren();
      v.options.forEach((o, i) => {
        const b = el('button', 'story-choice-btn', askList);
        b.type = 'button';
        b.textContent = `${i + 1}. ${o}`;
        b.addEventListener('focus', () => (askSelected = i));
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          choose(i);
        });
      });
      askSelected = 0;
      window.setTimeout(() => askSelect(0), 30);
    } else if (v.kind === 'narrate') {
      narrate.classList.toggle('story-narrate-low', v.screen === 'clear');
      spoken.textContent = v.text;
      speaker = null;
      typeLine(narrate, v.text);
    } else if (v.kind === 'name_card') {
      stopTyping();
      // 다시 붙여 애니메이션을 처음부터
      cardTitle.textContent = v.title;
      cardName.textContent = v.name;
      card.replaceChildren(cardTitle, cardName);
      spoken.textContent = `${v.title}, ${v.name}`;
    } else if (v.kind === 'ask_name') {
      stopTyping();
      const max = HERO_NAME_MAX;
      form.setAttribute('aria-label', '이름 입력');
      label.textContent = '이름';
      input.maxLength = max + 4;
      input.placeholder = `한글·영문·숫자 ${max}자 이내`;
      input.value = '';
      error.textContent = '';
      ok.disabled = true;
      setConfirm(null);
      spoken.textContent = '이름을 정해 줘.';
      window.setTimeout(() => input.focus(), 50);
    } else {
      stopTyping();
    }
  };

  // 처음 상태(컷신 없음)를 바로 적용한다. update(null)은 key가 같아 show를 부르지 않으므로,
  // 이게 없으면 저장에서 시작했을 때 빈 대사창·이름 입력창이 그대로 보였다(회귀 테스트: tests/storyOverlay.test.ts)
  show(null);

  return {
    update(v) {
      const k = v ? `${v.eventId}:${v.index}:${v.kind}:${v.sub ?? 0}` : '';
      // 페이드는 매 프레임 상태를 따른다(CSS transition이 부드럽게)
      const black = v?.screen === 'black';
      fade.style.transitionDuration = `${v?.fadeMs ?? 400}ms`;
      fade.classList.toggle('story-fade-black', black);
      if (k === key) return;
      key = k;
      view = v;
      show(v);
    },
    hint(text) {
      if ((text ?? '') === tipText) return;
      tipText = text ?? '';
      tip.classList.remove('story-hint-on');
      window.clearTimeout(tipTimer);
      if (!text) return;
      tip.textContent = text;
      void tip.offsetWidth; // 애니메이션 다시 시작
      tip.classList.add('story-hint-on');
      tipTimer = window.setTimeout(() => tip.classList.remove('story-hint-on'), TIP_MS);
    },
    goal(g) {
      const k = g ? JSON.stringify(g) : '';
      if (k === goalKey) return;
      goalKey = k;
      goalEl.hidden = !g;
      if (!g) return;
      goalEl.replaceChildren();
      const b = document.createElement('b');
      b.textContent = g.title;
      goalEl.append(b);
      g.items.forEach(([label, progress, done], i) => {
        const span = document.createElement('span');
        if (done) span.className = 'done';
        span.textContent = `${i > 0 ? ' · ' : ''}${label} ${progress}`;
        goalEl.append(span);
      });
    },
    layout(rect) {
      Object.assign(root.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      root.style.setProperty('--u', `${rect.height / 360}px`);
    },
    destroy() {
      stopTyping();
      window.clearTimeout(tipTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', skipKeyDown);
      window.removeEventListener('keyup', skipKeyUp);
      cancelAnimationFrame(skipRaf);
      root.remove();
      void barTop;
      void barBottom;
    },
  };
}
