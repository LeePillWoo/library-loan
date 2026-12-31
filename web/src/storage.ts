import { localDay } from '../../src/core/libraries.ts';
import type { PurpleMatch, PurpleWeek } from '../../src/core/purple.ts';
import { markReadingVia } from '../../src/core/loanrule.ts';
// 업데이트 보존 원칙: 저장 열쇠(accounts·settings 등)·모양은 바꾸지 않고 칸만 더한다. 옛 값을 지우는 마이그레이션 금지
// (바꿔야 하면 읽을 때 옮기고 tests/upgrade.test.ts 에 그 판 fixture 를 더한다).
// 폰 저장 계층. 지금은 localStorage 하나지만, 나중에 서버 동기화(또는 IndexedDB)를 붙일 때
// KeyValueStore 구현만 바꾸면 되도록 화면 코드는 Repo 만 쓴다.
import { compareAuthors, compareTitles, sameTitle, SIMILAR_TEXT } from '../../src/core/same-book.ts';
import type { ApplyLogEntry, LibraryAccount } from '../../src/core/account.ts';
import type { LoanRecord } from '../../src/core/quota.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import type { AutoApplySettings } from '../../src/core/autoapply.ts';
import { addDismissed, removedAcademyItems, type AcademyBook, type DismissedBook, type SeasonAlert } from '../../src/core/academy.ts';
import type { AcademyGap } from '../../src/core/academy-gaps.ts';
import { DEFAULT_NOTIFY, type Notice, type NotifySettings, type WatchItem } from '../../src/core/notify.ts';
import { mergeLoanHistory, type HistoryEntry } from '../../src/core/history.ts';
import { EMPTY_READS, pinOldMarks, type ReadStore } from '../../src/core/read-tags.ts';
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
  /** 수업일 몇 주 전 주의 신청 요일에 신청할지 (기본 2주) */
  leadWeeks: number;
  /** 자동 신청이 안 된 책을 다음 신청일에 다시 시도 (기본 켬) */
  retryFailed: boolean;
  /** 학원 커리큘럼 시즌 알림 (다음 시즌 시작 2주 전부터, 기본 켬) */
  seasonNotify: boolean;
  /** 마지막으로 내 서재를 백그라운드에서 갱신한 시각 */
  lastSyncAt?: string | null;
  /** 신청 요일 기본을 수요일 → 화요일로 옮겼는지 (0.3.30) */
  weekdayV2?: boolean;
  /** 회원증 바코드 방식 (계정별, 기본 CODE128). 번호는 저장하지 않는다 */
  cardSymbology?: Record<string, 'code128' | 'code39'>;
  /** 마지막으로 켠 앱 버전 (업데이트 뒤 로그인 다시 확인·안내를 한 번만 하려고) */
  lastAppVersion?: string | null;
  /** 로그인 관리 화면의 사람 순서 (사람마다 계정 id 하나). 내 서재 계정 순서도 이 순서를 따른다 */
  personOrder?: string[];
}

