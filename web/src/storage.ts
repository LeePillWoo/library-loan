// 폰 저장 계층. 지금은 localStorage 하나지만, 나중에 서버 동기화(또는 IndexedDB)를 붙일 때
// KeyValueStore 구현만 바꾸면 되도록 화면 코드는 Repo 만 쓴다.
import type { ApplyLogEntry, LibraryAccount } from '../../src/core/account.ts';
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
  /** 주간 신청 요일 (0=일 … 3=수). null 이면 설정 파일 기본값 */
  routineWeekday: number | null;
  /** 지금 고른 도서관 계정 (APK) */
  activeAccountId: string | null;
  /** 시험 모드: 신청 직전까지만 하고 보낼 내용을 보여준다. 처음엔 켜져 있음 */
  testMode: boolean;
  /** 디버그 모드: 도서관 요청 기록(최근 50건)·폼 구조를 이 폰에 남긴다. 끄면 기록을 지운다 */
  debug: boolean;
  /** 시험 모드 기본값을 '꺼짐'으로 바꾼 뒤 한 번 정리했는지 (0.3.2x) */
  testModeReset?: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  apiBase: '',
  defaultPickupId: null,
  favoritePickupIds: [],
  myLibraryIds: [],
  onlyMyLibraries: false,
  loansNow: 0,
  homeMemo: '',
  routineWeekday: null,
  activeAccountId: null,
  testMode: false,
  debug: false,
  testModeReset: true,
};

/** 신청 기록 한 건 (앱 안에서 신청했을 때의 결과, 시험 모드 포함) */
export interface ApplyLog extends ApplyLogEntry {
  id: string;
  accountName: string;
  libraryName: string;
  pickupName: string | null;
  message: string;
  test: boolean;
}

export class Repo {
  constructor(private store: KeyValueStore) {}

  /** 처음 켰을 때만 true (기본값을 채울 때 씀) */
  isFirstRun(): boolean {
    return this.store.get('settings') == null;
  }

  settings(): Settings {
    const saved = this.store.get<Partial<Settings>>('settings');
    // 시험 모드는 이제 기본 꺼짐: 예전 판에서 켜진 채 저장된 값은 업데이트 뒤 한 번 끈다 (그 뒤 사용자가 켜면 그대로)
    if (saved && !saved.testModeReset) {
      saved.testMode = false;
      saved.testModeReset = true;
      this.store.set('settings', saved);
    }
    return { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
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

  /** 도서관 계정 (별명·상태만. 세션 쿠키는 앱의 암호화 보관함에, 비밀번호는 어디에도 없음). 내보내기에는 넣지 않는다 */
  accounts(): LibraryAccount[] {
    const list = this.store.get<(LibraryAccount & { cookies?: unknown })[]>('accounts') ?? [];
    // 예전(0.2.x) 판은 쿠키를 여기 평문으로 뒀다. 보이면 지우고 다시 로그인하게 한다
    if (list.some((a) => 'cookies' in a)) {
      for (const a of list) {
        if ('cookies' in a) {
          delete a.cookies;
          a.sessionState = 'expired';
        }
      }
      this.store.set('accounts', list);
    }
    return list;
  }
  saveAccounts(items: LibraryAccount[]) {
    this.store.set('accounts', items);
  }
  updateAccount(id: string, patch: Partial<LibraryAccount>): LibraryAccount | null {
    const list = this.accounts();
    const a = list.find((x) => x.id === id);
    if (!a) return null;
    Object.assign(a, patch);
    this.saveAccounts(list);
    return a;
  }

  applyLog(): ApplyLog[] {
    return this.store.get<ApplyLog[]>('apply-log') ?? [];
  }
  addApplyLog(e: ApplyLog) {
    this.store.set('apply-log', [e, ...this.applyLog()].slice(0, 200));
  }

  /** 날짜별 캐시 (예: 주간 신청 카드 결과). 하루 지나면 무시 */
  dayCache<T>(key: string, day: string): T | null {
    const v = this.store.get<{ day: string; value: T }>(`day:${key}`);
    return v && v.day === day ? v.value : null;
  }
  setDayCache<T>(key: string, day: string, value: T) {
    this.store.set(`day:${key}`, { day, value });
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
