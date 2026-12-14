import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createWorld, step } from '../src/sim/core/step';
import { SaveService } from '../src/save/service';
import { createEnvelope } from '../src/save/format';
import { MemoryStore, type KeyValueStore } from '../src/save/store';
import { LEGACY_SAVE_FORMAT, SAVE_FORMAT } from '../src/save/types';

function setup(store: KeyValueStore = new MemoryStore()) {
  let clock = 1_000;
  let ids = 0;
  const service = new SaveService(store, CONTENT, {
    playerId: 'p1',
    now: () => (clock += 1_000),
    newId: () => `w-${++ids}`,
  });
  return { store, service };
}

const world0 = () => createWorld(1, CONTENT, 'p1');
const talked = () => step(world0(), [{ type: 'move', playerId: 'p1', dx: 1, dy: 0 }], CONTENT);

describe('SaveService 월드', () => {
  it('처음엔 월드를 만들고, 다음엔 같은 월드를 돌려준다', async () => {
    const { service } = setup();
    const a = await service.ensureWorld();
    const b = await service.ensureWorld();
    expect(a).toEqual({ id: 'w-1', name: '월드 1' });
    expect(b).toEqual(a);
  });
  it('월드마다 저장이 따로다', async () => {
    const { service } = setup();
    await service.save({ id: 'w-a', name: 'A' }, world0());
    expect(await service.loadLatest('w-b')).toBeNull();
  });
});

describe('SaveService 저장 칸 하나', () => {
  it('저장하면 그 월드의 한 칸을 덮어쓰고, 불러오기는 그 칸', async () => {
    const { service, store } = setup();
    const world = await service.ensureWorld();
    expect(await service.loadLatest(world.id)).toBeNull();
    await service.save(world, world0());
    await service.save(world, talked());
    const latest = await service.loadLatest(world.id);
    expect(latest?.envelope.state).toEqual(talked());
    expect(latest?.fromBackup).toBe(false);
    // 보이는 칸은 하나, 직전 것은 내부 백업 칸 하나
    const keys = ((await store.getAll('saves')) as { key: string }[]).map((r) => r.key).sort();
    expect(keys).toEqual([`${world.id}/backup`, `${world.id}/main`]);
  });
  it('saveInfo: 마지막 저장 시각(없으면 null)', async () => {
    const { service } = setup();
    const world = await service.ensureWorld();
    expect(await service.saveInfo(world.id)).toBeNull();
    const s = talked();
    await service.save(world, s);
    expect(await service.saveInfo(world.id)).toEqual({ savedAt: expect.any(Number) });
  });
});

describe('SaveService 손상·구버전', () => {
  it('본 칸이 손상되면 쓰기 직전 백업으로 불러온다', async () => {
    const { service, store } = setup();
    const world = await service.ensureWorld();
    await service.save(world, world0());
    await service.save(world, talked());
    const rec = (await store.get('saves', `${world.id}/main`)) as { data: { state: { tick: unknown } } };
    rec.data.state.tick = 'broken';
    await store.put('saves', rec as never);
    const r = await service.loadLatest(world.id);
    expect(r?.fromBackup).toBe(true);
    expect(r?.envelope.state).toEqual(world0());
  });
  it('둘 다 손상이면 null', async () => {
    const { service, store } = setup();
    await store.put('saves', { key: 'w/main', worldId: 'w', slot: 'main', savedAt: 1, data: { nope: 1 } });
    expect(await service.loadLatest('w')).toBeNull();
  });
  it('옛 게임(ai-rpg-save) 기록은 불러오기에서 null — 깨진 게 아니라 legacy_save이고, 원본은 칸에 그대로 남는다', async () => {
    const { service, store } = setup();
    const old = { format: LEGACY_SAVE_FORMAT, savedAt: '2026-12-01T00:00:00.000Z', world: { id: 'w-old', name: '월드 1' }, state: { schemaVersion: 22 } };
    await store.put('saves', { key: 'w-old/main', worldId: 'w-old', slot: 'main', savedAt: 5, data: old });
    expect(await service.loadLatest('w-old')).toBeNull();
    expect(((await store.get('saves', 'w-old/main')) as { data: unknown }).data).toEqual(old);
  });
  it('저장소 쓰기 실패는 SaveError(storage)로 알린다', async () => {
    const failing = new MemoryStore();
    failing.put = async () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const { service } = setup(failing);
    await expect(service.save({ id: 'w', name: 'w' }, world0())).rejects.toMatchObject({
      code: 'storage',
      message: expect.stringMatching(/공간/),
    });
  });
});