/** 학원 커리큘럼에 연결한 학생 (연결 계정만. 이름·전화는 보관함 'msc:<id>' 에만, 화면엔 거기서 꺼낸 이름) */
export interface Student {
  id: string;
  /** 예전 별명 (없앰. 이름을 보관함에서 꺼내면 비운다) */
  nickname: string;
  /** 누구 이름으로 신청할 계정 */
  accountId: string | null;
  lastCheckedAt?: string | null;
  lastChangedAt?: string | null;
  /** 다음 시즌 시작일 추정과 이번 시즌에 보낸 알림 */
  seasonStart?: string | null;
  seasonSent?: SeasonAlert[];
  /** 사람이 읽을 목록에서 지운 커리큘럼 책 (다음 자동 반영에서 뺌, '다시 담기'로는 담음) */
  dismissed?: DismissedBook[];
  /** 책 없는 주 (테스트 주간·휴강 등, 마지막 확인 기준). 읽을 목록·스케줄에 빈 칸으로 */
  gaps?: AcademyGap[];
  hash?: string | null;
  lastError?: string | null;
}
/** 퍼플아카데미 계정 (아이디·비밀번호는 보관함 'purple:<id>' 에만. 여기엔 별명·마지막 결과만) */
export interface PurpleAccount {
  id: string;
  nickname: string;
  /** 로그인 유지 (비밀번호를 보관함에 둠, 기본 켜짐) */
  autoLogin: boolean;
  lastFetchedAt?: string | null;
  lastCount?: number | null;
  lastError?: string | null;
  /** 마지막 실패가 로그인 문제인지 (비밀번호 확인 / 풀림). 인터넷·서버 문제면 null */
  loginIssue?: 'needPassword' | 'expired' | null;
}
export interface AcademyVersion {
  studentId: string;
  at: string;
  hash: string;
  summary: string;
  books: AcademyBook[];
}
/** 책 한 권의 이력 (커리큘럼 등록 → 신청 → 도착 → 대출 → 반납·연장·취소) */
export interface BookEvent {
  key: string;
  title: string;
  at: string;
  kind: 'curriculum' | 'apply' | 'auto' | 'arrive' | 'loan' | 'return' | 'renew' | 'cancel' | 'change' | 'note';
  text: string;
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
  leadWeeks: 2,
  retryFailed: true,
  seasonNotify: true,
  weekdayV2: true,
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
  /** 보냈는데 됐는지 모름 (ok 는 false, 화면엔 '확인 필요') */
  unsure?: boolean;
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
      // 신청 요일 기본이 화요일로 바뀜: 예전 기본(수요일·미지정)이면 한 번 옮긴다
      if (!old.weekdayV2) {
        if (old.routineWeekday == null || old.routineWeekday === 3) old.routineWeekday = 2;
        old.weekdayV2 = true;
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
    const prev = this.readingList();
    this.store.set('reading', items);
    // 학원 책을 지웠으면 학생에게 '지운 책'으로 기억
    for (const st of this.students()) {
      const gone = removedAcademyItems(prev, items, st.id);
      if (gone.length) this.updateStudent(st.id, { dismissed: addDismissed(st.dismissed, gone) });
    }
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
    this.notices();
  }
  updateAccount(id: string, patch: Partial<LibraryAccount>): LibraryAccount | null {
    const list = this.accounts();
    const a = list.find((x) => x.id === id);
    if (!a) return null;
    // 로그인 상태가 바뀌면 확인 시각을 같이 적고, 로그인되면 지난 실패를 지운다 (로그인 관리 화면)
    const login: Partial<LibraryAccount> = patch.sessionState ? { loginCheckedAt: new Date().toISOString() } : {};
    if (patch.sessionState === 'ok') Object.assign(login, { loginFail: null });
    Object.assign(a, login, patch);
    this.saveAccounts(list);
    // 내 서재를 새로 읽었으면 대출 이력에 쌓는다 (반납 = 목록에서 빠짐)
    if (patch.status) this.saveLoanHistory(mergeLoanHistory(this.loanHistory(), a, patch.status, localToday()));
    return a;
  }

  /** 홈페이지 대출이력으로 처음 채운 계정 (계정마다 한 번) */
  historySeeded(): string[] {
    return this.store.get<string[]>('loan-history-seeded-v2') ?? [];
  }
  markHistorySeeded(accountId: string) {
    this.store.set('loan-history-seeded-v2', [...new Set([...this.historySeeded(), accountId])]);
  }
  /** 가족 전 계정 대출 이력 (이 폰에만. 백업·디버그·서버에 넣지 않음) */
  loanHistory(): HistoryEntry[] {
    return this.store.get<HistoryEntry[]>('loan-history') ?? [];
  }
  rememberLoanCover(title: string, isbn: string | undefined, cover: string) {
    const list = this.loanHistory();
    let changed = false;
    for (const e of list) {
      if (e.cover || e.title !== title || (isbn && e.isbn13 && e.isbn13 !== isbn)) continue;
      e.cover = cover;
      changed = true;
    }
    if (changed) this.store.set('loan-history', list);
  }
  saveLoanHistory(list: HistoryEntry[]) {
    // 사이트 목록에 없는 서지 정보는 기기에 있는 책에서만 보충한다.
    const books: Array<Pick<HistoryEntry, 'title' | 'authors' | 'isbn13' | 'cover'>> = [];
    for (const week of this.purpleWeeks()) {
      for (const { book } of week.entries) {
        books.push({ title: book.title, authors: book.author ? [book.author] : undefined, cover: book.cover });
      }
    }
    for (const item of this.readingList()) {
      // 다른 책이 붙어 있을 수 있는 항목의 ISBN·표지는 이력에 옮기지 않는다
      if (!item.needsChoice?.startsWith(SIMILAR_TEXT)) books.push({ title: item.title, authors: item.authors, isbn13: item.isbn13, cover: item.cover });
    }
    this.store.set('loan-history', list.map(e => {
      if (e.authors && e.isbn13 && e.cover) return e;
      const same = books.filter((b) => sameTitle(e.title, b.title) && compareAuthors(e.authors, b.authors) !== false && !(b.isbn13 && e.isbn13 && b.isbn13 !== e.isbn13)).reverse();
      const pick = <K extends 'authors' | 'isbn13' | 'cover'>(k: K) => e[k] ?? same.find((b) => b[k] && (k !== 'isbn13' || compareTitles(e.title, b.title) === 'exact' || e.title.trim() === b.title.trim()))?.[k];
      return same.length ? { ...e, authors: pick('authors'), isbn13: pick('isbn13'), cover: pick('cover') } : e;
    }));
  }
  /** 지운 계정의 이력도 지운다 */
  forgetLoanHistory(accountId: string) {
    this.saveLoanHistory(this.loanHistory().filter((e) => e.accountId !== accountId));
  }

