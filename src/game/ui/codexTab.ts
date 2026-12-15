// 가방 "도감" 탭 DOM. 값은 codexView, 여기서는 그리기만.
import type { BagTabPanel } from './bag';
import type { CodexView } from './codexView';
import './codexTab.css';

export interface CodexTab extends BagTabPanel {
  render(view: CodexView): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

export function createCodexTab(panel: HTMLElement): CodexTab {
  const root = el('div', 'cx', panel);
  root.tabIndex = 0;
  root.setAttribute('aria-label', '도감');
  let lastKey = '';

  const draw = (v: CodexView) => {
    root.replaceChildren();
    const head = el('div', 'cx-head', root);
    el('span', 'cx-title', head, '순례 도감');
    el('span', 'cx-count', head, `${v.open} / ${v.total}${v.complete ? ' · 다 모았어!' : ''}`);
    for (const g of v.groups) {
      const sec = el('section', 'cx-group', root);
      el('h3', 'cx-group-title', sec, g.label);
      for (const it of g.items) {
        const row = el('div', `cx-item${it.open ? '' : ' is-locked'}${it.hidden ? ' is-secret' : ''}`, sec);
        el('div', 'cx-name', row, it.name);
        el('div', 'cx-text', row, it.text);
      }
    }
  };

  return {
    render(v) {
      const key = JSON.stringify(v);
      if (key === lastKey) return;
      lastKey = key;
      draw(v);
    },
    show() {},
    focusTarget: () => root,
    onKey: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        root.scrollBy({ top: e.key === 'ArrowDown' ? 60 : -60 });
        return true;
      }
      return false;
    },
  };
}
