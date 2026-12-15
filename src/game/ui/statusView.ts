// 가방 "상태" 탭이 그릴 값(순수 함수, tests/statusView.test.ts). 화면에 HUD가 없으니 몸·목표·장비·기술은 여기서 본다.
import type { GameContent } from '../../sim/content/types';
import type { WorldState } from '../../sim/core/types';
import { COUNTER, DASH, ROLL } from '../../sim/systems/combatData';
import { TICKS_PER_SECOND } from '../../sim/systems/time';
import { relicsOf } from '../../sim/systems/relics';
import { stageIndex } from '../../sim/story/condition';
import { choiceRecord, codexProgress } from '../../sim/story/endings';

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
  /** 지닌 물건 효과(짐·갑옷). 버프 칸을 이 용도로 쓴다 */
  buffs: { id: string; name: string; text: string }[];
  /** 지금까지 고른 갈림길 */
  record: string[];
  /** 도감 진행 */
  codex: { open: number; total: number };
}

/** 지금 단계의 목표(없으면 앞 단계 목표를 이어 쓴다) */
export function currentGoal(state: WorldState, content: GameContent): string | null {
  const story = content.story;
  if (!story?.goals) return null;
  for (let i = stageIndex(content, state.story.stage); i >= 0; i--) {
    const g = story.goals[story.stages[i]!];
    if (g) return g;
  }
  return null;
}

export function statusView(state: WorldState, content: GameContent, playerId: string): StatusView {
  const pc = state.combat.players[playerId];
  const hp = pc ? { now: Math.max(0, Math.ceil(pc.hp)), max: pc.maxHp, ratio: pc.maxHp > 0 ? Math.max(0, Math.min(1, pc.hp / pc.maxHp)) : 0 } : { now: 0, max: 0, ratio: 0 };

  // 장비는 원작 물건뿐: 검(처음부터), 갑옷(아름다운 궁전), 짐(등)
  const inv = state.inventories[playerId];
  const has = (id: string) => inv?.items.some((i) => i.id === id) ?? false;
  const relics = relicsOf(inv, content);
  const equipment: EquipView[] = [
    { slot: '무기', name: has('armor') ? '말씀의 검' : '낡은 검' },
    { slot: '몸', name: has('armor') ? '전신갑주' : '순례자 옷' },
    ...(has('burden') ? [{ slot: '등', name: '짐' }] : []),
  ];

  const cd = (ticks: number, total: number): { cooling: number; text: string } =>
    ticks > 0 ? { cooling: Math.min(1, ticks / total), text: `${(ticks / TICKS_PER_SECOND).toFixed(1)}초` } : { cooling: 0, text: '준비됨' };
  const raw: SkillView[] = [
    relics.noRoll
      ? { id: 'roll', name: '구르기', learned: true, cooling: 1, text: '짐 때문에 못 함' }
      : { id: 'roll', name: '구르기', learned: true, ...cd(pc?.cooldowns.roll ?? 0, ROLL.cooldown) },
    { id: 'dash', name: '돌진 베기', learned: !!pc?.unlocked.dash, ...cd(pc?.cooldowns.dash ?? 0, DASH.cooldown) },
    { id: 'counter', name: '반격', learned: !!pc?.unlocked.counter, ...cd(pc?.cooldowns.counter ?? 0, COUNTER.cooldown) },
  ];
  const skills = raw.map((s) => (s.learned ? s : { ...s, name: '???', cooling: 0, text: '아직 배우지 않았어' }));

  return {
    hp: { ...hp, low: hp.ratio < 0.3 },
    goal: currentGoal(state, content),
    equipment,
    skills,
    buffs: [
      ...(relics.speed !== 1 ? [{ id: 'speed', name: '걸음', text: `${Math.round(relics.speed * 100)}%` }] : []),
      ...(relics.noRun ? [{ id: 'run', name: '달리기', text: '못 함' }] : []),
      ...(relics.damageTaken !== 1 ? [{ id: 'guard', name: '받는 피해', text: `${Math.round(relics.damageTaken * 100)}%` }] : []),
      ...(relics.attack !== 1 ? [{ id: 'attack', name: '주는 피해', text: `${Math.round(relics.attack * 100)}%` }] : []),
    ],
    record: choiceRecord(state.story, content),
    codex: (({ open, total }) => ({ open, total }))(codexProgress(state.story, content)),
  };
}
