// 폰 저장 계층. 지금은 localStorage 하나지만, 나중에 서버 동기화(또는 IndexedDB)를 붙일 때
// KeyValueStore 구현만 바꾸면 되도록 화면 코드는 Repo 만 쓴다.
import type { ApplyLogEntry, LibraryAccount } from '../../src/core/account.ts';
import type { LoanRecord } from '../../src/core/quota.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import type { AutoApplySettings } from '../../src/core/autoapply.ts';
import { DEFAULT_NOTIFY, type Notice, type NotifySettings, type WatchItem } from '../../src/core/notify.ts';
import { applyBackup, buildBackup, parseBackup, type BackupFile, type ImportResult } from '../../src/core/backup.ts';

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
  /** 디버그 모드: 도서관 요청 기록(최근 50건)·폼 구조를 이 폰에 남긴다. 끄면 기록을 지운다 */
  debug: boolean;
  /** 디버그 기본값(DEBUG_DEFAULT)을 마지막으로 적용한 판 */
  debugDefaultVersion?: number;
  /** 계정별 주간 자동 신청 (기본 꺼짐). 이 폰에만, 백업 파일에 넣지 않음 */
  autoApply: Record<string, AutoApplySettings>;
  /** 알림 (신청 요일 아침·반납 전·도착·반납되면 알려줘) */
  notify: NotifySettings;
  /** 읽을 목록 일괄 입력: 한 주에 몇 권씩 */
  perWeek: number;
}

/**
 * 디버그 모드 기본값 (한 곳). 안정되면 false 로 바꾸고 DEBUG_DEFAULT_VERSION 을 1 올리면
 * 업데이트한 폰도 한 번 그 값으로 바뀐다. 그 뒤 사용자가 설정에서 바꾼 값은 그대로 둔다.
 */
export const DEBUG_DEFAULT = true;
export const DEBUG_DEFAULT_VERSION = 1;

const DEFAULT_SETTINGS: Settings = {
  autoApply: {},
  notify: DEFAULT_NOTIFY,
  perWeek: 2,
  apiBase: '',
  defaultPickupId: null,
  favoritePickupIds: [],
  myLibraryIds: [],
  onlyMyLibraries: false,
  loansNow: 0,
  homeMemo: '',
  routineWeekday: null,
  activeAccountId: null,
  debug: DEBUG_DEFAULT,
  debugDefaultVersion: DEBUG_DEFAULT_VERSION,
};

/** 신청 기록 한 건 (앱 안에서 신청했을 때의 결과. test 는 예전 시험 모드 기록) */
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
    if (saved) {
      const old = saved as Partial<Settings> & { testMode?: unknown; testModeReset?: unknown };
      let changed = false;
      // 시험 모드는 없어졌다 (0.3.28): 저장된 값 정리
      if ('testMode' in old || 'testModeReset' in old) {
        delete old.testMode;
        delete old.testModeReset;
        changed = true;
      }
      // 디버그 기본값이 바뀌었으면 한 번 적용
      if (old.debugDefaultVersion !== DEBUG_DEFAULT_VERSION) {
        old.debug = DEBUG_DEFAULT;
        old.debugDefaultVersion = DEBUG_DEFAULT_VERSION;
        changed = true;
      }
      if (changed) this.store.set('settings', old);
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

  /** 반납되면 알려줘 */
  watch(): WatchItem[] {
    return this.store.get<WatchItem[]>('watch') ?? [];
  }
  saveWatch(items: WatchItem[]) {
    this.store.set('watch', items);
  }

  /** 앱 안 알림함 (못 본 알림 배지). 백그라운드 작업도 같은 곳에 쓴다 */
  notices(): Notice[] {
    return this.store.get<Notice[]>('notices') ?? [];
  }
  addNotices(list: Notice[]) {
    if (list.length) this.store.set('notices', [...list, ...this.notices()].slice(0, 60));
  }
  markNoticesRead() {
    this.store.set('notices', this.notices().map((n) => ({ ...n, read: true })));
  }
  /** 이미 보낸 알림 열쇠 (같은 알림 두 번 안 보내기) */
  noticeSent(): string[] {
    return this.store.get<string[]>('notice-sent') ?? [];
  }
  saveNoticeSent(keys: string[]) {
    this.store.set('notice-sent', keys);
  }

  /** 주간 자동 신청 실행 기록 (최근 10번) */
  autoRuns<T>(): T[] {
    return this.store.get<T[]>('auto-runs') ?? [];
  }
  addAutoRun<T>(run: T) {
    this.store.set('auto-runs', [run, ...this.autoRuns<T>()].slice(0, 10));
  }

  /** 계정마다 마지막으로 본 가족회원 보기 (신청 화면의 '누구 이름으로'). 이 폰에만, 내보내지 않음 */
  memberOptions(accountId: string): Array<{ value: string; label: string; selected: boolean }> {
    return this.store.get<Record<string, Array<{ value: string; label: string; selected: boolean }>>>('member-options')?.[accountId] ?? [];
  }
  saveMemberOptions(accountId: string, options: Array<{ value: string; label: string; selected: boolean }>) {
    this.store.set('member-options', { ...(this.store.get<Record<string, unknown>>('member-options') ?? {}), [accountId]: options });
  }

  /** 백업 파일 (로그인 정보·계정·신청 기록·기기 설정은 넣지 않음) */
  exportAll(): BackupFile {
    return buildBackup({ settings: this.store.get('settings'), reading: this.readingList(), records: this.records(), watch: this.watch() });
  }
  /** 백업 파일 가져오기: 합치기(내 설정 유지, 없는 책만 더함) 또는 덮어쓰기 */
  importAll(text: string, mode: 'merge' | 'overwrite'): ImportResult {
    const file = parseBackup(text);
    const r = applyBackup({ settings: this.store.get('settings'), reading: this.readingList(), records: this.records(), watch: this.watch() }, file, mode);
    if (r.data.settings) this.store.set('settings', r.data.settings);
    this.saveReadingList(r.data.reading);
    this.saveRecords(r.data.records);
    this.saveWatch(r.data.watch);
    return r;
  }
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