  applyLog(): ApplyLog[] {
    return this.store.get<ApplyLog[]>('apply-log') ?? [];
  }
  addApplyLog(e: ApplyLog) {
    this.store.set('apply-log', [e, ...this.applyLog()].slice(0, 200));
    // 읽을 목록 책을 무인예약대출·대출예약으로 신청했으면 그 항목에 적어 자동 상호대차·다시 확인에서 뺀다
    const marked = markReadingVia(this.readingList(), e);
    if (marked) this.saveReadingList(marked);
  }

  /** 자동 신청을 보내기 직전에 적어 두고, 결과를 저장하면 지운다. 남아 있으면 결과를 모르는 신청 → 하루 동안 또 보내지 않는다 */
  sending(now = Date.now()): { key: string; at: string }[] {
    return this.unknownSends(now).filter((s) => now - Date.parse(s.at) < 24 * 3600_000);
  }
  /** 결과를 모르는 신청 (7일: 그 안에 도착하거나 대출 목록에 나온다). 하루가 지난 것은 신청 목록을 못 읽을 때만 막는 데 쓴다 */
  unknownSends(now = Date.now()): { key: string; at: string }[] {
    return (this.store.get<{ key: string; at: string }[]>('auto-sending') ?? []).filter((s) => now - Date.parse(s.at) < 7 * 24 * 3600_000);
  }
  markSending(key: string) {
    this.store.set('auto-sending', [...this.unknownSends().filter((s) => s.key !== key), { key, at: new Date().toISOString() }]);
  }
  clearSending(key: string) {
    this.store.set('auto-sending', this.unknownSends().filter((s) => s.key !== key));
  }

