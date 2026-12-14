import type { KeyValueStore, StoreName } from './store';

const DB_NAME = 'pilgrims-progress';
/** 오브젝트 스토어 구성 버전(세이브 schemaVersion과 별개) */
const DB_VERSION = 1;
const STORES: readonly StoreName[] = ['worlds', 'saves', 'backups'];

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** IndexedDB를 KeyValueStore로 감싼 얇은 어댑터. 로직은 service.ts에 있다 */
export class IndexedDbStore implements KeyValueStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<IndexedDbStore> {
    if (typeof indexedDB === 'undefined') throw new Error('IndexedDB를 쓸 수 없는 환경');
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'key' });
    };
    const db = await request(req);
    // 다른 탭이 DB 버전을 올리면 이 탭 연결을 닫아 막지 않는다
    db.onversionchange = () => db.close();
    return new IndexedDbStore(db);
  }

  private async run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const tx = this.db.transaction(store, mode);
    const result = request(fn(tx.objectStore(store)));
    // 쓰기는 트랜잭션이 커밋돼야 완료로 본다
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new DOMException('트랜잭션 중단', 'AbortError'));
    });
    const [value] = await Promise.all([result, done]);
    return value;
  }

  get(store: StoreName, key: string): Promise<unknown> {
    return this.run(store, 'readonly', (s) => s.get(key));
  }
  getAll(store: StoreName): Promise<unknown[]> {
    return this.run(store, 'readonly', (s) => s.getAll());
  }
  async put<T extends { key: string }>(store: StoreName, record: T): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.put(record));
  }
  async delete(store: StoreName, key: string): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.delete(key));
  }
}

/** 브라우저가 저장소를 임의로 지우지 않게 요청. 결과: 허용 여부(미지원이면 null) */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}
