import { describe, expect, it } from 'vitest';
import { CONTENT } from '../src/content';
import { createWorld } from '../src/sim/core/step';
import { SaveService } from '../src/save/service';
import { createEnvelope } from '../src/save/format';
import { MemoryStore } from '../src/save/store';
import { LEGACY_SAVE_FORMAT, LEGACY_WORLD_FORMAT, SaveError, WORLD_FORMAT } from '../src/save/types';

function setup(store = new MemoryStore()) {
  let clock = 1_000;
  let ids = 0;
  const service = new SaveService(store, CONTENT, {
    playerId: 'p1',
    now: () => (clock += 1_000),
    newId: () => `w-${++ids}`,
  });
  return { store, service };
}

const state = () => createWorld(1, CONTENT, 'p1');

describe('월드 목록', () => {
  it('빈 저장소면 빈 목록', async () => {
    const { service } = setup();
    expect(await service.listWorlds()).toEqual([]);
  });

  it('여러 월드를 만들고 최근 플레이 순으로 보여 준다', async () => {
    const { service } = setup();
    const a = await service.createWorld();
    const b = await service.createWorld();
    expect(a.name).toBe('월드 1');
    expect(b.name).toBe('월드 2');
    await service.save(a, state());
    const list = await service.listWorlds();
    expect(list.map((w) => w.id)).toEqual([a.id, b.id]);
    expect(list[0]!.latest).toMatchObject({ stage: state().story.stage });
    expect(list[1]!.latest).toBeNull();
  });

  it('카드 정보: 주인공 이름·스토리 단계', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    let s = state();
    s = { ...s, story: { ...s.story, heroName: '하루' } };
    await service.save(w, s);
    const [card] = await service.listWorlds();
    expect(card!.latest!.heroName).toBe('하루');
    expect(card!.latest!.stage).toBe(s.story.stage);
  });

  it('새 이름은 비어 있는 가장 작은 번호', async () => {
    const { service } = setup();
    const a = await service.createWorld();
    await service.createWorld();
    await service.deleteWorld(a.id);
    expect((await service.createWorld()).name).toBe('월드 1');
  });

  it('touchWorld로 이어하기 대상이 바뀐다', async () => {
    const { service } = setup();
    const a = await service.createWorld();
    const b = await service.createWorld();
    await service.touchWorld(a.id);
    expect((await service.listWorlds())[0]!.id).toBe(a.id);
    expect(b.id).not.toBe(a.id);
  });
});

describe('월드 이름 바꾸기·삭제', () => {
  it('이름을 다듬어 바꾸고, 저장해도 바뀐 이름이 유지된다', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    const renamed = await service.renameWorld(w.id, '  바닷가 마을  ');
    expect(renamed.name).toBe('바닷가 마을');
    // 게임이 옛 이름을 들고 저장해도 저장소의 이름이 이긴다
    await service.save(w, state());
    expect((await service.listWorlds())[0]!.name).toBe('바닷가 마을');
  });

  it('빈 이름·너무 긴 이름은 거절', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    await expect(service.renameWorld(w.id, '   ')).rejects.toBeInstanceOf(SaveError);
    await expect(service.renameWorld(w.id, 'ㄱ'.repeat(21))).rejects.toBeInstanceOf(SaveError);
  });

  it('삭제하면 그 월드의 칸도 모두 지운다(다른 월드는 그대로)', async () => {
    const { service, store } = setup();
    const a = await service.createWorld();
    const b = await service.createWorld();
    await service.save(a, state());
    await service.save(a, state());
    await service.save(b, state());
    await service.deleteWorld(a.id);
    expect((await service.listWorlds()).map((w) => w.id)).toEqual([b.id]);
    const saves = (await store.getAll('saves')) as { worldId: string }[];
    expect(saves.every((s) => s.worldId === b.id)).toBe(true);
  });
});

describe('플레이 시간', () => {
  it('더한 만큼 쌓이고 저장해도 사라지지 않는다', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    await service.addPlayTime(w.id, 60_000);
    await service.save(w, state());
    await service.addPlayTime(w.id, 30_000);
    expect((await service.listWorlds())[0]!.playMs).toBe(90_000);
  });
  it('음수·NaN은 무시', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    await service.addPlayTime(w.id, -5);
    await service.addPlayTime(w.id, Number.NaN);
    expect((await service.listWorlds())[0]!.playMs).toBe(0);
  });
});

