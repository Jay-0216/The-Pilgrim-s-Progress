import type { GameContent } from '../sim/content/types';
import { SCHEMA_VERSION, type WorldState } from '../sim/core/types';
import { createEnvelope, parseSaveData, parseSaveText } from './format';
import type { KeyValueStore } from './store';
import { BACKUP_SLOT, LEGACY_SAVE_FORMAT, LEGACY_SAVE_MESSAGE, LEGACY_SLOTS, LEGACY_WORLD_FORMAT, MAIN_SLOT, SAVE_FORMAT, SaveError, WORLD_FORMAT, WORLD_NAME_MAX, type ParseResult, type SaveEnvelope, type WorldMeta } from './types';

interface WorldRecord {
  key: string;
  name: string;
  createdAt: number;
  lastPlayedAt: number;
  /** 실제 플레이 시간(ms). 이전 버전 레코드에는 없다 */
  playMs?: number;
}

/** 타이틀 월드 카드에 쓰는 요약 */
export interface WorldSummary {
  id: string;
  name: string;
  createdAt: number;
  lastPlayedAt: number;
  playMs: number;
  /** 저장(본 칸, 손상이면 백업). 없으면 null(새 월드 또는 손상) */
  latest: {
    savedAt: number;
    heroName: string | null;
    stage: string;
    flags: Record<string, boolean>;
  } | null;
  /** 저장은 있는데 읽을 수 없음(손상) */
  corrupt: boolean;
  /** 방향 전환 전 옛 게임의 저장뿐이라 이어할 수 없음("옛 버전 저장" 카드). 손상이 아니고, 지우지 않으며 내보내기는 된다 */
  legacy: boolean;
}

/** 월드 내보내기 파일(v2: 저장 하나. v1은 예전 6칸 — 가져오기만 지원) */
interface WorldBundle {
  format: typeof WORLD_FORMAT;
  version: 2;
  exportedAt: string;
  world: { name: string; createdAt: number; playMs: number };
  save: { savedAt: number; data: unknown } | null;
}

interface SaveRecord {
  key: string;
  worldId: string;
  /** main · backup(또는 예전 칸 이름: 옮기기 전) */
  slot: string;
  savedAt: number;
  /** SaveEnvelope(구버전·손상일 수 있어 unknown) */
  data: unknown;
}
interface BackupRecord {
  key: string;
  createdAt: number;
  source: string;
  fromVersion: number;
  data: unknown;
}

export type LoadedSave = Extract<ParseResult, { ok: true }> & { savedAt: number; fromBackup: boolean };

/** 이름 다듬기: 앞뒤 공백·연속 공백 정리, 길이 검사 */
export function cleanWorldName(name: string): string {
  const n = name.replace(/\s+/g, ' ').trim();
  if (!n) throw new SaveError('invalid_name', '이름을 적어 줘.');
  if ([...n].length > WORLD_NAME_MAX) throw new SaveError('invalid_name', `이름은 ${WORLD_NAME_MAX}자까지야.`);
  return n;
}

/** 마이그레이션 전 원본 보관 개수 */
const MAX_BACKUPS = 10;
/** 월드 파일 최대 크기 */
export const MAX_WORLD_BYTES = 6 * 5 * 1024 * 1024;
const mainKey = (worldId: string) => `${worldId}/${MAIN_SLOT}`;
const backupKey = (worldId: string) => `${worldId}/${BACKUP_SLOT}`;
const isLegacy = (slot: string) => (LEGACY_SLOTS as readonly string[]).includes(slot);

function storageError(e: unknown): SaveError {
  if (e instanceof SaveError) return e;
  if (e instanceof DOMException && e.name === 'QuotaExceededError') {
    return new SaveError('storage', '저장 공간이 부족해. 내보내기로 파일을 받아 두고 브라우저 저장 공간을 확인해 줘.');
  }
  return new SaveError('storage', '브라우저 저장소를 쓰지 못했어. 내보내기로 파일을 받아 두는 걸 추천해.');
}

