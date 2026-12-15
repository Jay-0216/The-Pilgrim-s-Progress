import type { BagSlotView, BagView, NavDir } from './bagView';
import { moveSelection } from './bagView';
import { withParticle } from '../../sim/story/text';
import './dialogue.css';
import './bag.css';
import { createQuickFoodBar, eatBlockMessage } from './bagQuickFood';
import { getSettings, keyName, keyNames } from '../settings/runtime';
import { keyLabel } from '../../settings/keymap';
import { isAction } from '../input/keys';

export const BAG_COLS = 6;
const CLOSE_MS = 160;
const HINT_MS = 7000;
/** 명령을 보낸 뒤 이 시간 안에 개수가 안 바뀌면 거절된 것으로 본다 */
const PENDING_MS = 400;

export interface BagActions {
  use(itemId: string): void;
  /** 버리기(칸 전체 = count개) */
  drop(itemId: string, count: number): void;
  sort(): void;
  /** 빠른 음식 지정(null이면 해제) */
  setQuick(itemId: string | null): void;
  close(): void;
  /** 먹기 대신 다른 쓰임이 있는 물건(카메라 → '찍기')이면 버튼 이름. 없으면 null */
  special?(itemId: string): string | null;
  /** 손에 들기(null = 가방에 넣기) */
  hold(itemId: string | null): void;
  /** special이 있는 물건을 쓴다(가방을 닫는 것은 받는 쪽이 한다) */
  useSpecial?(itemId: string): void;
  /** 탭을 바꿨다(만들 때 첫 탭으로도 한 번 부른다) */
  tabChanged?(tab: string): void;
}

/** 가방 옆 탭 한 칸의 화면 */
export interface BagTabPanel {
  /** 탭으로 바꿨을 때 한 번(등장 연출) */
  show(): void;
  /** 키보드 포커스를 둘 요소 */
  focusTarget(): HTMLElement;
  /** 처리한 키면 true */
  onKey(e: KeyboardEvent): boolean;
}

/** 가방 옆 탭(상태 등). 1번 탭은 늘 가방 칸('items') */
export interface BagExtraTab {
  id: string;
  label: string;
  mount(panel: HTMLElement): BagTabPanel;
}

export interface BagUi {
  /** null이면 닫는다(닫힘 애니메이션 후 제거) */
  render(view: BagView | null): void;
  /** 처음 실행 안내(잠깐 떴다가 사라진다) */
  hint(text: string): void;
  /** 지금 탭 id */
  tab(): string;
  /** 탭 이름 옆 작은 표시(null이면 지움) */
  badge(tab: string, text: string | null): void;
  destroy(): void;
}

/** 달리기 키 이름. 기본값(양쪽 Shift)은 그냥 "Shift" */
function runKey(slots: readonly [string | null, string | null]): string {
  if (slots.every((c) => c === 'ShiftLeft' || c === 'ShiftRight') && slots[0] !== slots[1]) return 'Shift';
  return keyLabel(slots[0] ?? slots[1]);
}

/** 조작 안내(설정에서 바꾼 키를 그대로 보여 준다). 마우스·Space 전투 입력은 고정(MOUSE_COMBAT) */
function controls(): [string, string][] {
  const k = keyName;
  const pair = (a: string, b: string) => (a === b ? a : `${a} · ${b}`);
  const keys = getSettings().keys;
  const move = [keys.up[0], keys.left[0], keys.down[0], keys.right[0]].map((c) => keyLabel(c)).join('');
  return [
    [`${move} · 방향키`, '이동'],
    [`${runKey(keys.run)} + 이동`, '달리기(누르는 동안)'],
    [`${k('interact')} · 클릭`, '대화 · 대사 넘기기'],
    [pair(keyLabel(keys.bag[0]), keyLabel(keys.bag[1])), '가방 열기/닫기'],
    [k('menu'), '메뉴(저장·설정·타이틀로)'],
    ['방향키 · Enter', '가방: 고르기 · 음식은 먹기'],
    [k('stance'), '전투하기 켜기·끄기. 켜야 공격이 나가. 몬스터 가까이(4칸) 다가서면 저절로 켜져'],
    [`${k('attack')} · 마우스 왼쪽`, '전투: 공격(연타 3단). 키보드는 앞쪽 가까운 적에게 살짝 맞춰 줌'],
    [`${k('roll')} · Space`, '전투: 구르기(잠깐 무적). Space는 대화 중엔 넘기기'],
    [`${k('dash')} · 마우스 오른쪽`, '전투: 돌진 베기(마우스는 커서 쪽으로)'],
    [keyNames('counter'), '전투: 반격(적 공격이 닿기 직전)'],
    [k('eat'), '가방: 빠른 음식 지정/해제 · 전투: 먹기'],
    ['X · R · Esc', '가방: 버리기(칸 전체) · 정리 · 닫기'],
    [`${k('interact')} · 땅의 물건 앞`, '줍기'],
    ['1 · 2', '가방: 가방 · 상태 탭'],
  ];
}

