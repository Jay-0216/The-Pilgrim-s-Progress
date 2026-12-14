// 설정 화면(DOM). 타이틀과 게임 안(M 메뉴)에서 같은 창을 연다. 값은 바꾸는 즉시 저장·적용된다.
// 탭: 소리 · 조작 · 화면 · AI. 키보드: ←→ 탭(탭 목록에서), Tab 이동, Esc 닫기(키 입력 대기 중이면 취소).
import { ACTIONS, GROUP_LABEL, MOUSE_COMBAT, findConflicts, isReserved, keyLabel, physicalCode, rebind, type ActionId, type KeyGroup } from '../../settings/keymap';
import { TEXT_SCALES, TEXT_SCALE_LABEL, type Settings } from '../../settings/settings';
import { createAiTab } from './settingsAi';
import { settingsStore } from '../settings/runtime';
import { uiSound } from '../audio/uiSound';
import './settings.css';

type Tab = 'sound' | 'keys' | 'screen' | 'ai';
const TABS: { id: Tab; label: string }[] = [
  { id: 'sound', label: '소리' },
  { id: 'keys', label: '조작' },
  { id: 'screen', label: '화면' },
  { id: 'ai', label: 'AI' },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

export interface SettingsPanel {
  close(): void;
}

let openPanel: SettingsPanel | null = null;

/** 설정 창 열기(이미 열려 있으면 그 창). onClose: 닫힌 뒤(포커스를 돌려줄 곳에서 쓴다) */
export function openSettings(onClose?: () => void, startTab: Tab = 'sound'): SettingsPanel {
  if (openPanel) return openPanel;
  const store = settingsStore();
  const returnFocus = document.activeElement as HTMLElement | null;
  let tab: Tab = startTab;
  /** 키 입력 대기 중인 칸 */
  let capturing: { action: ActionId; slot: 0 | 1 } | null = null;
  let note: { kind: 'ok' | 'warn' | 'error'; text: string } | null = null;

  const veil = el('div', 'set-veil', document.body);
  const panel = el('div', 'set-panel', veil);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'set-title');

  const head = el('div', 'set-head', panel);
  const title = el('h2', 'set-title', head, '설정');
  title.id = 'set-title';
  const close = el('button', 'set-close', head, '닫기');
  close.type = 'button';
  el('kbd', '', close, 'Esc');
  close.addEventListener('click', () => api.close());

  const tabs = el('div', 'set-tabs', panel);
  tabs.setAttribute('role', 'tablist');
  const tabButtons = TABS.map((t) => {
    const b = el('button', 'set-tab', tabs, t.label);
    b.type = 'button';
    b.id = `set-tab-${t.id}`;
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => selectTab(t.id, true));
    return b;
  });
  const body = el('div', 'set-body', panel);
  body.setAttribute('role', 'tabpanel');
  const status = el('div', 'set-status', panel);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const save = (fn: (s: Settings) => Settings) => {
    if (!store.update(fn)) note = { kind: 'error', text: '브라우저에 저장하지 못했어. 이번 실행 동안만 적용돼.' };
  };

  // ---- 탭 내용 ----

  const slider = (parent: HTMLElement, label: string, value: number, onInput: (v: number) => void, onCommit?: () => void) => {
    const row = el('label', 'set-row set-slider', parent);
    el('span', 'set-label', row, label);
    const input = el('input', '', row);
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    input.value = String(Math.round(value * 100));
    const out = el('output', 'set-value', row, `${input.value}%`);
    const paint = () => input.style.setProperty('--fill', `${input.value}%`);
    paint();
    input.addEventListener('input', () => {
      out.textContent = `${input.value}%`;
      paint();
      onInput(Number(input.value) / 100);
    });
    input.addEventListener('change', () => onCommit?.());
    return input;
  };

  const toggle = (parent: HTMLElement, label: string, desc: string, on: boolean, set: (v: boolean) => void) => {
    const row = el('div', 'set-row', parent);
    const text = el('div', 'set-text', row);
    el('span', 'set-label', text, label);
    el('span', 'set-desc', text, desc);
    const sw = el('button', `set-switch${on ? ' is-on' : ''}`, row);
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(on));
    sw.setAttribute('aria-label', label);
    el('span', 'set-knob', sw);
    sw.addEventListener('click', () => {
      const next = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(next));
      sw.classList.toggle('is-on', next);
      set(next);
      uiSound('tick');
    });
  };

  const drawSound = () => {
    const s = store.get();
    el('p', 'set-intro', body, '바람·파도 같은 환경음은 음악 음량을, 천둥·버튼 소리는 효과음 음량을 따른다.');
    slider(body, '전체', s.volume.master, (v) => save((x) => ({ ...x, volume: { ...x.volume, master: v } })), () => uiSound('select'));
    slider(body, '음악·환경음', s.volume.music, (v) => save((x) => ({ ...x, volume: { ...x.volume, music: v } })));
    slider(body, '효과음', s.volume.sfx, (v) => save((x) => ({ ...x, volume: { ...x.volume, sfx: v } })), () => uiSound('select'));
  };

  const drawKeys = () => {
    const s = store.get();
    const conflicts = findConflicts(s.keys);
    const bad = new Set(conflicts.map((c) => c.code));
    el('p', 'set-intro', body, '칸을 누르고 새 키를 눌러. Esc 취소 · Backspace 비우기. Esc·Enter·Space·숫자 1~6은 창 조작용이라 쓸 수 없어.');
    if (conflicts.length > 0) {
      const warn = el('div', 'set-warn', body);
      warn.setAttribute('role', 'alert');
      warn.textContent = conflicts
        .map((c) => `${keyLabel(c.code)} 키가 ${c.actions.map((a) => `'${ACTIONS.find((x) => x.id === a)!.label}'`).join(', ')}에 같이 쓰이고 있어`)
        .join(' · ');
    }
    const groups = [...new Set(ACTIONS.map((a) => a.group))] as KeyGroup[];
    for (const g of groups) {
      el('h3', 'set-group', body, GROUP_LABEL[g]);
      const list = el('div', 'set-keys', body);
      for (const a of ACTIONS.filter((x) => x.group === g)) {
        const row = el('div', 'set-key-row', list);
        el('span', 'set-label', row, a.label);
        for (const slot of [0, 1] as const) {
          const code = s.keys[a.id][slot];
          const wait = capturing?.action === a.id && capturing.slot === slot;
          const b = el('button', `set-key${wait ? ' is-wait' : ''}${code && bad.has(code) ? ' is-bad' : ''}${!code ? ' is-empty' : ''}`, row, wait ? '키를 눌러…' : keyLabel(code));
          b.type = 'button';
          b.dataset.key = `${a.id}:${slot}`;
          b.setAttribute('aria-label', `${a.label} ${slot === 0 ? '기본' : '보조'} 키: ${code ? keyLabel(code) : '없음'}. 눌러서 바꾸기`);
          b.addEventListener('click', () => {
            capturing = { action: a.id, slot };
            uiSound('tick');
            draw(`${a.id}:${slot}`);
          });
        }
      }
      // 전투: 마우스 버튼·Space는 바꿀 수 없는 고정 입력(안내만)
      if (g === 'combat') {
        const fixed = el('p', 'set-intro set-fixed', body, `마우스로 할 때(고정): ${MOUSE_COMBAT.map((m) => `${m.input} ${ACTIONS.find((x) => x.id === m.action)!.label}`).join(' · ')} · 조준은 커서 방향. Space는 대화 중엔 넘기기야. 키보드로 공격하면 앞쪽 가까운 적에게 살짝 맞춰 줘.`);
        fixed.setAttribute('role', 'note');
      }
    }
    const acts = el('div', 'set-actions', body);
    const reset = el('button', 'set-btn', acts, '키 기본값으로');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      capturing = null;
      store.resetKeys();
      note = { kind: 'ok', text: '키를 기본값으로 되돌렸어.' };
      uiSound('select');
      draw();
    });
  };

  const drawScreen = () => {
    const s = store.get();
    toggle(body, '화면 흔들림 줄이기', '전투 타격·연출의 카메라 흔들림을 아주 약하게.', s.reduceShake, (v) => save((x) => ({ ...x, reduceShake: v })));
    toggle(body, '번쩍임 줄이기', '전투의 화면 번쩍임을 끄고, 번개·섬광을 어둡고 짧게.', s.reduceFlash, (v) => save((x) => ({ ...x, reduceFlash: v })));
    const row = el('div', 'set-row set-col', body);
    el('span', 'set-label', row, '글자 크기');
    const seg = el('div', 'set-seg', row);
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', '글자 크기');
    for (const scale of TEXT_SCALES) {
      const b = el('button', `set-seg-btn${s.textScale === scale ? ' is-on' : ''}`, seg, TEXT_SCALE_LABEL[scale]);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(s.textScale === scale));
      b.dataset.key = `scale:${scale}`;
      b.addEventListener('click', () => {
        save((x) => ({ ...x, textScale: scale }));
        uiSound('tick');
        draw(`scale:${scale}`);
      });
    }
    el('p', 'set-preview', row, '핀: "어서 와! 오늘은 바다가 잔잔하네."');
  };

  const aiTab = createAiTab({
    el,
    panel,
    getSettings: () => store.get(),
    save,
    redraw: (k) => draw(k),
    isActive: () => tab === 'ai' && openPanel === api,
  });
  const drawAi = () => aiTab.draw(body);

  const draw = (focusKey?: string) => {
    body.replaceChildren();
    tabButtons.forEach((b, i) => {
      const on = TABS[i]!.id === tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    body.setAttribute('aria-labelledby', `set-tab-${tab}`);
    ({ sound: drawSound, keys: drawKeys, screen: drawScreen, ai: drawAi })[tab]();
    status.className = `set-status${note ? ` is-${note.kind}` : ''}`;
    status.textContent = note?.text ?? '바꾸는 즉시 저장돼.';
    if (focusKey) body.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus();
  };

  const selectTab = (t: Tab, focusBody: boolean) => {
    if (t !== tab) uiSound('tick');
    aiTab.closeModal();
    tab = t;
    capturing = null;
    note = null;
    draw();
    body.scrollTop = 0;
    if (focusBody) body.querySelector<HTMLElement>('button:not(:disabled), input')?.focus();
    else tabButtons[TABS.findIndex((x) => x.id === t)]!.focus();
  };

  // ---- 키 ----

  const onKey = (e: KeyboardEvent) => {
    // 창이 열려 있는 동안 게임·뒤의 메뉴로 키가 새지 않게 한다(캡처 단계)
    e.stopPropagation();
    if (capturing) {
      e.preventDefault();
      if (e.repeat) return;
      const { action, slot } = capturing;
      const key = `${action}:${slot}`;
      if (e.code === 'Escape') {
        capturing = null;
        note = null;
        return draw(key);
      }
      const pressed = physicalCode(e);
      // 어떤 키인지 알 수 없으면(code 없음) 칸을 비우지 않고 계속 기다린다
      if (!pressed) return;
      const code = pressed === 'Backspace' || pressed === 'Delete' ? null : pressed;
      if (code && isReserved(code)) {
        note = { kind: 'warn', text: `${keyLabel(code)}는 창 조작용이라 쓸 수 없어. 다른 키를 눌러 줘.` };
        uiSound('deny');
        return draw(key);
      }
      let result: { conflicts: ActionId[] } = { conflicts: [] };
      save((s) => {
        const r = rebind(s.keys, action, slot, code);
        if (!r.ok) return s;
        result = r;
        return { ...s, keys: r.keys };
      });
      capturing = null;
      const label = ACTIONS.find((a) => a.id === action)!.label;
      note = result.conflicts.length > 0
        ? { kind: 'warn', text: `${keyLabel(code)}는 '${result.conflicts.map((c) => ACTIONS.find((a) => a.id === c)!.label).join(', ')}'에도 쓰여. 한쪽을 바꿔 줘.` }
        : { kind: 'ok', text: code ? `'${label}'을 ${keyLabel(code)} 키로 바꿨어.` : `'${label}' 보조 키를 비웠어.` };
      uiSound(result.conflicts.length > 0 ? 'deny' : 'select');
      return draw(key);
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (aiTab.closeModal()) return;
      return api.close();
    }
    const onTab = tabButtons.includes(document.activeElement as HTMLButtonElement);
    if (onTab && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      e.preventDefault();
      const i = TABS.findIndex((t) => t.id === tab);
      return selectTab(TABS[(i + (e.code === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]!.id, false);
    }
    if (e.code === 'Tab') {
      // 포커스가 창 밖으로 나가지 않게 순환
      const scope = aiTab.focusScope() ?? panel;
      const all = [...scope.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input, select:not(:disabled), a[href]')];
      const i = all.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === all.length - 1)) {
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0]?.focus();
      }
    }
  };
  window.addEventListener('keydown', onKey, true);
  // keyup은 막지 않는다: 이동 키를 누른 채 창을 열었다가 떼도 게임이 뗀 것을 알아야 한다
  veil.addEventListener('pointerdown', (e) => {
    if (e.target === veil) api.close();
  });

  const api: SettingsPanel = {
    close() {
      if (openPanel !== api) return;
      openPanel = null;
      window.removeEventListener('keydown', onKey, true);
      aiTab.dispose();
      veil.classList.add('is-leaving');
      const done = () => veil.remove();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) done();
      else window.setTimeout(done, 160);
      uiSound('back');
      if (returnFocus?.isConnected) returnFocus.focus();
      onClose?.();
    },
  };
  openPanel = api;
  draw();
  // 처음 포커스: 지금 탭
  tabButtons[TABS.findIndex((t) => t.id === tab)]!.focus();
  uiSound('open');
  return api;
}
