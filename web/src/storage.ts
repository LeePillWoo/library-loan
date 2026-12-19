// 폰 저장 계층. 지금은 localStorage 하나지만, 나중에 서버 동기화(또는 IndexedDB)를 붙일 때
// KeyValueStore 구현만 바꾸면 되도록 화면 코드는 Repo 만 쓴다.
import type { LoanRecord } from '../../src/core/quota.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';

export interface KeyValueStore {
  get<T>(key: string): T | null;
  set<T>(key: string, value: T): void;
  remove(key: string): void;
  keys(): string[];
}

const PREFIX = 'll:v1:';

export class LocalStorageStore implements KeyValueStore {
  get<T>(key: string): T | null {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  set<T>(key: string, value: T): void {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  }
  remove(key: string): void {
    localStorage.removeItem(PREFIX + key);
  }
  keys(): string[] {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => k.slice(PREFIX.length));
  }
}

export class MemoryStore implements KeyValueStore {
  private m = new Map<string, string>();
  get<T>(key: string) {
    const v = this.m.get(key);
    return v == null ? null : (JSON.parse(v) as T);
  }
  set<T>(key: string, value: T) {
    this.m.set(key, JSON.stringify(value));
  }
  remove(key: string) {
    this.m.delete(key);
  }
  keys() {
    return [...this.m.keys()];
  }
}

export interface Settings {
  /** API 서버 주소. 빈 값이면 웹앱과 같은 주소 (APK 로 감쌀 때는 꼭 채움) */
  apiBase: string;
  /** 폰에 저장한 기본 수령처 */
  defaultPickupId: string | null;
  /** 자주 쓰는 수령처 (최대 2곳) */
  favoritePickupIds: string[];
  /** 내 도서관: 고른 순서 = 상태표 정렬 순서 */
  myLibraryIds: string[];
  onlyMyLibraries: boolean;
  /** 지금 빌리고 있는 책 수 (남은 권수 계산용, 사용자 입력) */
  loansNow: number;
  /** 집 주소 등 개인 메모. 폰에만 저장, 서버로 보내지 않음 */
  homeMemo: string;
}

const DEFAULT_SETTINGS: Settings = {
  apiBase: '',
  defaultPickupId: null,
  favoritePickupIds: [],
  myLibraryIds: [],
  onlyMyLibraries: false,
  loansNow: 0,
  homeMemo: '',
};

export class Repo {
  constructor(private store: KeyValueStore) {}

  settings(): Settings {
    return { ...DEFAULT_SETTINGS, ...(this.store.get<Partial<Settings>>('settings') ?? {}) };
  }
  saveSettings(patch: Partial<Settings>): Settings {
    const next = { ...this.settings(), ...patch };
    this.store.set('settings', next);
    return next;
  }

  readingList(): ReadingItem[] {
    return this.store.get<ReadingItem[]>('reading') ?? [];
  }
  saveReadingList(items: ReadingItem[]) {
    this.store.set('reading', items);
  }

  records(): LoanRecord[] {
    return this.store.get<LoanRecord[]>('records') ?? [];
  }
  saveRecords(items: LoanRecord[]) {
    this.store.set('records', items);
  }

  cachedConfig<T>(): T | null {
    return this.store.get<T>('config-cache');
  }
  cacheConfig<T>(c: T) {
    this.store.set('config-cache', c);
  }

  /** 기기 옮길 때·백업용 */
  exportAll(): Record<string, unknown> {
    const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), version: 1 };
    for (const k of ['settings', 'reading', 'records']) out[k] = this.store.get(k);
    return out;
  }
  importAll(data: Record<string, unknown>) {
    for (const k of ['settings', 'reading', 'records']) if (data[k] != null) this.store.set(k, data[k]);
  }
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
