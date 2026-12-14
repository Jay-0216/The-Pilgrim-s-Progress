import type { Area, MonsterDef, PatternDef } from '../systems/combatTypes';

function areaErrors(a: Area | undefined, where: string): string[] {
  if (!a) return [`${where}: 영역 없음`];
  const pos = (v: number, name: string) => (Number.isFinite(v) && v > 0 ? [] : [`${where}: ${name}는 양수`]);
  if (a.shape === 'circle') return [...pos(a.radius, 'radius'), ...(a.forward >= 0 ? [] : [`${where}: forward는 0 이상`])];
  if (a.shape === 'line') return [...pos(a.length, 'length'), ...pos(a.width, 'width')];
  if (a.shape === 'cone') return [...pos(a.radius, 'radius'), ...(a.angle > 0 && a.angle <= 360 ? [] : [`${where}: angle 범위`])];
  if (a.shape === 'fan')
    return [
      ...pos(a.length, 'length'), ...pos(a.width, 'width'),
      ...(Number.isInteger(a.count) && a.count >= 1 && a.count <= 9 ? [] : [`${where}: count는 1~9`]),
      ...(a.spread >= 0 && a.spread <= 180 ? [] : [`${where}: spread는 0~180`]),
    ];
  return [`${where}: 모르는 모양`];
}

function patternErrors(p: PatternDef, where: string): string[] {
  const errors: string[] = [];
  if (p.steps.length === 0) errors.push(`${where}: 단계 없음`);
  if (!(p.minRange >= 0 && p.maxRange >= p.minRange)) errors.push(`${where}: 사거리 범위`);
  if (!Number.isInteger(p.cooldown) || p.cooldown < 0) errors.push(`${where}: 쿨타임`);
  p.steps.forEach((s, i) => {
    const at = `${where}.steps[${i}]`;
    if (!Number.isInteger(s.ticks) || s.ticks <= 0) errors.push(`${at}: ticks는 양의 정수`);
    if (s.kind === 'telegraph') errors.push(...areaErrors(s.area, at));
    if (s.decoys !== undefined && !(Number.isInteger(s.decoys) && s.decoys >= 1 && s.decoys <= 4)) errors.push(`${at}: decoys는 1~4`);
    if (s.warp !== undefined && s.warp !== 'target') errors.push(`${at}: warp는 target만`);
    // 숨은 채로 때리면 피할 수 없다: 공격 단계는 드러나 있어야 한다
    if (s.kind === 'attack' && s.vanish) errors.push(`${at}: 숨은 채 공격 금지`);
    if (s.kind === 'attack') {
      errors.push(...areaErrors(s.hitbox, at));
      // 예고 없는 공격 금지: 공격 바로 앞 단계는 예고 또는 이어지는 공격이어야 한다
      const prev = p.steps[i - 1];
      if (!prev || prev.kind === 'recover') errors.push(`${at}: 공격 앞에 예고가 없음`);
      if (!(typeof s.damage === 'number' && s.damage >= 0)) errors.push(`${at}: damage`);
    }
  });
  return errors;
}

/** 몬스터 데이터 검증(콘텐츠 테스트에서 사용). 오류 목록, 비면 통과 */
export function validateMonsterDef(def: MonsterDef): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(`${def.id}: ${m}`);
  if (!(def.maxHp > 0)) err('maxHp');
  if (!(def.radius > 0 && def.radius < 1)) err('radius는 0~1');
  if (!(def.weight >= 0 && def.weight <= 1)) err('weight는 0~1');
  if (!['walk', 'orbit', 'flee'].includes(def.movement)) err('movement는 walk·orbit·flee');
  if (def.movement === 'orbit' && !(def.orbitRadius && def.orbitRadius > 0)) err('orbit에는 orbitRadius 필요');
  if (def.phases.length === 0) err('페이즈 없음');
  if (def.phases[0] && def.phases[0].hpBelow !== 1) err('첫 페이즈 hpBelow는 1');
  def.phases.forEach((ph, i) => {
    if (i > 0 && !(ph.hpBelow < def.phases[i - 1]!.hpBelow)) err(`phases[${i}]: hpBelow는 내림차순`);
    if (ph.patterns.length === 0) err(`phases[${i}]: 패턴 없음`);
    const ids = new Set<string>();
    for (const p of ph.patterns) {
      if (ids.has(p.id)) err(`phases[${i}]: 패턴 id 중복 ${p.id}`);
      ids.add(p.id);
      errors.push(...patternErrors(p, `${def.id}.phases[${i}].${p.id}`));
    }
    if (ph.enter) errors.push(...patternErrors(ph.enter, `${def.id}.phases[${i}].enter`));
  });
  return errors;
}
