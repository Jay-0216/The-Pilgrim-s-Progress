/** 저장소 어댑터. 실제는 IndexedDB(idb.ts), 테스트는 MemoryStore */
export type StoreName = 'worlds' | 'saves' | 'backups';

export interface KeyValueStore {
  get(store: StoreName, key: string): Promise<unknown>;
  getAll(store: StoreName): Promise<unknown[]>;
  /** record.key가 기본 키 */
  put<T extends { key: string }>(store: StoreName, record: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
}

/** IndexedDB처럼 넣고 꺼낼 때 복사한다(호출자 객체와 공유하지 않음) */
export class MemoryStore implements KeyValueStore {
  private data: Record<StoreName, Map<string, unknown>> = { worlds: new Map(), saves: new Map(), backups: new Map() };

  async get(store: StoreName, key: string): Promise<unknown> {
    const v = this.data[store].get(key);
    return v === undefined ? undefined : structuredClone(v);
  }
  async getAll(store: StoreName): Promise<unknown[]> {
    return [...this.data[store].values()].map((v) => structuredClone(v));
  }
  async put<T extends { key: string }>(store: StoreName, record: T): Promise<void> {
    this.data[store].set(record.key, structuredClone(record));
  }
  async delete(store: StoreName, key: string): Promise<void> {
    this.data[store].delete(key);
  }
}
