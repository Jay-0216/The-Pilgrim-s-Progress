// 타이틀 화면: 밤 마을 배경(titleArt) + 로고 + 메뉴 + 월드 선택·크레딧 창 + 소리(titleAudio).
// 메뉴: 이어하기(가장 최근 월드, 저장 없으면 숨김) · 새로 시작 · 불러오기 · 설정 · 오프닝 다시 보기 · 크레딧.
import type { GameContent } from '../../sim/content/types';
import type { SaveService, WorldSummary } from '../../save/service';
import type { WorldMeta } from '../../save/types';
import { formatSavedAt } from '../ui/saveMenu';
import { openSettings } from '../ui/settingsPanel';
import { uiSound } from '../audio/uiSound';
import { getSettings } from '../settings/runtime';
import { isAction } from '../input/keys';
import { createTitleArt, type TitleArt } from './titleArt';
import { createTitleAudio } from './titleAudio';
import { createWorldSelect, type WorldSelect } from './worldSelect';
import '../ui/settings.css';
import './title.css';

export type StartMode = 'continue' | 'new';

export interface TitleDeps {
  service: SaveService;
  content: GameContent;
  /** 저장소를 못 쓰는 경우 안내 */
  warning: string | null;
  /** 게임 시작. 타이틀은 그 전에 어두워진다 */
  start(world: WorldMeta, mode: StartMode): void;
}

export interface TitleScreen {
  /** 저장 목록을 다시 읽고 나타난다 */
  show(): Promise<void>;
  /** 어두워지며 사라진다(완료 후 resolve) */
  hide(): Promise<void>;
  /** 위쪽 안내(오류 등) */
  notice(text: string): void;
  /** 개발·확인용 */
  readonly dev: { art: TitleArt; strike(): void; audioLevels(): { bed: number; sfx: number } | null };
}

type ItemId = 'continue' | 'new' | 'load' | 'settings' | 'credits';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, reducedMotion() ? Math.min(ms, 60) : ms));