/**
 * 월드 단위 저장: 월드마다 칸 하나(자동·수동 저장이 같은 칸을 덮어씀) + 쓰기 직전 백업 하나(내부용).
 * 게임 상태를 직접 바꾸지 않고 검증된 상태만 돌려준다. 반영은 호출자(게임 레이어)의 상태 교체 지점에서.
 */
export class SaveService {
  private readonly now: () => number;
  private readonly newId: () => string;
  readonly playerId: string;
  /** 예전 6칸 기록 → 칸 하나(처음 쓸 때 한 번) */
  private migrated: Promise<void> | null = null;

  constructor(
    private readonly store: KeyValueStore,
    private readonly content: GameContent,
    opts: { playerId: string; now?: () => number; newId?: () => string },
  ) {
    this.playerId = opts.playerId;
    this.now = opts.now ?? Date.now;
    this.newId = opts.newId ?? (() => `w-${crypto.randomUUID()}`);
  }

  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      this.migrated ??= this.migrateLegacy().catch((e) => {
        this.migrated = null; // 다음에 다시 시도
        throw e;
      });
      await this.migrated;
      return await fn();
    } catch (e) {
      throw storageError(e);
    }
  }

  /**
   * 예전 저장(수동 3·자동 3칸) → 월드마다 가장 최근 것 하나만 본 칸으로. 나머지는 지운다.
   * 가장 최근 것이 손상이면 읽을 수 있는 것 중 가장 최근, 모두 손상이면 가장 최근 원본(카드에 손상으로 보인다).
   */
  private async migrateLegacy(): Promise<void> {
    const all = (await this.store.getAll('saves')) as SaveRecord[];
    const legacy = all.filter((r) => isLegacy(r.slot));
    if (legacy.length === 0) return;
    const worlds = [...new Set(legacy.map((r) => r.worldId))];
    for (const worldId of worlds) {
      const mine = legacy.filter((r) => r.worldId === worldId).sort((a, b) => b.savedAt - a.savedAt);
      const readable = mine.find((r) => parseSaveData(r.data, this.content, this.playerId).ok);
      const pick = readable ?? mine[0]!;
      const main = all.find((r) => r.key === mainKey(worldId));
      if (!main || main.savedAt < pick.savedAt) {
        await this.store.put('saves', { key: mainKey(worldId), worldId, slot: MAIN_SLOT, savedAt: pick.savedAt, data: pick.data } satisfies SaveRecord);
      }
      // 옛 게임(ai-rpg) 저장뿐이면 "옛 버전 저장" 카드로 보이게 가장 최근 것만 본 칸에 올리고, 나머지는 지우지 않는다
      const onlyOldGame = !readable && mine.some((r) => (r.data as { format?: unknown } | null)?.format === LEGACY_SAVE_FORMAT);
      if (!onlyOldGame) for (const r of mine) await this.store.delete('saves', r.key);
    }
  }

  /** 가장 최근에 플레이한 월드. 없으면 만든다 */
  ensureWorld(): Promise<WorldMeta> {
    return this.guard(async () => {
      const worlds = (await this.store.getAll('worlds')) as WorldRecord[];
      const latest = worlds.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)[0];
      if (latest) return { id: latest.key, name: latest.name };
      const t = this.now();
      const rec: WorldRecord = { key: this.newId(), name: this.freeName(worlds), createdAt: t, lastPlayedAt: t, playMs: 0 };
      await this.store.put('worlds', rec);
      return { id: rec.key, name: rec.name };
    });
  }

  /** 그 월드의 칸을 덮어쓴다. 쓰기 직전의 칸은 백업 칸으로 옮겨 둔다 */
  save(world: WorldMeta, state: WorldState): Promise<void> {
    return this.guard(async () => {
      const t = this.now();
      const prevSave = (await this.store.get('saves', mainKey(world.id))) as SaveRecord | undefined;
      if (prevSave) await this.store.put('saves', { ...prevSave, key: backupKey(world.id), slot: BACKUP_SLOT });
      const rec: SaveRecord = { key: mainKey(world.id), worldId: world.id, slot: MAIN_SLOT, savedAt: t, data: createEnvelope(world, state, new Date(t)) };
      await this.store.put('saves', rec);
      const prev = (await this.store.get('worlds', world.id)) as WorldRecord | undefined;
      // 이름·플레이 시간은 저장소가 기준(타이틀에서 바꾼 이름을 게임이 들고 있던 옛 이름으로 덮지 않는다)
      await this.store.put('worlds', { playMs: 0, ...prev, key: world.id, name: prev?.name ?? world.name, createdAt: prev?.createdAt ?? t, lastPlayedAt: t } satisfies WorldRecord);
    });
  }

  /** 그 월드의 저장(본 칸이 손상이면 백업). 없거나 둘 다 손상이면 null */
  async loadLatest(worldId: string): Promise<LoadedSave | null> {
    for (const [key, fromBackup] of [[mainKey(worldId), false], [backupKey(worldId), true]] as const) {
      const rec = (await this.guard(() => this.store.get('saves', key))) as SaveRecord | undefined;
      if (!rec) continue;
      const r = await this.parseRecord(rec);
      if (r.ok) return { ...r, savedAt: rec.savedAt, fromBackup };
    }
    return null;
  }

  /** M 메뉴 표시용: 마지막 저장 시각 */
  async saveInfo(worldId: string): Promise<{ savedAt: number } | null> {
    const r = await this.loadLatest(worldId);
    return r ? { savedAt: r.savedAt } : null;
  }

  /** 가져오기 파일 검증(한 칸 파일). 저장소의 세이브는 건드리지 않는다. 구버전이면 원본 백업 */
  async importText(text: string): Promise<ParseResult> {
    const r = parseSaveText(text, this.content, this.playerId);
    if (r.ok && r.fromVersion < SCHEMA_VERSION) await this.backup(`import@${this.now()}`, 'import', r.fromVersion, JSON.parse(text));
    return r;
  }

  // ---- 월드 여러 개(타이틀 월드 선택) ----

  /**
   * 모든 월드 요약, 최근 플레이 순. 이전 버전 데이터를 맞춘다:
   * 플레이 시간이 없는 레코드는 0, 월드 레코드 없이 남은 저장은 그 월드를 되살린다(저장 봉투의 이름으로).
   */
  listWorlds(): Promise<WorldSummary[]> {
    return this.guard(async () => {
      const worlds = (await this.store.getAll('worlds')) as WorldRecord[];
      const saves = (await this.store.getAll('saves')) as SaveRecord[];
      const known = new Set(worlds.map((w) => w.key));
      for (const rec of saves) {
        if (known.has(rec.worldId)) continue;
        known.add(rec.worldId);
        const mine = saves.filter((r) => r.worldId === rec.worldId);
        const envName = mine.map((r) => (r.data as Partial<SaveEnvelope> | null)?.world?.name).find((n) => typeof n === 'string' && n.trim());
        const revived: WorldRecord = {
          key: rec.worldId,
          name: envName ? envName.trim().slice(0, WORLD_NAME_MAX) : this.freeName(worlds),
          createdAt: Math.min(...mine.map((r) => r.savedAt)),
          lastPlayedAt: Math.max(...mine.map((r) => r.savedAt)),
          playMs: 0,
        };
        await this.store.put('worlds', revived);
        worlds.push(revived);
      }
      const out: WorldSummary[] = [];
      for (const w of worlds) {
        const mine = [mainKey(w.key), backupKey(w.key)].map((k) => saves.find((r) => r.key === k)).filter((r): r is SaveRecord => !!r);
        let latest: WorldSummary['latest'] = null;
        let legacy = false;
        for (const rec of mine) {
          const r = parseSaveData(rec.data, this.content, this.playerId);
          if (!r.ok) {
            if (r.code === 'legacy_save') legacy = true;
            continue;
          }
          const st = r.envelope.state;
          latest = { savedAt: rec.savedAt, heroName: st.story.heroName, stage: st.story.stage, flags: st.story.flags };
          break;
        }
        out.push({ id: w.key, name: w.name, createdAt: w.createdAt, lastPlayedAt: w.lastPlayedAt, playMs: w.playMs ?? 0, latest, corrupt: latest === null && mine.length > 0 && !legacy, legacy: latest === null && legacy });
      }
      return out.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
    });
  }

  /** 새 월드(저장 없음). 이름을 안 주면 비어 있는 가장 작은 번호 */
  createWorld(name?: string): Promise<WorldMeta> {
    return this.guard(async () => {
      const worlds = (await this.store.getAll('worlds')) as WorldRecord[];
      const t = this.now();
      const rec: WorldRecord = { key: this.newId(), name: name === undefined ? this.freeName(worlds) : cleanWorldName(name), createdAt: t, lastPlayedAt: t, playMs: 0 };
      await this.store.put('worlds', rec);
      return { id: rec.key, name: rec.name };
    });
  }

  renameWorld(id: string, name: string): Promise<WorldMeta> {
    return this.guard(async () => {
      const clean = cleanWorldName(name);
      const rec = await this.world(id);
      await this.store.put('worlds', { ...rec, name: clean });
      return { id, name: clean };
    });
  }

  /** 월드와 그 저장(백업 포함)을 지운다(되돌릴 수 없음. 확인은 UI가) */
  deleteWorld(id: string): Promise<void> {
    return this.guard(async () => {
      for (const rec of await this.records(id)) await this.store.delete('saves', rec.key);
      await this.store.delete('worlds', id);
    });
  }

  /** 이 월드를 고른 시각을 남긴다(이어하기 대상) */
  touchWorld(id: string): Promise<void> {
    return this.guard(async () => {
      const rec = await this.world(id);
      await this.store.put('worlds', { ...rec, lastPlayedAt: this.now() });
    });
  }

  addPlayTime(id: string, ms: number): Promise<void> {
    return this.guard(async () => {
      if (!Number.isFinite(ms) || ms <= 0) return;
      const rec = (await this.store.get('worlds', id)) as WorldRecord | undefined;
      if (!rec) return;
      await this.store.put('worlds', { ...rec, playMs: (rec.playMs ?? 0) + Math.round(ms) });
    });
  }

  /** 월드 하나를 파일 내용(JSON 문자열)으로. 저장은 원본 그대로(가져올 때 검증·변환) */
  exportWorld(id: string): Promise<string> {
    return this.guard(async () => {
      const rec = await this.world(id);
      const main = (await this.store.get('saves', mainKey(id))) as SaveRecord | undefined;
      const bundle: WorldBundle = {
        format: WORLD_FORMAT,
        version: 2,
        exportedAt: new Date(this.now()).toISOString(),
        world: { name: rec.name, createdAt: rec.createdAt, playMs: rec.playMs ?? 0 },
        save: main ? { savedAt: main.savedAt, data: main.data } : null,
      };
      return JSON.stringify(bundle);
    });
  }

  /**
   * 월드 파일(v2, 예전 6칸 v1) 또는 한 칸짜리 저장 파일을 새 월드로 가져온다.
   * v1은 읽을 수 있는 칸 중 가장 최근 것만. 읽을 저장이 없으면 오류이고 저장소는 그대로.
   */
  async importWorld(text: string): Promise<{ world: WorldMeta; notes: string[] }> {
    if (text.length > MAX_WORLD_BYTES) throw new SaveError('too_large', '파일이 너무 커. 이 게임의 저장 파일이 맞는지 확인해 줘.');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new SaveError('not_json', 'JSON 파일이 아니야. 이 게임에서 내보낸 파일을 골라 줘.');
    }
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    let name = '';
    let createdAt: number | null = null;
    let playMs = 0;
    let candidates: { savedAt: unknown; data: unknown }[];
    if (obj.format === WORLD_FORMAT) {
      const w = (obj.world ?? {}) as Record<string, unknown>;
      name = typeof w.name === 'string' ? w.name : '';
      createdAt = typeof w.createdAt === 'number' ? w.createdAt : null;
      playMs = typeof w.playMs === 'number' && Number.isFinite(w.playMs) && w.playMs > 0 ? w.playMs : 0;
      candidates = Array.isArray(obj.saves) ? (obj.saves as typeof candidates) : obj.save && typeof obj.save === 'object' ? [obj.save as (typeof candidates)[number]] : [];
    } else if (obj.format === LEGACY_WORLD_FORMAT || obj.format === LEGACY_SAVE_FORMAT) {
      // 옛 게임에서 내보낸 파일: 이어갈 수 없다(저장소는 그대로)
      throw new SaveError('legacy_save', LEGACY_SAVE_MESSAGE);
    } else if (obj.format === SAVE_FORMAT) {
      const w = (obj.world ?? {}) as Record<string, unknown>;
      name = typeof w.name === 'string' ? w.name : '';
      candidates = [{ savedAt: Date.parse(String(obj.savedAt)) || this.now(), data: raw }];
    } else {
      throw new SaveError('not_save', '이 게임의 저장 파일이 아니야.');
    }

    const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const sorted = candidates.filter((c) => c && typeof c === 'object').sort((a, b) => time(b.savedAt) - time(a.savedAt));
    let accepted: { savedAt: number; data: unknown; notes: string[] } | null = null;
    let firstError: ParseResult | null = null;
    for (const c of sorted) {
      const r = parseSaveData(c.data, this.content, this.playerId);
      if (!r.ok) {
        firstError ??= r;
        continue;
      }
      accepted = { savedAt: time(c.savedAt) || this.now(), data: c.data, notes: r.notes };
      break;
    }
    if (!accepted) {
      if (firstError && !firstError.ok) throw new SaveError(firstError.code, firstError.message);
      throw new SaveError('not_save', '파일에 불러올 수 있는 저장이 없어.');
    }
    const got = accepted;

    return this.guard(async () => {
      const worlds = (await this.store.getAll('worlds')) as WorldRecord[];
      let clean: string;
      try {
        clean = cleanWorldName(name);
      } catch {
        clean = this.freeName(worlds);
      }
      if (worlds.some((w) => w.name === clean)) clean = `${[...clean].slice(0, WORLD_NAME_MAX - 6).join('')} (가져옴)`;
      const t = this.now();
      const rec: WorldRecord = { key: this.newId(), name: clean, createdAt: createdAt ?? t, lastPlayedAt: t, playMs };
      await this.store.put('worlds', rec);
      await this.store.put('saves', { key: mainKey(rec.key), worldId: rec.key, slot: MAIN_SLOT, savedAt: got.savedAt, data: got.data } satisfies SaveRecord);
      return { world: { id: rec.key, name: rec.name }, notes: got.notes };
    });
  }

  private async world(id: string): Promise<WorldRecord> {
    const rec = (await this.store.get('worlds', id)) as WorldRecord | undefined;
    if (!rec) throw new SaveError('no_world', '그 월드를 찾지 못했어. 다른 탭에서 지웠을 수 있어.');
    return rec;
  }

  private freeName(worlds: readonly { name: string }[]): string {
    for (let n = 1; ; n++) if (!worlds.some((w) => w.name === `월드 ${n}`)) return `월드 ${n}`;
  }

  private async records(worldId: string): Promise<SaveRecord[]> {
    return ((await this.store.getAll('saves')) as SaveRecord[]).filter((r) => r.worldId === worldId);
  }

  private async parseRecord(rec: SaveRecord): Promise<ParseResult> {
    const r = parseSaveData(rec.data, this.content, this.playerId);
    // 같은 원본은 키가 같아 한 번만 남는다
    if (r.ok && r.fromVersion < SCHEMA_VERSION) await this.backup(`${rec.key}@${rec.savedAt}`, rec.key, r.fromVersion, rec.data);
    return r;
  }

  /** 마이그레이션 전 원본 보관. 실패해도 불러오기는 진행(원본은 칸에 그대로 있다) */
  private async backup(key: string, source: string, fromVersion: number, data: unknown): Promise<void> {
    try {
      await this.store.put('backups', { key, createdAt: this.now(), source, fromVersion, data } satisfies BackupRecord);
      const all = ((await this.store.getAll('backups')) as BackupRecord[]).sort((a, b) => b.createdAt - a.createdAt);
      for (const old of all.slice(MAX_BACKUPS)) await this.store.delete('backups', old.key);
    } catch (e) {
      console.warn('[save] 백업 실패', e);
    }
  }
}
