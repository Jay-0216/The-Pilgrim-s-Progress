// 가방 "상태" 탭이 그릴 값(순수 함수, tests/statusView.test.ts). 화면에 HUD가 없으니 몸·목표·장비·기술은 여기서 본다.
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { COUNTER, DASH, ROLL } from '../../sim/systems/combatData';
import { TICKS_PER_SECOND } from '../../sim/systems/time';

export interface SkillView {
  id: 'roll' | 'dash' | 'counter';
  name: string;
  /** 아직 못 배웠으면 false(이름은 가린다) */
  learned: boolean;
  /** 남은 쿨타임 비율 0(준비됨)~1 */
  cooling: number;
  /** "준비됨" · "1.2초" · "아직 배우지 않았어" */
  text: string;
}

export interface EquipView {
  slot: string;
  name: string;
}

export interface StatusView {
  hp: { now: number; max: number; ratio: number; low: boolean };
  /** 지금 할 일. 지역별 목표는 2단계 이후에 넣는다 */
  goal: string | null;
  equipment: EquipView[];
  skills: SkillView[];
  /** 먹은 음식 효과(버프). 버프 시스템이 생기기 전에는 늘 빈 배열 — 자리만 있다 */
  buffs: { id: string; name: string; text: string }[];
}

export function statusView(state: WorldState, _content: GameContent, playerId: string): StatusView {
  const pc = state.combat.players[playerId];
  const hp = pc ? { now: Math.max(0, Math.ceil(pc.hp)), max: pc.maxHp, ratio: pc.maxHp > 0 ? Math.max(0, Math.min(1, pc.hp / pc.maxHp)) : 0 } : { now: 0, max: 0, ratio: 0 };

  // 장비 체계(궁전의 갑옷 등)는 뒤 단계. 지금은 기본 검만
  const equipment: EquipView[] = [{ slot: '무기', name: '검' }];

  const cd = (ticks: number, total: number): { cooling: number; text: string } =>
    ticks > 0 ? { cooling: Math.min(1, ticks / total), text: `${(ticks / TICKS_PER_SECOND).toFixed(1)}초` } : { cooling: 0, text: '준비됨' };
  const raw: SkillView[] = [
    { id: 'roll', name: '구르기', learned: true, ...cd(pc?.cooldowns.roll ?? 0, ROLL.cooldown) },
    { id: 'dash', name: '돌진 베기', learned: !!pc?.unlocked.dash, ...cd(pc?.cooldowns.dash ?? 0, DASH.cooldown) },
    { id: 'counter', name: '반격', learned: !!pc?.unlocked.counter, ...cd(pc?.cooldowns.counter ?? 0, COUNTER.cooldown) },
  ];
  const skills = raw.map((s) => (s.learned ? s : { ...s, name: '???', cooling: 0, text: '아직 배우지 않았어' }));

  return {
    hp: { ...hp, low: hp.ratio < 0.3 },
    goal: null,
    equipment,
    skills,
    buffs: [],
  };
}