export function createTitleScreen(deps: TitleDeps): TitleScreen {
  const root = el('div', 'title-root', document.body);
  root.hidden = true;
  const art = createTitleArt({
    reducedMotion: reducedMotion(),
    reduceFlash: () => getSettings().reduceFlash,
    onLightning: (strength, x) => audio.thunder(strength, x * 2 - 1),
  });
  root.appendChild(art.canvas);
  const audio = createTitleAudio();

  const ui = el('div', 'title-ui', root);
  const logo = el('div', 'title-logo', ui);
  // 글자 로고(그림 로고는 아직 없다). 번개가 치면 --flash로 살짝 빛난다
  el('h1', 'title-wordmark-text', logo, '천로역정');
  el('p', 'title-sub', ui, '순례자의 길');

  const menu = el('nav', 'title-menu', ui);
  menu.setAttribute('aria-label', '타이틀 메뉴');
  const marker = el('span', 'title-marker', menu);
  marker.setAttribute('aria-hidden', 'true');
  const items = new Map<ItemId, HTMLButtonElement>();
  const addItem = (id: ItemId, label: string) => {
    const b = el('button', 'title-item', menu);
    b.type = 'button';
    b.dataset.id = id;
    el('span', 'title-item-label', b, label);
    el('span', 'title-item-desc', b);
    b.addEventListener('click', () => activate(id));
    b.addEventListener('pointerenter', () => {
      if (document.activeElement !== b && !panel) {
        b.focus({ preventScroll: true });
        uiSound('tick');
      }
    });
    b.addEventListener('focus', () => moveMarker(b));
    items.set(id, b);
    return b;
  };
  addItem('continue', '이어하기');
  addItem('new', '새로 시작');
  addItem('load', '불러오기');
  addItem('settings', '설정');
  addItem('credits', '크레딧');

  const foot = el('div', 'title-foot', ui);
  const keysHint = el('span', 'title-hint', foot, '↑↓ 고르기 · Enter 선택');
  const soundHint = el('span', 'title-sound', foot, '아무 키나 누르거나 클릭하면 소리가 켜져');
  const note = el('div', 'title-note', ui);
  note.setAttribute('role', 'status');
  if (deps.warning) note.textContent = deps.warning;

  const host = el('div', 'title-panel-host', root);

  let worlds: WorldSummary[] = [];
  let panel: { el: HTMLElement; key(e: KeyboardEvent): boolean; destroy(): void } | null = null;
  let busy = false;
  let visible = false;
  let soundOn = false;
  let glowRaf = 0;

  const moveMarker = (b: HTMLElement) => {
    marker.style.transform = `translateY(${b.offsetTop + b.offsetHeight / 2}px)`;
    marker.classList.add('is-on');
  };

  const visibleItems = () => [...items.values()].filter((b) => !b.hidden);

  const latestWorld = () => worlds.find((w) => w.latest) ?? null;

  const drawMenu = () => {
    const last = latestWorld();
    const cont = items.get('continue')!;
    cont.hidden = !last;
    if (last?.latest) {
      const who = last.latest.heroName ? ` · ${last.latest.heroName}` : '';
      cont.querySelector('.title-item-desc')!.textContent = `${last.name}${who} · ${formatSavedAt(last.latest)}`;
    }
    items.get('load')!.querySelector('.title-item-desc')!.textContent = worlds.length > 0 ? `월드 ${worlds.length}개` : '';
  };

  const focusFirst = () => {
    const b = visibleItems()[0];
    b?.focus({ preventScroll: true });
  };

  const enableSound = () => {
    if (soundOn) return;
    soundOn = audio.start();
    if (soundOn) soundHint.classList.add('is-gone');
  };

  // ---- 창(월드 선택·크레딧) ----

  const openPanel = (p: { el: HTMLElement; key(e: KeyboardEvent): boolean; destroy(): void }) => {
    closePanel(false);
    panel = p;
    root.classList.add('has-panel');
    host.replaceChildren(p.el);
    ui.inert = true;
  };
  const closePanel = (sound = true) => {
    if (!panel) return;
    const old = panel;
    panel = null;
    root.classList.remove('has-panel');
    ui.inert = false;
    old.el.classList.add('is-leaving');
    window.setTimeout(() => old.destroy(), reducedMotion() ? 0 : 180);
    if (sound) uiSound('back');
  };

  const openWorlds = async () => {
    const ws: WorldSelect = createWorldSelect({
      service: deps.service,
      content: deps.content,
      play: (world, mode) => startGame(world, mode),
      close: () => {
        closePanel();
        void refreshWorlds().then(() => items.get('load')!.focus());
      },
    });
    openPanel(ws);
    await ws.refresh();
  };

  const openCredits = () => {
    const box = el('section', 'title-credits', null);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'credits-title');
    el('h2', '', box, '크레딧').id = 'credits-title';
    const dl = el('dl', '', box);
    for (const [k, v] of [
      ['만든 사람', '정재윤'],
      ['개발·그림·소리', 'AI로 코딩해 그리고 합성했다'],
      ['원작', '존 번연 『천로역정』 1부'],
      ['바탕', '「우리의 마을」(가제)의 화면·전투 코드'],
      ['엔진', 'Phaser 4 · TypeScript · Vite'],
      ['소리', 'Web Audio 합성(바람·파도·천둥)'],
    ] as const) {
      el('dt', '', dl, k);
      el('dd', '', dl, v);
    }
    el('p', 'title-credits-end', box, '멸망의 도시에서 하늘의 도성까지.');
    const close = el('button', 'ws-btn is-primary', box, '닫기');
    close.type = 'button';
    close.addEventListener('click', () => (closePanel(), items.get('credits')!.focus()));
    openPanel({
      el: box,
      key: (e) => {
        if (e.code === 'Escape') {
          closePanel();
          items.get('credits')!.focus();
          return true;
        }
        return false;
      },
      destroy: () => box.remove(),
    });
    close.focus();
  };

  // ---- 메뉴 동작 ----

  const startGame = (world: WorldMeta, mode: StartMode) => {
    if (busy) return;
    busy = true;
    deps.start(world, mode);
  };

  const activate = async (id: ItemId) => {
    if (busy || panel) return;
    enableSound();
    uiSound(id === 'continue' || id === 'new' ? 'start' : 'select');
    const b = items.get(id)!;
    b.classList.remove('is-pressed');
    void b.offsetWidth;
    b.classList.add('is-pressed');
    if (id === 'continue') {
      const w = latestWorld();
      if (w) startGame({ id: w.id, name: w.name }, 'continue');
    } else if (id === 'new') {
      busy = true;
      try {
        const w = await deps.service.createWorld();
        busy = false;
        startGame(w, 'new');
      } catch (e) {
        busy = false;
        note.textContent = e instanceof Error ? e.message : '새 월드를 만들지 못했어.';
        uiSound('deny');
      }
    } else if (id === 'load') void openWorlds();
    else if (id === 'settings') {
      ui.inert = true;
      openSettings(() => {
        ui.inert = false;
        items.get('settings')!.focus();
      });
    } else if (id === 'credits') openCredits();
  };

  // ---- 입력 ----

  const onKey = (e: KeyboardEvent) => {
    if (!visible || busy || root.classList.contains('is-replay')) return;
    enableSound();
    art.setPointer(null); // 키보드를 쓰면 패럴랙스는 가운데로
    if (panel) {
      if (panel.key(e)) e.preventDefault();
      return;
    }
    if (ui.inert) return; // 설정 창이 위에 있다
    const list = visibleItems();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const up = e.code === 'ArrowUp' || isAction(e, 'up');
    const down = e.code === 'ArrowDown' || isAction(e, 'down');
    if (up || down) {
      e.preventDefault();
      const next = list[i < 0 ? 0 : (i + (down ? 1 : -1) + list.length) % list.length]!;
      next.focus({ preventScroll: true });
      uiSound('tick');
    } else if (e.code === 'Home' || e.code === 'End') {
      e.preventDefault();
      list[e.code === 'Home' ? 0 : list.length - 1]!.focus();
    } else if ((e.code === 'Enter' || e.code === 'Space') && i < 0) {
      e.preventDefault();
      focusFirst();
    }
  };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return; // 터치는 패럴랙스 없이
    art.setPointer({ x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 });
  };
  window.addEventListener('keydown', onKey);
  root.addEventListener('pointermove', onPointer);
  root.addEventListener('pointerleave', () => art.setPointer(null));
  root.addEventListener('pointerdown', enableSound);

  // 번개가 치면 로고가 잠깐 빛난다
  const glowLoop = (ms: number) => {
    if (!visible) return;
    void ms;
    logo.style.setProperty('--flash', art.flash().toFixed(3));
    glowRaf = requestAnimationFrame(glowLoop);
  };

  const refreshWorlds = async () => {
    try {
      worlds = await deps.service.listWorlds();
    } catch (e) {
      console.warn('[title] 월드 목록 실패', e);
      worlds = [];
      note.textContent = e instanceof Error ? e.message : '저장 목록을 읽지 못했어.';
    }
    drawMenu();
  };

  return {
    async show() {
      busy = false;
      closePanel(false);
      await refreshWorlds();
      root.hidden = false;
      visible = true;
      root.classList.remove('is-leaving');
      root.classList.add('is-entering');
      art.start();
      glowRaf = requestAnimationFrame(glowLoop);
      if (soundOn) audio.start();
      keysHint.textContent = '↑↓ 고르기 · Enter 선택';
      focusFirst();
      window.setTimeout(() => root.classList.remove('is-entering'), 1200);
    },
    async hide() {
      root.classList.add('is-leaving');
      audio.pause();
      await wait(650);
      visible = false;
      art.stop();
      cancelAnimationFrame(glowRaf);
      root.hidden = true;
      closePanel(false);
    },
    notice(text) {
      note.textContent = text;
    },
    dev: {
      art,
      strike: () => art.strike(),
      audioLevels: () => audio.levels(),
    },
  };
}
