// 백업·가족 공유 파일 (순수 함수). 로그인 정보(계정·세션·비밀번호)와 신청 기록은 넣지 않는다.
// 합치기: 내 설정은 그대로 두고 없는 책·기록만 더한다(같은 책인지 확실하지 않으면 둘 다 남김). 덮어쓰기: 파일 내용으로 바꾼다.
import type { LoanRecord } from './quota.ts';
import type { ReadingItem } from './schedule.ts';
import type { WatchItem } from './notify.ts';
import { sameTitle, surelySame, titleIndexKeys } from './same-book.ts';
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
    records: arr<LoanRecord>(o.records, (x) => typeof x.title === 'string').map((r) => (r.id ? r : { ...r, id: `b-${r.kind}-${r.libraryId}-${r.requestedAt}-${r.title}` })),
    watch: arr<WatchItem>(o.watch, (x) => typeof x.isbn13 === 'string' && typeof x.title === 'string'),
    history: o.history && typeof o.history === 'object' ? stripSecrets(o.history as BackupData['history']) : null,
    reads: parseReads(o.reads),
  };
}

/**
 * 읽을 목록 합치기. 확실히 같은 책(same-book.ts surelySame)만 한 번 두고, 조금이라도 모르면 둘 다 남긴다.
 * 2주 연속 책의 둘째 주 항목은 첫 주 항목을 따라간다(첫 주를 더했을 때만 같이 더함).
 */
function mergeReading(mine: ReadingItem[], theirs: ReadingItem[]): { list: ReadingItem[]; added: number } {
  const list = [...mine];
  const ids = new Set(mine.map((r) => r.id));
  // 제목·ISBN·id 가 겹칠 수 있는 것끼리만 견준다
  const near = new Map<string, ReadingItem[]>();
  const keys = (r: ReadingItem) => [`id:${r.id}`, ...(r.isbn13 ? [`i:${r.isbn13}`] : []), ...titleIndexKeys(r.title).map((k) => `t:${k}`)];
  const index = (r: ReadingItem) => keys(r).forEach((k) => near.set(k, [...(near.get(k) ?? []), r]));
  mine.forEach(index);
  // 같은 폰에서 만든 같은 항목은 그 뒤 제목을 조금 고쳤어도 하나
  const same = (a: ReadingItem, b: ReadingItem) => surelySame(a, b) || (a.id === b.id && sameTitle(a.title, b.title));
  const fileIds = new Set(theirs.map((r) => r.id));
  const isSecond = (r: ReadingItem) => r.pair?.part === 2 && r.pair.otherId !== r.id && fileIds.has(r.pair.otherId);
  const newIds = new Map<string, string>();
  const add = (r: ReadingItem) => {
    let id = r.id;
    while (ids.has(id)) id += '-b';
    ids.add(id);
    newIds.set(r.id, id);
  };
  const picked = new Set<ReadingItem>();
  for (const r of theirs) {
    if (isSecond(r) || keys(r).some((k) => near.get(k)?.some((x) => same(x, r)))) continue;
    add(r);
    picked.add(r);
    index(r);
  }
  for (const r of theirs) {
    if (!isSecond(r) || !newIds.has(r.pair!.otherId)) continue;
    add(r);
    picked.add(r);
  }
  for (const r of theirs) {
    if (!picked.has(r)) continue;
    const other = r.pair && newIds.get(r.pair.otherId);
    list.push({ ...r, id: newIds.get(r.id)!, ...(r.pair ? { pair: other ? { ...r.pair, otherId: other } : null } : {}) });
  }
  return { list, added: picked.size };
}

function mergeBy<T>(mine: T[], theirs: T[], key: (x: T) => string): { list: T[]; added: number } {
  const seen = new Set(mine.map(key));
  const add = theirs.filter((x) => !seen.has(key(x)) && (seen.add(key(x)), true));
  return { list: [...mine, ...add], added: add.length };
}

/** 커리큘럼 판·책 이력: 내 것에 없는 것만 더한다 (내용이 똑같으면 한 번, 최근 것 먼저) */
function mergeHistory(mine: BackupData['history'], file: BackupData['history']): BackupData['history'] {
  if (!mine || !file) return mine ?? file;
  const at = (x: unknown) => String((x as { at?: unknown } | null)?.at ?? '');
  const join = (a: unknown[] = [], b: unknown[] = []) => {
    const seen = new Set(a.map((x) => JSON.stringify(x)));
    const add = b.filter((x) => !seen.has(JSON.stringify(x)) && seen.add(JSON.stringify(x)));
    return add.length ? [...a, ...add].sort((x, y) => at(y).localeCompare(at(x))) : a;
  };
  return { academy: join(mine.academy, file.academy), events: join(mine.events, file.events), students: mine.students?.length ? mine.students : file.students };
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
  const merged = mergeReading(mine.reading, file.reading);
  const reading = { list: merged.list.map((r, i) => (i < mine.reading.length ? r : { ...r, order: maxOrder + 1 + i - mine.reading.length })), added: merged.added };
  const records = mergeBy(mine.records, file.records, (r) => r.id);
  const watch = mergeBy(mine.watch, file.watch, (w) => w.isbn13);
  return {
    data: { settings: mine.settings, reading: reading.list, records: records.list, watch: watch.list, history: mergeHistory(mine.history, file.history), reads: file.reads ? mergeReads(mine.reads, file.reads) : (mine.reads ?? null) },
    added: { reading: reading.added, records: records.added, watch: watch.added },
  };
}
