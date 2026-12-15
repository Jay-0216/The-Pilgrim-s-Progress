// 가방의 "상태" 탭 DOM. 값은 statusView, 여기서는 그리기만(바꾸는 일 없음).
import type { BagTabPanel } from './bag';
import type { StatusView } from './statusView';
import './statusTab.css';

export interface StatusTab extends BagTabPanel {
  render(view: StatusView): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

export function createStatusTab(panel: HTMLElement): StatusTab {
  const root = el('div', 'st', panel);
  root.tabIndex = 0;
  root.setAttribute('aria-label', '상태');
  let lastKey = '';

  const card = (parent: HTMLElement, title: string, cls = '') => {
    const c = el('section', `st-card ${cls}`.trim(), parent);
    el('h3', 'st-card-title', c, title);
    return c;
  };
  const row = (parent: HTMLElement, k: string, v: string, cls = '') => {
    const r = el('div', `st-row ${cls}`.trim(), parent);
    el('span', 'st-k', r, k);
    el('span', 'st-v', r, v);
    return r;
  };

  const draw = (v: StatusView) => {
    root.replaceChildren();

    // ---- 몸: 체력 ----
    const vitals = el('div', 'st-vitals', root);
    const hp = el('div', `st-vital st-hp${v.hp.low ? ' is-low' : ''}`, vitals);
    const hpHead = el('div', 'st-vital-head', hp);
    el('span', 'st-vital-name', hpHead, '체력');
    el('span', 'st-vital-num', hpHead, `${v.hp.now} / ${v.hp.max}`);
    const bar = el('div', 'st-bar', hp);
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', '체력');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(v.hp.max));
    bar.setAttribute('aria-valuenow', String(v.hp.now));
    el('span', 'st-bar-fill', bar).style.transform = `scaleX(${v.hp.ratio})`;

    // ---- 목표 ----
    const goal = el('div', `st-goal${v.goal ? '' : ' is-none'}`, root);
    el('span', 'st-goal-kicker', goal, '지금 목표');
    el('span', 'st-goal-text', goal, v.goal ?? '급한 일은 없어. 주변을 둘러봐도 좋아.');

    const grid = el('div', 'st-grid', root);

    // ---- 장비 ----
    const gear = card(grid, '장비');
    for (const e of v.equipment) row(gear, e.slot, e.name);

    // ---- 기술 ----
    const skills = card(grid, '기술');
    for (const s of v.skills) {
      const r = el('div', `st-skill${s.learned ? '' : ' is-locked'}`, skills);
      const head = el('div', 'st-skill-head', r);
      el('span', 'st-k', head, s.name);
      el('span', `st-v${s.cooling === 0 && s.learned ? ' is-ready' : ''}`, head, s.text);
      if (s.learned) el('span', 'st-skill-cd', r).style.setProperty('--cd', String(s.cooling));
    }

    // ---- 지닌 물건 효과 ----
    const buffs = card(grid, '지닌 물건 효과');
    if (v.buffs.length === 0) el('div', 'st-empty', buffs, '지금은 없어.');
    else for (const b of v.buffs) row(buffs, b.name, b.text);

    // ---- 순례 기록(갈림길) ----
    const rec = card(grid, '순례 기록');
    row(rec, '도감', `${v.codex.open} / ${v.codex.total}`);
    if (v.record.length === 0) el('div', 'st-empty', rec, '아직 갈림길에서 고른 일이 없어.');
    else for (const r of v.record) el('div', 'st-sub', rec, `· ${r}`);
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
    onKey: () => false,
  };
}
