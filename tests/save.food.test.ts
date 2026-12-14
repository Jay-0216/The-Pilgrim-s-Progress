// 저장 v6 → v7: 전투 음식 칸(combat.players[*].food)을 가방으로 옮긴다
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createEnvelope, parseSaveData, parseSaveText } from '../src/save/format';
import { validateWorldState } from '../src/save/validate';
import { createWorld, step } from '../src/sim/core/step';
import { SAVE_FORMAT } from '../src/save/types';
import v1BaseRaw from './fixtures/save-v1-base.json';

// 옛 v1 봉투 머리(저장 시각·월드)만 쓰고 표지는 지금 형식으로
const v1Base = { ...v1BaseRaw, format: SAVE_FORMAT };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const parse = (raw: unknown) => parseSaveData(raw, CONTENT, 'p1');



describe('검증·맞추기', () => {
  it('빠른 음식 지정 후 저장 → 불러오기 왕복이 같다', () => {
    let s = createWorld(1, CONTENT);
    s = step(s, [{ type: 'set_quick_food', playerId: 'p1', itemId: 'rice_ball' }], CONTENT);
    expect(validateWorldState(s)).toEqual([]);
    const r = parseSaveText(JSON.stringify(createEnvelope({ id: 'w', name: '월드' }, s, new Date())), CONTENT, 'p1');
    expect(r.ok && r.envelope.state.inventories).toEqual(s.inventories);
  });
  it('전투 상태에 food가 남아 있거나 quickFood가 문자열이 아니면 거부', () => {
    const a = clone(createWorld(1, CONTENT)) as any;
    a.combat.players.p1.food = { id: 'rice_ball', count: 1 };
    expect(validateWorldState(a).join('\n')).toMatch(/combat\.players\.p1\.food/);
    const b = clone(createWorld(1, CONTENT)) as any;
    b.inventories.p1.quickFood = 3;
    expect(validateWorldState(b).join('\n')).toMatch(/inventories\.p1\.quickFood/);
  });
  it('지금 콘텐츠에 없거나 음식이 아닌 빠른 음식은 해제하고 알린다', () => {
    const s = clone(createWorld(1, CONTENT)) as any;
    s.inventories.p1.quickFood = 'old_snack';
    const r = parse({ ...clone(v1Base), state: s });
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state.inventories.p1!.quickFood).toBeUndefined();
    expect(r.notes.join()).toMatch(/old_snack/);
  });
});