/** 받침에 맞는 조사: josa('감자', '을', '를') → '감자를' */
export function josa(word: string, withFinal: string, _withoutFinal?: string): string {
  // 받침 규칙(ㄹ받침의 '로' 포함)은 대사 치환과 같은 곳(src/sim/story/text.ts)
  return withParticle(word, withFinal);
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

function button(parent: HTMLElement, className: string, label: string, keys: string, onPress: () => void): HTMLButtonElement {
  const b = el('button', className, parent);
  b.type = 'button';
  b.tabIndex = -1;
  el('span', '', b, label);
  el('kbd', 'bag-kbd', b, keys);
  b.setAttribute('aria-keyshortcuts', keys);
  b.addEventListener('click', onPress);
  return b;
}

/**
 * 가방 화면 DOM. 상태를 그리고 액션만 호출한다(가방 규칙은 sim, 열고 닫기는 BagController).
 * 키보드: 방향키/WASD 칸 이동, Enter·Space·E 먹기(음식) · 들기(그 밖), X·Delete 버리기(칸 전체, 한 번 더 눌러 확정), R 정리, Esc 닫기.
 */
export function createBagUi(actions: BagActions, extraTabs: readonly BagExtraTab[] = []): BagUi {
  const root = el('div', 'ui-root bag-root', document.body);
  const hintEl = el('div', 'bag-hint', root);
  hintEl.setAttribute('role', 'status');
  hintEl.hidden = true;

  // ---- 뼈대(한 번만 만든다) ----
  const veil = el('div', 'bag-veil', null);
  veil.addEventListener('click', (e) => {
    if (e.target === veil) actions.close();
  });
  const panel = el('section', 'bag', veil);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'bag-title');

  const head = el('header', 'bag-head', panel);
  const when = el('div', 'bag-when', head);
  el('h2', 'bag-title', when, '가방').id = 'bag-title';
  const closeBtn = el('button', 'bag-close', head);
  closeBtn.type = 'button';
  closeBtn.tabIndex = -1;
  closeBtn.setAttribute('aria-label', '가방 닫기 (Esc)');
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', () => actions.close());

  // ---- 탭: 1 가방 · 2 할 일 · 3 지도 · 4 상태 ----
  const tabDefs = [{ id: 'items', label: '가방' }, ...extraTabs];
  const tabBar = el('div', 'bag-tabs', extraTabs.length > 0 ? panel : null);
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', '가방 탭 (숫자 키로 바꾸기)');
  const tabBtns: HTMLButtonElement[] = [];
  const tabBadges: HTMLSpanElement[] = [];
  const panels: HTMLDivElement[] = [];
  const extraPanels = new Map<string, BagTabPanel>();
  tabDefs.forEach((t, i) => {
    const b = el('button', 'bag-tab', tabBar);
    b.type = 'button';
    b.tabIndex = -1;
    b.id = `bag-tab-${t.id}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `bag-panel-${t.id}`);
    b.setAttribute('aria-keyshortcuts', String(i + 1));
    el('span', '', b, t.label);
    el('kbd', 'bag-kbd', b, String(i + 1));
    const badge = el('span', 'bag-tab-badge', b);
    badge.hidden = true;
    b.addEventListener('click', () => setTab(t.id));
    tabBtns.push(b);
    tabBadges.push(badge);
    const p = el('div', 'bag-tabpanel', panel);
    p.id = `bag-panel-${t.id}`;
    p.setAttribute('role', 'tabpanel');
    p.setAttribute('aria-labelledby', b.id);
    panels.push(p);
  });
  for (const [i, t] of extraTabs.entries()) extraPanels.set(t.id, t.mount(panels[i + 1]!));
  let tab = 'items';

  const body = el('div', 'bag-body', panels[0]!);
  const gridWrap = el('div', 'bag-grid-wrap', body);
  const gridHead = el('div', 'bag-grid-head', gridWrap);
  const usedEl = el('span', 'bag-used', gridHead);
  const sortBtn = button(gridHead, 'bag-btn bag-sort', '정리', 'R', () => actions.sort());
  const grid = el('div', 'bag-grid', gridWrap);
  grid.setAttribute('role', 'listbox');
  grid.setAttribute('aria-label', '가방 칸');
  grid.tabIndex = 0;
  const quickBar = createQuickFoodBar(gridWrap);

  const detail = el('div', 'bag-detail', body);
  const detailIcon = el('img', 'bag-detail-icon', detail);
  detailIcon.alt = '';
  const detailName = el('div', 'bag-detail-name', detail);
  const detailMeta = el('div', 'bag-detail-meta', detail);
  const detailDesc = el('p', 'bag-detail-desc', detail);
  const detailActs = el('div', 'bag-detail-acts', detail);
  const useBtn = button(detailActs, 'bag-btn bag-use', '먹기', 'Enter', () => act('use'));
  const quickBtn = button(detailActs, 'bag-btn bag-quick-btn', '빠른 음식', keyName('eat'), () => toggleQuick());
  const quickBtnKey = () => {
    const kbd = quickBtn.querySelector('kbd');
    if (kbd) kbd.textContent = keyName('eat');
  };
  const dropBtn = button(detailActs, 'bag-btn bag-drop', '버리기', 'X', () => act('drop'));
  const status = el('div', 'bag-status', detail);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  // 조작 안내는 접어 둔다(펼치면 키 목록) — 가방이 위아래로 길어지지 않게
  const help = el('details', 'bag-help', panels[0]!);
  el('summary', 'bag-help-title', help, '조작 안내 (눌러서 펼치기)');
  const helpList = el('dl', 'bag-help-list', help);
  let helpKeys = '';
  /** 열 때마다: 설정에서 키를 바꿨으면 안내를 다시 쓴다 */
  const fillHelp = () => {
    const rows = controls();
    const k = JSON.stringify(rows);
    if (k === helpKeys) return;
    helpKeys = k;
    helpList.replaceChildren();
    for (const [keys, what] of rows) {
      const row = el('div', 'bag-help-row', helpList);
      el('dt', '', row, keys);
      el('dd', '', row, what);
    }
  };
  fillHelp();

  // ---- 상태 ----
  let view: BagView | null = null;
  let open = false;
  let selected = 0;
  /** 버리기 확정 대기 중인 아이템 id */
  let armed: string | null = null;
  let pending: { kind: 'use' | 'drop' | 'sort'; id: string; name: string; before: number; at: number } | null = null;
  let lastKey = '';
  let closeTimer: number | undefined;
  let hintTimer: number | undefined;
  const cells: HTMLDivElement[] = [];

  const say = (text: string, kind: 'ok' | 'info' | 'warn' = 'info') => {
    status.textContent = text;
    status.className = `bag-status is-${kind}`;
    // 같은 문구가 이어져도 다시 반짝이게
    status.classList.remove('is-flash');
    void status.offsetWidth;
    status.classList.add('is-flash');
  };

  const slotAt = (i: number): BagSlotView | null => view?.slots[i] ?? null;

  const ensureCells = (n: number) => {
    while (cells.length < n) {
      const i = cells.length;
      const cell = el('div', 'bag-cell', grid);
      cell.id = `bag-cell-${i}`;
      cell.setAttribute('role', 'option');
      cell.addEventListener('click', () => select(i));
      cell.addEventListener('dblclick', () => {
        select(i);
        act('use');
      });
      cells.push(cell);
    }
  };

  const drawCell = (i: number, s: BagSlotView | null, prev: BagSlotView | null | undefined) => {
    const cell = cells[i]!;
    const sameItem = prev && s && prev.id === s.id;
    if (!sameItem) {
      cell.replaceChildren();
      if (s) {
        const img = el('img', 'bag-cell-icon', cell);
        img.src = s.icon;
        img.alt = '';
        img.draggable = false;
        el('span', 'bag-count', cell);
      }
    }
    cell.classList.toggle('is-empty', !s);
    cell.classList.toggle('is-quick', !!s?.isQuick);
    cell.dataset.kind = s?.kind ?? '';
    cell.setAttribute('aria-label', s ? `${s.name} ${s.count}개, ${s.category}${s.isQuick ? ', 빠른 음식' : ''}` : '빈 칸');
    const count = cell.querySelector<HTMLSpanElement>('.bag-count');
    if (s && count) {
      count.textContent = s.count > 1 ? String(s.count) : '';
      // 개수가 바뀐 칸은 살짝 튄다
      if (sameItem && prev.count !== s.count) {
        cell.classList.remove('is-bump');
        void cell.offsetWidth;
        cell.classList.add('is-bump');
      }
    }
  };

  const drawSelection = () => {
    cells.forEach((c, i) => {
      c.classList.toggle('is-selected', i === selected);
      c.setAttribute('aria-selected', String(i === selected));
    });
    grid.setAttribute('aria-activedescendant', `bag-cell-${selected}`);
    cells[selected]?.scrollIntoView({ block: 'nearest' });

    const s = slotAt(selected);
    detail.classList.toggle('is-empty', !s);
    if (!s) {
      detailIcon.hidden = true;
      detailName.textContent = '빈 칸';
      detailMeta.replaceChildren();
      detailDesc.textContent = view && view.used === 0 ? '가방이 비어 있어. 밭이나 가게에서 얻은 물건이 여기에 담겨.' : '아이템을 얻으면 여기에 담겨.';
      useBtn.hidden = true;
      quickBtn.hidden = true;
      dropBtn.hidden = true;
      return;
    }
    detailIcon.hidden = false;
    if (detailIcon.getAttribute('src') !== s.icon) detailIcon.src = s.icon;
    detailName.textContent = s.name;
    detailMeta.replaceChildren();
    el('span', `bag-chip is-${s.kind}`, detailMeta, s.category);
    el('span', 'bag-detail-count', detailMeta, `${s.count}개`);
    if (s.heal !== null) el('span', 'bag-heal', detailMeta, `체력 +${s.heal}`);
    detailDesc.textContent = s.description;
    const special = actions.special?.(s.id) ?? null;
    // 손에 드는 도구가 없어 쓰지 않는 물건(짐·두루마리·갑옷)은 지니기만 한다
    useBtn.hidden = !special && !s.canUse;
    useBtn.firstElementChild!.textContent = special ?? (s.canUse ? '먹기' : s.isHeld ? '넣기' : '들기');
    quickBtn.hidden = !s.canUse;
    quickBtn.classList.toggle('is-on', s.isQuick);
    quickBtn.firstElementChild!.textContent = s.isQuick ? '지정 해제' : '빠른 음식';
    dropBtn.hidden = false;
    dropBtn.disabled = !s.canDrop;
    dropBtn.title = s.canDrop ? '칸 전체를 버린다. 되돌릴 수 없어' : '중요한 물건은 버릴 수 없어';
    const isArmed = armed === s.id && s.canDrop;
    dropBtn.classList.toggle('is-armed', isArmed);
    dropBtn.firstElementChild!.textContent = isArmed ? `한 번 더: ${s.count}개 버리기` : '버리기';
  };

  function select(i: number) {
    if (i !== selected) armed = null;
    selected = i;
    drawSelection();
  }

  function act(kind: 'use' | 'drop' | 'sort') {
    if (!view) return;
    if (kind === 'sort') {
      pending = { kind, id: '', name: '', before: 0, at: performance.now() };
      actions.sort();
      return;
    }
    const s = slotAt(selected);
    if (!s) return;
    if (kind === 'use') {
      if (actions.special?.(s.id)) return actions.useSpecial?.(s.id);
      if (!s.canUse) {
        if (s.kind === 'key') return say(`${josa(s.name, '은', '는')} 지니고 있기만 하면 돼.`, 'ok');
        actions.hold(s.isHeld ? null : s.id);
        return say(s.isHeld ? `${josa(s.name, '을', '를')} 가방에 넣었어.` : `${josa(s.name, '을', '를')} 손에 들었어. 가방을 닫고 ${keyName('interact')}로 써 봐.`, 'ok');
      }
      if (view.eatBlock) return say(eatBlockMessage(view.eatBlock), 'warn');
      pending = { kind, id: s.id, name: s.name, before: s.count, at: performance.now() };
      actions.use(s.id);
      return;
    }
    if (!s.canDrop) return say('중요한 물건은 버릴 수 없어.', 'warn');
    if (armed !== s.id) {
      armed = s.id;
      drawSelection();
      return say(`${s.name} ${s.count}개를 버릴까? 한 번 더 누르면 버려.`, 'warn');
    }
    pending = { kind, id: s.id, name: s.name, before: s.count, at: performance.now() };
    actions.drop(s.id, s.count);
  }

  /** 고른 음식을 빠른 음식으로 지정하거나(이미 지정이면) 해제 */
  function toggleQuick() {
    const s = slotAt(selected);
    if (!view || !s) return;
    if (!s.canUse) return say(`${josa(s.name, '은', '는')} 빠른 음식으로 정할 수 없어.`, 'warn');
    actions.setQuick(s.isQuick ? null : s.id);
    say(s.isQuick ? `빠른 음식을 해제했어. 회복량이 작은 음식부터 먹어.` : `${josa(s.name, '을', '를')} 빠른 음식으로 정했어. 싸울 때 ${keyName('eat')}로 먹어.`, 'ok');
  }

  /** 보낸 명령의 결과를 상태 변화로 확인해 알린다 */
  const settle = () => {
    if (!pending || !view) return;
    if (pending.kind === 'sort') {
      pending = null;
      return say('종류별로 정리했어.', 'ok');
    }
    const now = view.slots.find((x) => x?.id === pending!.id)?.count ?? 0;
    if (now !== pending.before) {
      const left = now > 0 ? ` (남은 ${now}개)` : '';
      say(pending.kind === 'use' ? `${josa(pending.name, '을', '를')} 먹었어.${left}` : `${pending.name} ${pending.before - now}개를 버렸어.${left}`, 'ok');
      if (now === 0) armed = null;
      pending = null;
    } else if (performance.now() - pending.at > PENDING_MS) {
      say(pending.kind === 'use' ? '지금은 먹을 수 없어.' : '그건 버릴 수 없어.', 'warn');
      pending = null;
    }
  };

  const draw = (next: BagView) => {
    const key = JSON.stringify(next);
    if (key === lastKey) return settle();
    lastKey = key;
    const prev = view;
    view = next;
    ensureCells(next.slots.length);
    next.slots.forEach((s, i) => drawCell(i, s, prev?.slots[i]));
    usedEl.textContent = `${next.used} / ${next.slots.length}칸`;
    quickBar.draw(next.quick);
    sortBtn.disabled = next.used < 2;
    grid.setAttribute('aria-label', `가방 칸 (${next.used}/${next.slots.length} 사용)`);
    selected = Math.min(selected, next.slots.length - 1);
    settle();
    drawSelection();
  };

  const show = (next: BagView) => {
    window.clearTimeout(closeTimer);
    if (!open) {
      open = true;
      armed = null;
      pending = null;
      status.textContent = '';
      status.className = 'bag-status';
      veil.classList.remove('is-closing');
      root.appendChild(veil);
      hideHint();
      extraPanels.get(tab)?.show();
      // 첫 아이템 칸에서 시작
      selected = 0;
      lastKey = '';
    }
    draw(next);
    focusTab();
  };

  const hide = () => {
    if (!open) return;
    open = false;
    view = null;
    lastKey = '';
    if (document.activeElement instanceof HTMLElement && veil.contains(document.activeElement)) document.activeElement.blur();
    if (reducedMotion()) return veil.remove();
    veil.classList.add('is-closing');
    closeTimer = window.setTimeout(() => veil.remove(), CLOSE_MS);
  };

  function hideHint() {
    if (hintEl.hidden) return;
    hintEl.classList.add('is-hiding');
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => (hintEl.hidden = true), 300);
  }

  /** 탭 바꾸기: 패널 보이기·포커스 옮기기 */
  function setTab(id: string, force = false) {
    if (!tabDefs.some((t) => t.id === id) || (id === tab && !force)) return;
    tab = id;
    tabDefs.forEach((t, i) => {
      const on = t.id === id;
      tabBtns[i]!.classList.toggle('is-on', on);
      tabBtns[i]!.setAttribute('aria-selected', String(on));
      panels[i]!.hidden = !on;
      if (on && !force) {
        panels[i]!.classList.remove('is-enter');
        void panels[i]!.offsetWidth;
        if (!reducedMotion()) panels[i]!.classList.add('is-enter');
        extraPanels.get(id)?.show();
      }
    });
    armed = null;
    if (open) focusTab();
    actions.tabChanged?.(id);
  }
  function focusTab() {
    const target = tab === 'items' ? grid : extraPanels.get(tab)?.focusTarget();
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }
  setTab('items', true);

  const NAV: Record<string, NavDir> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open || !view) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit && tabDefs.length > 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const t = tabDefs[Number(digit[1]) - 1];
      if (t) {
        e.preventDefault();
        setTab(t.id);
      }
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      return actions.close();
    }
    if (tab !== 'items') {
      extraPanels.get(tab)?.onKey(e);
      return;
    }
    const dir = NAV[e.code];
    if (dir) {
      e.preventDefault();
      select(moveSelection(selected, dir, view.slots.length, BAG_COLS));
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space' || isAction(e, 'interact')) {
      e.preventDefault();
      if (!e.repeat) act('use');
    } else if (e.code === 'KeyX' || e.code === 'Delete' || e.code === 'Backspace') {
      e.preventDefault();
      if (!e.repeat) act('drop');
    } else if (isAction(e, 'eat')) {
      e.preventDefault();
      if (!e.repeat) toggleQuick();
    } else if (e.code === 'KeyR') {
      e.preventDefault();
      if (!e.repeat && view.used > 1) act('sort');
    } else if (e.code === 'Home' || e.code === 'End') {
      e.preventDefault();
      select(e.code === 'Home' ? 0 : view.slots.length - 1);
    }
  };
  window.addEventListener('keydown', onKey);

  return {
    render(next) {
      if (next) {
        fillHelp();
        quickBtnKey();
        show(next);
      }
      else hide();
    },
    hint(text) {
      hintEl.textContent = text;
      hintEl.hidden = false;
      hintEl.classList.remove('is-hiding');
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(hideHint, HINT_MS);
    },
    tab: () => tab,
    badge(id, text) {
      const i = tabDefs.findIndex((t) => t.id === id);
      const b = tabBadges[i];
      if (!b) return;
      b.hidden = text === null;
      if (text !== null && b.textContent !== text) b.textContent = text;
      tabBtns[i]!.setAttribute('aria-label', text === null ? tabDefs[i]!.label : `${tabDefs[i]!.label} (새 항목 ${text})`);
    },
    destroy() {
      window.clearTimeout(closeTimer);
      window.clearTimeout(hintTimer);
      window.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}