describe('예전 레코드(월드 레코드·칸 이름) 맞추기', () => {
  it('이전 버전이 쓴 월드 레코드(플레이 시간 없음)는 첫 월드로 보인다', async () => {
    const store = new MemoryStore();
    // 이전 SaveService가 남긴 모양 그대로
    await store.put('worlds', { key: 'w-old', name: '월드 1', createdAt: 10, lastPlayedAt: 20 });
    const env = createEnvelope({ id: 'w-old', name: '월드 1' }, state(), new Date(20));
    await store.put('saves', { key: 'w-old/auto-1', worldId: 'w-old', slot: 'auto-1', savedAt: 20, data: env });
    const { service } = setup(store);
    const list = await service.listWorlds();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'w-old', name: '월드 1', playMs: 0, createdAt: 10 });
    // 이어하기 = 가장 최근 월드의 가장 최근 저장
    expect((await service.loadLatest('w-old'))?.envelope.state.tick).toBe(0);
  });

  it('월드 레코드가 없는 저장은 그 월드를 되살린다', async () => {
    const store = new MemoryStore();
    const env = createEnvelope({ id: 'w-lost', name: '옛 마을' }, state(), new Date(50));
    await store.put('saves', { key: 'w-lost/manual-2', worldId: 'w-lost', slot: 'manual-2', savedAt: 50, data: env });
    const { service } = setup(store);
    const list = await service.listWorlds();
    expect(list.map((w) => [w.id, w.name])).toEqual([['w-lost', '옛 마을']]);
    // 되살린 레코드는 저장소에 남는다
    expect(await store.get('worlds', 'w-lost')).toMatchObject({ name: '옛 마을', playMs: 0 });
  });

  it('손상된 저장만 있는 월드는 corrupt로 표시', async () => {
    const store = new MemoryStore();
    await store.put('worlds', { key: 'w-x', name: 'X', createdAt: 1, lastPlayedAt: 1 });
    await store.put('saves', { key: 'w-x/manual-1', worldId: 'w-x', slot: 'manual-1', savedAt: 1, data: { nope: true } });
    const { service } = setup(store);
    const [w] = await service.listWorlds();
    expect(w).toMatchObject({ latest: null, corrupt: true });
  });
});

describe('월드 내보내기·가져오기', () => {
  it('내보낸 월드를 가져오면 새 월드로 저장까지 그대로 생긴다', async () => {
    const { service } = setup();
    const w = await service.createWorld();
    await service.renameWorld(w.id, '순례 1');
    const s = state();
    await service.save(w, state());
    await service.save(w, { ...s, story: { ...s.story, heroName: '하루' } });
    await service.addPlayTime(w.id, 1234);
    const text = await service.exportWorld(w.id);
    expect(JSON.parse(text)).toMatchObject({ format: WORLD_FORMAT, version: 2 });

    const r = await service.importWorld(text);
    expect(r.world.id).not.toBe(w.id);
    expect(r.world.name).toBe('순례 1 (가져옴)');
    const card = (await service.listWorlds()).find((x) => x.id === r.world.id)!;
    expect(card.playMs).toBe(1234);
    expect(card.latest!.heroName).toBe('하루');
  });

  it('예전 6칸 월드 파일(v1)은 가장 최근의 읽을 수 있는 칸만 가져온다', async () => {
    const { service } = setup();
    const env = (tick: number) => createEnvelope({ id: 'a', name: 'A' }, { ...state(), tick }, new Date(5));
    const bundle = { format: WORLD_FORMAT, version: 1, world: { name: 'A' }, saves: [{ slot: 'manual-1', savedAt: 1, data: env(1) }, { slot: 'auto-1', savedAt: 9, data: { broken: 1 } }, { slot: 'auto-2', savedAt: 5, data: env(5) }] };
    const r = await service.importWorld(JSON.stringify(bundle));
    expect((await service.loadLatest(r.world.id))?.envelope.state.tick).toBe(5);
  });

  it('한 칸짜리 저장 파일(예전 내보내기)도 새 월드로 가져온다', async () => {
    const { service } = setup();
    const env = createEnvelope({ id: 'w-file', name: '파일 월드' }, state(), new Date(5));
    const r = await service.importWorld(JSON.stringify(env));
    expect(r.world.name).toBe('파일 월드');
    expect(await service.loadLatest(r.world.id)).not.toBeNull();
  });

  it('JSON이 아니거나 읽을 저장이 없으면 오류(저장소는 그대로)', async () => {
    const { service } = setup();
    await expect(service.importWorld('nope')).rejects.toMatchObject({ code: 'not_json' });
    await expect(service.importWorld(JSON.stringify({ format: WORLD_FORMAT, version: 2, world: { name: 'x' }, save: { savedAt: 1, data: {} } }))).rejects.toBeInstanceOf(SaveError);
    await expect(service.importWorld(JSON.stringify({ hello: 1 }))).rejects.toMatchObject({ code: 'not_save' });
    expect(await service.listWorlds()).toEqual([]);
  });
});