describe('예전 6칸 저장 → 칸 하나로', () => {
  const legacy = (worldId: string, slot: string, savedAt: number, data: unknown) => ({ key: `${worldId}/${slot}`, worldId, slot, savedAt, data });
  it('월드마다 가장 최근 저장만 남기고 나머지는 버린다', async () => {
    const store = new MemoryStore();
    const env = (tick: number) => createEnvelope({ id: 'w-a', name: 'A' }, { ...world0(), tick }, new Date(0));
    await store.put('worlds', { key: 'w-a', name: 'A', createdAt: 1, lastPlayedAt: 1 });
    await store.put('saves', legacy('w-a', 'manual-1', 10, env(1)));
    await store.put('saves', legacy('w-a', 'auto-2', 30, env(3)));
    await store.put('saves', legacy('w-a', 'auto-1', 20, env(2)));
    await store.put('saves', legacy('w-b', 'manual-3', 5, createEnvelope({ id: 'w-b', name: 'B' }, world0(), new Date(0))));
    const { service } = setup(store);
    expect((await service.loadLatest('w-a'))?.envelope.state.tick).toBe(3);
    const keys = ((await store.getAll('saves')) as { key: string }[]).map((r) => r.key).sort();
    expect(keys).toEqual(['w-a/main', 'w-b/main']);
    expect(((await store.get('saves', 'w-a/main')) as { savedAt: number }).savedAt).toBe(30);
  });
  it('가장 최근 것이 손상이면 읽을 수 있는 것 중 가장 최근', async () => {
    const store = new MemoryStore();
    await store.put('saves', legacy('w-a', 'manual-1', 10, createEnvelope({ id: 'w-a', name: 'A' }, { ...world0(), tick: 7 }, new Date(0))));
    await store.put('saves', legacy('w-a', 'auto-1', 20, { broken: true }));
    const { service } = setup(store);
    const [card] = await service.listWorlds();
    expect(card!.latest).not.toBeNull();
    expect((await service.loadLatest('w-a'))?.envelope.state.tick).toBe(7);
  });
});

describe('SaveService 가져오기', () => {
  it('현재 버전 파일은 가져오고 백업하지 않는다', async () => {
    const { service, store } = setup();
    const current = createEnvelope({ id: 'w', name: 'w' }, createWorld(1, CONTENT), new Date(0));
    const r = await service.importText(JSON.stringify(current));
    expect(r.ok).toBe(true);
    expect(r.ok && r.fromVersion).toBe(1);
    expect(await store.getAll('backups')).toEqual([]);
  });
  it('잘못된 파일은 저장소를 건드리지 않는다', async () => {
    const { service, store } = setup();
    const r = await service.importText(`{"format":"${SAVE_FORMAT}","state":{"schemaVersion":1}}`);
    expect(r.ok).toBe(false);
    expect(await store.getAll('saves')).toEqual([]);
    expect(await store.getAll('backups')).toEqual([]);
  });
  it('옛 게임 저장 파일은 legacy_save로 거부하고 저장소는 그대로', async () => {
    const { service, store } = setup();
    const r = await service.importText(`{"format":"${LEGACY_SAVE_FORMAT}","state":{"schemaVersion":22}}`);
    expect(r).toMatchObject({ ok: false, code: 'legacy_save' });
    expect(await store.getAll('saves')).toEqual([]);
    expect(await store.getAll('backups')).toEqual([]);
  });
});