  /** 저장된 퍼플 책 연결을 새 맞추기 규칙으로 다시 봤는지 (규칙 판 번호) */
  matchRulesDone(): boolean {
    return (this.store.get<number>('match-rules') ?? 0) >= 3;
  }
  markMatchRulesDone() {
    this.store.set('match-rules', 3);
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

  /** 도서관 정보 자동 갱신 결과 (서버 /api/libinfo) + 받은 때 */
  cachedLibInfo<T>(): { fetchedAt: string; doc: T } | null {
    return this.store.get<{ fetchedAt: string; doc: T }>('libinfo-cache');
  }
  cacheLibInfo<T>(doc: T, fetchedAt = new Date().toISOString()) {
    this.store.set('libinfo-cache', { fetchedAt, doc });
  }

  /** 반납되면 알려줘 */
  watch(): WatchItem[] {
    return this.store.get<WatchItem[]>('watch') ?? [];
  }
  saveWatch(items: WatchItem[]) {
    this.store.set('watch', items);
  }

  /** 앱 안 알림함 (못 본 알림 배지). 백그라운드 작업도 같은 곳에 쓴다 */
  currentNotices(list: Notice[]): Notice[] {
    if (!list.some((n) => n.target.startsWith('login:'))) return list;
    const pending = new Set(this.accounts().filter((a) => a.sessionState !== 'ok').map((a) => `login:${a.id}`));
    // 최신순이므로 계정마다 첫 로그인 안내만 남긴다 (만료·재시도·비밀번호 문제).
    return list.filter((n) => !n.target.startsWith('login:') || pending.delete(n.target));
  }
  notices(): Notice[] {
    const saved = this.store.get<Notice[]>('notices') ?? [];
    const current = this.currentNotices(saved);
    if (current.length !== saved.length) this.store.set('notices', current);
    return current;
  }
  private noticeId(n: Notice) {
    return JSON.stringify([n.target, n.key, n.title, n.text]);
  }
  dismissNotice(n: Notice) {
    const id = this.noticeId(n);
    const previous = this.store.get<string[]>('dismissed-notices') ?? [];
    this.store.set('dismissed-notices', [id, ...previous].slice(0, 180));
    this.store.set('notices', this.notices().filter((item) => this.noticeId(item) !== id));
  }
  addNotices(list: Notice[]) {
    const dismissed = new Set(this.store.get<string[]>('dismissed-notices') ?? []);
    list = list.filter((n) => !dismissed.has(this.noticeId(n)));
    if (list.length) this.store.set('notices', this.currentNotices([...list, ...this.notices()]).slice(0, 60));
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

  /** 자동 신청 실행 기록 (최근 40번: 다시 확인 기록이 이번 주 기록을 밀어내지 않게) */
  autoRuns<T>(): T[] {
    return this.store.get<T[]>('auto-runs') ?? [];
  }
  addAutoRun<T>(run: T) {
    this.store.set('auto-runs', [run, ...this.autoRuns<T>()].slice(0, 40));
  }

  /** 계정마다 마지막으로 본 가족회원 보기 (신청 화면의 '누구 이름으로'). 이 폰에만, 내보내지 않음 */
  memberOptions(accountId: string): Array<{ value: string; label: string; selected: boolean }> {
    return this.store.get<Record<string, Array<{ value: string; label: string; selected: boolean }>>>('member-options')?.[accountId] ?? [];
  }
  saveMemberOptions(accountId: string, options: Array<{ value: string; label: string; selected: boolean }>) {
    this.store.set('member-options', { ...(this.store.get<Record<string, unknown>>('member-options') ?? {}), [accountId]: options });
  }

  students(): Student[] {
    return this.store.get<Student[]>('students') ?? [];
  }
  saveStudents(list: Student[]) {
    this.store.set('students', list);
  }
  updateStudent(id: string, patch: Partial<Student>) {
    this.saveStudents(this.students().map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }
  purpleAccounts(): PurpleAccount[] {
    return this.store.get<PurpleAccount[]>('purple-accounts') ?? [];
  }
  savePurpleAccounts(list: PurpleAccount[]) {
    this.store.set('purple-accounts', list);
  }
  updatePurpleAccount(id: string, patch: Partial<PurpleAccount>) {
    this.savePurpleAccounts(this.purpleAccounts().map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }
  /** 퍼플 추천 주별 결과 (책·소장만, 학생 정보 없음). 이 폰에만, 백업에 넣지 않음 */
  /** 최근 보여 준 콩이 인사 (최신 먼저, 같은 문구 반복 막기) */
  greetRecent(): string[] {
    return this.store.get<string[]>('greet-recent') ?? [];
  }
  saveGreetRecent(list: string[]) {
    this.store.set('greet-recent', list);
  }

  purpleWeeks(): PurpleWeek[] {
    return this.store.get<PurpleWeek[]>('purple-weeks') ?? [];
  }
  savePurpleWeeks(list: PurpleWeek[]) {
    this.store.set('purple-weeks', list);
  }
  /** '비슷한 책 찾기'에서 사람이 고른 퍼플 책 → 도서관 책 (퍼플 책 번호 kplbn 별). 다음 주에 같은 책이 와도 이걸 쓴다 */
  purplePicks(): Record<string, PurpleMatch> {
    return this.store.get<Record<string, PurpleMatch>>('purple-picks') ?? {};
  }
  savePurplePick(kplbn: string, m: PurpleMatch) {
    this.store.set('purple-picks', { ...this.purplePicks(), [kplbn]: m });
  }
  academyHistory(studentId?: string): AcademyVersion[] {
    const all = this.store.get<AcademyVersion[]>('academy-history') ?? [];
    return studentId ? all.filter((v) => v.studentId === studentId) : all;
  }
  addAcademyVersion(v: AcademyVersion) {
    // 학생마다 최근 20판까지
    const all = [v, ...this.academyHistory()];
    const keep: AcademyVersion[] = [];
    const count: Record<string, number> = {};
    for (const x of all) if ((count[x.studentId] = (count[x.studentId] ?? 0) + 1) <= 20) keep.push(x);
    this.store.set('academy-history', keep);
  }
  /** 찾아갈 책을 처음 도착으로 본 날 (기한 계산용, 이 폰에만) */
  arrivals(): Record<string, string> {
    return this.store.get<Record<string, string>>('arrivals') ?? {};
  }
  saveArrivals(a: Record<string, string>) {
    this.store.set('arrivals', a);
  }

  bookEvents(key?: string): BookEvent[] {
    const all = this.store.get<BookEvent[]>('book-events') ?? [];
    return key ? all.filter((e) => e.key === key) : all;
  }
  addBookEvents(list: BookEvent[]) {
    if (!list.length) return;
    const all = this.bookEvents();
    const seen = new Set(all.map((e) => `${e.key}|${e.kind}|${localDay(e.at)}|${e.text}`));
    const add = list.filter((e) => !seen.has(`${e.key}|${e.kind}|${localDay(e.at)}|${e.text}`));
    this.store.set('book-events', [...add, ...all].slice(0, 600));
  }

  /** 읽음 체크·읽은 사람 태그 (web/src/read-tags.ts). 이 폰에만, 백업에는 넣음 (진단·서버엔 안 넣음) */
  reads(): ReadStore {
    return { marks: this.store.get<ReadStore['marks']>('read-marks') ?? EMPTY_READS.marks, tags: this.store.get<string[]>('read-tags') ?? EMPTY_READS.tags };
  }
  /** 옛 체크 중 ISBN 으로 어느 권인지 알 수 있는 것에 그 권 제목을 적어 둔다 (지우거나 나누지 않음) */
  pinReadMarks() {
    const next = pinOldMarks(this.reads(), [...this.loanHistory(), ...this.readingList()]);
    if (next) this.saveReads(next);
  }
  saveReads(r: ReadStore) {
    this.store.set('read-marks', r.marks);
    this.store.set('read-tags', r.tags);
  }

  /** 백업 파일 (로그인 정보·계정·신청 기록·기기 설정·학생 이름·전화는 넣지 않음) */
  exportAll(): BackupFile {
    return buildBackup({ settings: this.store.get('settings'), reading: this.readingList(), records: this.records(), watch: this.watch(), history: { academy: this.academyHistory(), events: this.bookEvents(), students: this.students() }, reads: this.reads() });
  }
  /** 백업 파일 가져오기: 합치기(내 설정 유지, 없는 책만 더함) 또는 덮어쓰기 */
  importAll(text: string, mode: 'merge' | 'overwrite'): ImportResult {
    const file = parseBackup(text);
    const mine = { academy: this.academyHistory(), events: this.bookEvents(), students: this.students() };
    const r = applyBackup({ settings: this.store.get('settings'), reading: this.readingList(), records: this.records(), watch: this.watch(), history: mine.academy.length || mine.events.length ? mine : null, reads: this.reads() }, file, mode);
    if (r.data.history && r.data.history !== mine) {
      this.store.set('academy-history', r.data.history.academy ?? []);
      this.store.set('book-events', r.data.history.events ?? []);
      // 학생은 별명만 오므로 이름·전화는 다시 넣어야 한다
      if (!this.students().length) this.saveStudents((r.data.history.students ?? []) as Student[]);
    }
    if (r.data.settings) this.store.set('settings', r.data.settings);
    this.store.set('reading', r.data.reading); // 백업으로 바뀐 건 '사람이 지운 책'이 아님
    this.saveRecords(r.data.records);
    this.saveWatch(r.data.watch);
    if (r.data.reads) this.saveReads(r.data.reads);
    return r;
  }
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
