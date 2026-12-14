import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import { SCHEMA_VERSION, type WorldState } from '../src/sim/core/types';
import { createEnvelope, parseSaveData, parseSaveText } from '../src/save/format';
import { validateWorldState } from '../src/save/validate';
import { BAG_CAPACITY, MAX_STACK } from '../src/sim/systems/inventory';
import { SAVE_FORMAT } from '../src/save/types';
import v1BaseRaw from './fixtures/save-v1-base.json';

// 옛 v1 봉투 머리(저장 시각·월드)만 쓰고 표지는 지금 형식으로
const v1Base = { ...v1BaseRaw, format: SAVE_FORMAT };

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const parse = (raw: unknown) => parseSaveData(raw, CONTENT, 'p1');
const current = () => clone(createWorld(1, CONTENT)) as unknown as Record<string, any>;
const envelopeOf = (state: unknown) => ({ ...clone(v1Base), state });


describe('가방 검증', () => {
  it('먹고 얻은 뒤의 상태도 저장 → 불러오기 왕복이 같다', () => {
    let s = createWorld(3, CONTENT);
    s = { ...s, combat: { ...s.combat, players: { p1: { ...s.combat.players.p1!, hp: 50 } } } };
    s = step(s, [{ type: 'use_item', playerId: 'p1', itemId: 'bread' }, { type: 'gain_item', playerId: 'p1', itemId: 'branch', count: 1 }], CONTENT);
    expect(validateWorldState(s)).toEqual([]);
    const text = JSON.stringify(createEnvelope({ id: 'w', name: '월드' }, s, new Date()));
    const r = parseSaveText(text, CONTENT, 'p1');
    expect(r.ok && r.envelope.state.inventories).toEqual(s.inventories);
  });
  it('잘못된 개수·중복·칸 초과는 경로와 함께 거부', () => {
    const cases: [(s: Record<string, any>) => void, RegExp][] = [
      [(s) => (s.inventories.p1.items[0].count = 0), /items\[0\]\.count/],
      [(s) => (s.inventories.p1.items[0].count = MAX_STACK + 1), /items\[0\]\.count/],
      [(s) => s.inventories.p1.items.push({ id: 'bread', count: 1 }), /중복/],
      [(s) => (s.inventories.p1.items = Array.from({ length: BAG_CAPACITY + 1 }, (_, i) => ({ id: `i${i}`, count: 1 }))), /칸/],
      [(s) => delete s.inventories, /inventories/],
    ];
    for (const [mutate, pattern] of cases) {
      const s = current();
      mutate(s);
      expect(validateWorldState(s).join('\n')).toMatch(pattern);
    }
  });
});

describe('가방을 콘텐츠와 맞추기', () => {
  it('지금 콘텐츠에 없는 아이템은 빼고 알린다', () => {
    const s = current();
    s.schemaVersion = SCHEMA_VERSION;
    s.inventories.p1.items.push({ id: 'old_relic', count: 2 });
    const r = parse(envelopeOf(s));
    if (!r.ok) throw new Error(r.message);
    expect(r.envelope.state.inventories.p1!.items.map((i) => i.id)).toEqual(['bread']);
    expect(r.notes.join()).toMatch(/old_relic/);
  });
  it('가방이 없는 플레이어에게는 빈 가방을 준다', () => {
    const s = current();
    delete s.inventories.p1;
    const r = parse(envelopeOf(s));
    if (!r.ok) throw new Error(r.message);
    expect((r.envelope.state as WorldState).inventories.p1).toEqual({ items: [] });
  });
});
