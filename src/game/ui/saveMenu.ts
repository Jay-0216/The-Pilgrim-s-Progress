import './dialogue.css';
import './saveMenu.css';

const BADGE_MS = 1800;

export interface SaveMenuView {
  worldName: string;
  /** 메뉴 키 이름(설정의 키맵) */
  menuKey: string;
  /** 이 월드의 저장(칸 하나). null = 아직 저장 없음 */
  info: { savedAt: number } | null;
  /** info를 읽었는지(처음 열 때 읽는 중) */
  loaded: boolean;
  /** 영구 저장 허용 여부(null: 모름/미지원) */
  persisted: boolean | null;
  /** 브라우저 저장소를 못 쓰는 경우 안내 */
  warning: string | null;
  busy: boolean;
  status: { kind: 'ok' | 'error' | 'info'; text: string } | null;
}

export interface SaveMenuActions {
  /** 자동 저장과 같은 칸에 지금 진행을 저장 */
  save(): void;
  exportFile(): void;
  openSettings(): void;
  toTitle(): void;
  close(): void;
}

export interface SaveMenuUi {
  render(view: SaveMenuView | null): void;
  /** 위에 다른 창(설정)이 열렸는지 */
  suspend(on: boolean): void;
  badge(text: string, kind?: 'ok' | 'error'): void;
  layout(rect: DOMRect): void;
  destroy(): void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 저장한 실제 시각 */
export function formatSavedAt(t: { savedAt: number }): string {
  return formatRealTime(t.savedAt);
}

function formatRealTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

/**
 * 저장 메뉴 DOM. 상태를 그리고 액션만 호출한다(저장 로직은 saveController).
 * 덮어쓰기·새로 시작은 같은 버튼을 한 번 더 눌러 확정한다(키보드만으로 가능).
 * 조작: ↑↓ 줄 이동, ←→ 줄 안 이동, Enter/Space 선택, Esc/M 닫기.
 */
export function createSaveMenuUi(actions: SaveMenuActions): SaveMenuUi {
  const root = el('div', 'ui-root', document.body);
  const badge = el('div', 'save-badge', root);
  badge.setAttribute('role', 'status');
  badge.hidden = true;

  let veil: HTMLDivElement | null = null;
  let armed: string | null = null;
  let focusKey: string | null = null;
  /** 슬롯이 처음 그려질 때 첫 칸에 포커스를 줬는지 */
  let placed = false;
  let badgeTimer: number | undefined;
  let rectKey = '';

  /** 이동 가능한 버튼들(줄 단위) */
  const grid = (): HTMLButtonElement[][] =>
    veil ? [...veil.querySelectorAll<HTMLElement>('[data-nav-row]')].map((r) => [...r.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]).filter((r) => r.length > 0) : [];

  const button = (parent: HTMLElement, key: string, label: string, onPress: () => void, opts: { disabled?: boolean; confirm?: string } = {}) => {
    const b = el('button', '', parent, armed === key && opts.confirm ? opts.confirm : label);
    b.type = 'button';
    b.dataset.key = key;
    b.disabled = opts.disabled ?? false;
    if (armed === key && opts.confirm) b.classList.add('is-armed');
    b.addEventListener('focus', () => (focusKey = key));
    b.addEventListener('click', () => {
      if (opts.confirm && armed !== key) {
        armed = key;
        b.textContent = opts.confirm;
        b.classList.add('is-armed');
        return;
      }
      armed = null;
      onPress();
    });
    return b;
  };

  const draw = (view: SaveMenuView) => {
    if (!veil) {
      veil = el('div', 'menu-veil', root);
      veil.addEventListener('click', (e) => {
        if (e.target === veil) actions.close();
      });
    }
    veil.replaceChildren();
    const menu = el('div', 'menu', veil);
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-modal', 'true');
    menu.setAttribute('aria-label', '저장 메뉴');

    const head = el('div', 'menu-head', menu);
    head.dataset.navRow = '';
    el('div', 'menu-title', head, `메뉴 · ${view.worldName}`);
    button(head, 'close', '닫기 Esc', actions.close).classList.add('menu-close');

    // 저장 칸은 하나: 자동 저장과 여기 저장이 같은 칸을 덮어쓴다
    const row = el('div', 'menu-row', menu);
    row.dataset.navRow = '';
    const label = el('div', 'menu-slot', row);
    el('span', 'menu-slot-name', label, '저장');
    if (!view.loaded) el('span', 'menu-slot-info is-empty', label, '읽는 중…');
    else if (!view.info) el('span', 'menu-slot-info is-empty', label, '아직 저장 없음');
    else {
      el('span', 'menu-slot-info', label, '저장됨');
      el('span', 'menu-slot-when', label, formatRealTime(view.info.savedAt));
    }
    button(row, 'save', '지금 저장', actions.save).setAttribute('aria-label', '지금 진행 저장(자동 저장과 같은 칸)');
    el('div', 'menu-section', menu, '자동 저장: 하루가 지날 때 · 대화가 끝날 때 · 창을 떠날 때 · 타이틀로 갈 때');

    const acts = el('div', 'menu-actions', menu);
    acts.dataset.navRow = '';
    button(acts, 'settings', '설정', actions.openSettings);
    button(acts, 'export', '월드 내보내기', actions.exportFile).title = '이 월드의 모든 칸을 파일 하나로 받는다(타이틀의 불러오기에서 가져오기)';
    button(acts, 'title', '타이틀로', actions.toTitle).title = '지금 진행을 자동 저장하고 타이틀로 돌아간다';

    const status = el('div', `menu-status${view.status ? ` is-${view.status.kind}` : ''}`, menu, view.busy ? '처리 중…' : (view.status?.text ?? ''));
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const foot = el('div', 'menu-foot', menu);
    el('span', '', foot, `↑↓←→ 이동 · Enter 선택 · Esc/${view.menuKey} 닫기`);
    el(
      'span',
      '',
      foot,
      view.warning ?? (view.persisted ? '영구 저장 허용됨' : '브라우저가 저장소를 지울 수 있어. 가끔 내보내기로 백업해 줘.'),
    );

    // 처음엔 저장 버튼, 다시 그릴 때는 같은 버튼에 포커스
    const first = () => veil!.querySelector<HTMLButtonElement>('[data-nav-row]:not(.menu-head) button:not(:disabled)');
    const same = placed && focusKey ? veil.querySelector<HTMLButtonElement>(`button[data-key="${focusKey}"]:not(:disabled)`) : null;
    placed = true;
    (same ?? first())?.focus();
  };

  const move = (dRow: number, dCol: number) => {
    const rows = grid();
    if (rows.length === 0) return;
    const active = document.activeElement;
    let r = rows.findIndex((row) => row.includes(active as HTMLButtonElement));
    let c = r >= 0 ? rows[r]!.indexOf(active as HTMLButtonElement) : 0;
    if (r < 0) r = 0;
    else if (dRow !== 0) {
      r = (r + dRow + rows.length) % rows.length;
      c = Math.min(c, rows[r]!.length - 1);
    } else c = (c + dCol + rows[r]!.length) % rows[r]!.length;
    rows[r]![c]!.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!veil || veil.inert) return;
    const nav: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const d = nav[e.code];
    if (d) {
      e.preventDefault();
      move(d[0], d[1]);
    } else if (e.code === 'Escape') {
      e.preventDefault();
      actions.close();
    } else if (e.code === 'Tab') {
      // 포커스가 메뉴 밖으로 나가지 않게 순환
      const all = [...veil.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === all.length - 1)) {
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0]?.focus();
      }
    }
  };
  window.addEventListener('keydown', onKey);
  // 다른 곳을 누르면 확정 대기 해제
  const disarm = (e: Event) => {
    const key = (e.target as HTMLElement | null)?.dataset?.key;
    if (armed && key !== armed) {
      armed = null;
      for (const b of veil?.querySelectorAll('.is-armed') ?? []) b.classList.remove('is-armed');
    }
  };
  window.addEventListener('focusin', disarm);

  return {
    suspend(on) {
      // 설정 창이 위에 열려 있는 동안: 메뉴 키·포커스를 받지 않는다. 닫히면 포커스를 되돌린다
      if (!veil) return;
      veil.inert = on;
      if (!on) veil.querySelector<HTMLButtonElement>(`button[data-key="${focusKey ?? 'settings'}"]`)?.focus();
    },
    render(view) {
      if (!view) {
        veil?.remove();
        veil = null;
        armed = null;
        focusKey = null;
        placed = false;
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      draw(view);
    },
    badge(text, kind = 'ok') {
      badge.textContent = text;
      badge.className = `save-badge${kind === 'error' ? ' is-error' : ''}`;
      badge.hidden = false;
      window.clearTimeout(badgeTimer);
      badgeTimer = window.setTimeout(() => {
        badge.classList.add('is-hiding');
        badgeTimer = window.setTimeout(() => (badge.hidden = true), 300);
      }, kind === 'error' ? BADGE_MS * 3 : BADGE_MS);
    },
    layout(rect) {
      const k = `${rect.left},${rect.top},${rect.width},${rect.height}`;
      if (k === rectKey) return;
      rectKey = k;
      Object.assign(root.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      root.style.setProperty('--u', `${rect.width / 640}px`);
    },
    destroy() {
      window.clearTimeout(badgeTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focusin', disarm);
      root.remove();
    },
  };
}