describe('옛 게임(ai-rpg) 저장 = "옛 버전 저장" 카드', () => {
  const oldEnv = { format: LEGACY_SAVE_FORMAT, savedAt: '2026-12-01T00:00:00.000Z', world: { id: 'w-old', name: '옛 마을' }, state: { schemaVersion: 22 } };

  it('월드 레코드가 있는 옛 저장은 손상이 아니라 legacy:true, 이어하기용 저장은 없다', async () => {
    const store = new MemoryStore();
    await store.put('worlds', { key: 'w-old', name: '옛 마을', createdAt: 1, lastPlayedAt: 1, playMs: 0 });
    await store.put('saves', { key: 'w-old/main', worldId: 'w-old', slot: 'main', savedAt: 9, data: oldEnv });
    const { service } = setup(store);
    const [w] = await service.listWorlds();
    expect(w).toMatchObject({ id: 'w-old', latest: null, corrupt: false, legacy: true });
    expect(await service.loadLatest('w-old')).toBeNull();
  });
  it('월드 레코드 없이 남은 옛 저장을 되살려도 legacy 카드(손상 아님)', async () => {
    const store = new MemoryStore();
    await store.put('saves', { key: 'w-old/main', worldId: 'w-old', slot: 'main', savedAt: 9, data: oldEnv });
    const { service } = setup(store);
    const [w] = await service.listWorlds();
    expect(w).toMatchObject({ name: '옛 마을', corrupt: false, legacy: true });
  });
  it('지우지 않는다: 목록을 봐도 저장 원본이 그대로, 내보내기는 된다', async () => {
    const store = new MemoryStore();
    await store.put('worlds', { key: 'w-old', name: '옛 마을', createdAt: 1, lastPlayedAt: 1, playMs: 0 });
    await store.put('saves', { key: 'w-old/main', worldId: 'w-old', slot: 'main', savedAt: 9, data: oldEnv });
    const { service } = setup(store);
    await service.listWorlds();
    expect(((await store.get('saves', 'w-old/main')) as { data: unknown }).data).toEqual(oldEnv);
    const text = await service.exportWorld('w-old');
    expect(JSON.parse(text).save.data).toEqual(oldEnv);
  });
  it('옛 월드 파일·옛 저장 파일 가져오기는 legacy_save 오류(저장소는 그대로)', async () => {
    const { service } = setup();
    await expect(service.importWorld(JSON.stringify({ format: LEGACY_WORLD_FORMAT, version: 2, world: { name: 'x' }, save: { savedAt: 1, data: oldEnv } }))).rejects.toMatchObject({ code: 'legacy_save' });
    await expect(service.importWorld(JSON.stringify(oldEnv))).rejects.toMatchObject({ code: 'legacy_save' });
    // 새 형식 월드 파일 안에 옛 저장이 들어 있어도 같다
    await expect(service.importWorld(JSON.stringify({ format: 'our-village-world', version: 2, world: { name: 'x' }, save: { savedAt: 1, data: oldEnv } }))).rejects.toMatchObject({ code: 'legacy_save' });
    expect(await service.listWorlds()).toEqual([]);
  });
});
