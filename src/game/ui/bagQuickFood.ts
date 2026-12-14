// 가방 화면의 빠른 음식(H) 띠와 먹기 거절 안내. 가방 본체(bag.ts)는 여기 함수만 부른다.
import type { BagEatBlock } from '../../sim/systems/food';
import { quickFoodHint, type QuickFoodView } from './quickFoodView';
import './bagQuickFood.css';

import { keyName } from '../settings/runtime';

/** 가방에서 먹지 못하는 이유 → 안내 문구 */
export function eatBlockMessage(block: BagEatBlock): string {
  if (block === 'full_hp') return '배가 불러서 더는 못 먹겠어.';
  if (block === 'in_combat') return `싸우는 중엔 가방에서 못 먹어. 가방을 닫고 ${keyName('eat')}로 먹어.`;
  return '지금은 먹을 수 없어.';
}

export interface QuickFoodBar {
  draw(v: QuickFoodView): void;
}

/** 격자 아래 띠: "H 빠른 음식 [아이콘] 감자 ×5 · 안내" */
export function createQuickFoodBar(parent: HTMLElement): QuickFoodBar {
  const bar = document.createElement('div');
  bar.className = 'bag-quick';
  bar.setAttribute('role', 'status');
  const key = document.createElement('kbd');
  key.className = 'bag-quick-key';
  key.textContent = keyName('eat');
  const label = document.createElement('span');
  label.className = 'bag-quick-label';
  label.textContent = '빠른 음식';
  const icon = document.createElement('img');
  icon.className = 'bag-quick-icon';
  icon.alt = '';
  const name = document.createElement('span');
  name.className = 'bag-quick-name';
  const hint = document.createElement('span');
  hint.className = 'bag-quick-hint';
  bar.append(key, label, icon, name, hint);
  parent.appendChild(bar);

  let last = '';
  return {
    draw(v) {
      const eatKey = keyName('eat');
      if (key.textContent !== eatKey) key.textContent = eatKey;
      const k = JSON.stringify(v);
      if (k === last) return;
      last = k;
      bar.classList.toggle('is-none', !v.next);
      bar.classList.toggle('is-set', v.designated !== null && !v.fallback);
      icon.hidden = !v.next;
      if (v.next && icon.getAttribute('src') !== v.next.icon) icon.src = v.next.icon;
      name.textContent = v.next ? `${v.next.name} ×${v.next.count}` : '';
      hint.textContent = quickFoodHint(v);
      bar.setAttribute('aria-label', `빠른 음식: ${v.next ? `${v.next.name} ${v.next.count}개` : '없음'}, ${quickFoodHint(v)}`);
    },
  };
}
