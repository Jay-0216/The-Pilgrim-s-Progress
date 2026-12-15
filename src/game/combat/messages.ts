// 전투 이벤트 → 안내 문구(토스트). 없으면 null.
import type { CombatEvent } from '../../sim/systems/combatTypes';
import type { ItemDef } from '../../sim/content/types';
import { keyLabel } from './input';

/** items: 아이템 이름표(잃은 음식 이름). 없으면 id로 적는다 */
export function combatMessage(e: CombatEvent, playerId: string, dev: boolean, items: Record<string, ItemDef> = {}): string | null {
  if ('playerId' in e && e.playerId !== playerId) return null;
  switch (e.type) {
    case 'denied':
      if (e.reason === 'locked') return dev ? '아직 배우지 않은 기술이야 (개발용: F2로 해금)' : '아직 배우지 않은 기술이야';
      if (e.reason === 'no_food') return '먹을 게 없어';
      if (e.reason === 'full_hp') return '배가 불러서 더는 못 먹겠어';
      if (e.reason === 'burden') return '등의 짐이 무거워 구를 수 없어';
      if (e.reason === 'life_mode') return `지금은 생활 중이야. 싸우려면 전투하기 [${keyLabel('stance')}]`;
      return null; // 쿨타임은 HUD 게이지로 보인다
    case 'down':
      return '눈앞이 캄캄해진다…';
    case 'loot': {
      // 작은 싸움은 머리 위 표시로 충분하다. 습격·보스는 말풍선에 가릴 수 있어 아래쪽 알림으로도 남긴다
      if (!e.clear && !e.boss) return null;
      const got = e.items.map((l) => `${items[l.id]?.name ?? l.id} ×${l.count}`).join(', ');
      return `${e.clear ? '습격을 막았다!' : '큰 싸움 승리!'} +${e.nip}닢${got ? ` · ${got}` : ''}`;
    }
    case 'retry':
      return e.tries === 1 ? '…아직이야. 한 번 더! (가방은 싸우기 전 그대로)' : `다시 일어섰다! (${e.tries}번째 도전)`;
    case 'wake': {
      const names = e.lost.map((l) => `${items[l.id]?.name ?? l.id} ${l.count}개`).join(', ');
      const lost = names ? ` (${names}를 잃었다)` : '';
      return `…정신이 든다. 누군가 여기까지 데려다준 모양이야${lost}`;
    }
    default:
      return null;
  }
}
