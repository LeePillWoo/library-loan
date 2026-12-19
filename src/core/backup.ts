// 백업·가족 공유 파일 (순수 함수). 로그인 정보(계정·세션·비밀번호)와 신청 기록은 넣지 않는다.
// 합치기: 내 설정은 그대로 두고 없는 책·기록만 더한다. 덮어쓰기: 파일 내용으로 바꾼다.
import type { LoanRecord } from './quota.ts';
import type { ReadingItem } from './schedule.ts';
import type { WatchItem } from './notify.ts';
import { titleKey } from './account.ts';
import { mergeReads, parseReads, type ReadStore } from './read-tags.ts';

export const BACKUP_APP = 'library-loan';
export const BACKUP_VERSION = 2;

/** 파일에 넣지 않는 설정 (기기·계정마다 다른 것) */
const DEVICE_ONLY = ['activeAccountId', 'autoApply', 'apiBase'] as const;

export interface BackupData {
  settings: Record<string, unknown> | null;
  reading: ReadingItem[];
  records: LoanRecord[];
  watch: WatchItem[];
  /** 이력: 학원 커리큘럼 버전·책별 타임라인·학생 별명(이름·전화는 없음) */
  history?: { academy?: unknown[]; events?: unknown[]; students?: unknown[] } | null;
  /** 읽음 체크·읽은 사람 태그 (가족 데이터라 백업에 넣음) */
  reads?: ReadStore | null;
}

export interface BackupFile extends BackupData {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
}

export function buildBackup(d: BackupData, now = new Date()): BackupFile {
  const settings = d.settings ? { ...d.settings } : null;
  if (settings) for (const k of DEVICE_ONLY) delete settings[k];
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), settings, reading: d.reading, records: d.records, watch: d.watch, history: stripSecrets(d.history), ...(d.reads ? { reads: d.reads } : {}) };
}

/** 학생 정보에서 이름·전화 같은 값이 섞여 있으면 뺀다 (보관함에만 있어야 함) */
function stripSecrets(h: BackupData['history']): BackupData['history'] {
  if (!h) return null;
  const students = (h.students ?? []).map((x) => {
    const { name: _n, phone: _p, pPhone: _q, ...rest } = x as Record<string, unknown>;
    return rest;
  });
  return { academy: h.academy ?? [], events: h.events ?? [], students };
}

export const backupFileName = (todayIso: string) => `도서관-백업-${todayIso}.json`;

/** 파일 내용 확인. 이상하면 이유 한 줄을 던진다 */
export function parseBackup(text: string): BackupData {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error('백업 파일이 아니에요 (JSON 을 읽지 못함)');
  }
  // 예전(version 1) 내보내기는 app 표시가 없다
  if (o.app != null && o.app !== BACKUP_APP) throw new Error('이 앱의 백업 파일이 아니에요');
  if (!('reading' in o) && !('records' in o) && !('settings' in o)) throw new Error('백업 내용이 없어요');
  const arr = <T>(v: unknown, ok: (x: Record<string, unknown>) => boolean): T[] =>
    Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object' && ok(x as Record<string, unknown>)) as T[]) : [];
  const settings = o.settings && typeof o.settings === 'object' ? { ...(o.settings as Record<string, unknown>) } : null;
  if (settings) for (const k of DEVICE_ONLY) delete settings[k];
  return {
    settings,
    reading: arr<ReadingItem>(o.reading, (x) => typeof x.id === 'string' && typeof x.title === 'string'),
    records: arr<LoanRecord>(o.records, (x) => typeof x.title === 'string'),
    watch: arr<WatchItem>(o.watch, (x) => typeof x.isbn13 === 'string' && typeof x.title === 'string'),
    history: o.history && typeof o.history === 'object' ? stripSecrets(o.history as BackupData['history']) : null,
    reads: parseReads(o.reads),
  };
}

const bookKey = (b: { isbn13?: string | null; title: string }) => b.isbn13 || `t:${titleKey(b.title)}`;

function mergeBy<T>(mine: T[], theirs: T[], key: (x: T) => string): { list: T[]; added: number } {
  const seen = new Set(mine.map(key));
  const add = theirs.filter((x) => !seen.has(key(x)) && (seen.add(key(x)), true));
  return { list: [...mine, ...add], added: add.length };
}

export interface ImportResult {
  data: BackupData;
  added: { reading: number; records: number; watch: number };
}

export function applyBackup(mine: BackupData, file: BackupData, mode: 'merge' | 'overwrite'): ImportResult {
  if (mode === 'overwrite') {
    return {
      data: { settings: file.settings ? { ...(mine.settings ?? {}), ...file.settings } : mine.settings, reading: file.reading, records: file.records, watch: file.watch, history: file.history ?? mine.history, reads: file.reads ?? mine.reads ?? null },
      added: { reading: file.reading.length, records: file.records.length, watch: file.watch.length },
    };
  }
  // 합치기: 가져온 책은 내 목록 뒤에, 순서 번호를 이어서
  const maxOrder = Math.max(0, ...mine.reading.map((r) => r.order));
  const merged = mergeBy(mine.reading, file.reading, bookKey);
  const reading = { list: merged.list.map((r, i) => (i < mine.reading.length ? r : { ...r, order: maxOrder + 1 + i - mine.reading.length })), added: merged.added };
  const records = mergeBy(mine.records, file.records, (r) => r.id);
  const watch = mergeBy(mine.watch, file.watch, (w) => w.isbn13);
  return {
    data: { settings: mine.settings, reading: reading.list, records: records.list, watch: watch.list, history: mine.history ?? file.history, reads: file.reads ? mergeReads(mine.reads, file.reads) : (mine.reads ?? null) },
    added: { reading: reading.added, records: records.added, watch: watch.added },
  };
}
