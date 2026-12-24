// 도서관 정보 자동 갱신: Workers cron(10분마다)이 부르면 '할 때가 된 일'을 몇 개씩만 한다.
// - 안양 소개 첫 화면(주소·이용시간·휴관 요일·임시휴관), 의왕 도서관 지도(공공·작은): 3일마다
// - 도서관별 휴관 달력 이번 달·공지 목록 1쪽: 하루 한 번 (한국 시각 4시 넘어서). 15일부터 다음 달 달력도 3일마다
// 하루 25쪽 안팎(많은 날 47쪽). 요청은 politeFetch(사이트별 0.8초 간격)로 한 줄로, 실패하면 1시간 뒤 다시.
// 결과는 KV 한 열쇠(libinfo:v1)에 상태째 두고, /api/libinfo 는 serveDoc 으로 줄여서 내보낸다.
import { libraryById, LIBRARIES } from '../core/libraries.ts';
import { parseClosedDays, type ClosureTuple, type LibInfo, type LibInfoDoc, type LibNotice } from '../core/libinfo.ts';
import type { City, Library } from '../core/types.ts';
import {
  ANYANG_BASE,
  anyangNoticeUrl,
  isCalendarPage,
  isClosureNotice,
  parseAnyangIndex,
  parseCalendar,
  parseNoticeList,
  parseUiwangMap,
  UIWANG_BASE,
  uiwangNoticeUrl,
  type CalendarDay,
  type NoticeRow,
} from './libinfo.ts';
import { politeFetch, type FetchFn } from './polite.ts';

/** Workers KV 와 같은 모양 (Node 는 파일로 흉내) */
export interface KvLike {
  get(key: string, opts?: { type?: 'text'; cacheTtl?: number }): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
export const LIBINFO_KEY = 'libinfo:v1';

export const ANYANG_CODES: Record<string, string> = {
  MA: 'anyang-seoksu',
  MI: 'anyang-manan',
  MH: 'anyang-samdeok',
  ME: 'anyang-bakdal',
  MO: 'anyang-keunsaem',
  MB: 'anyang-pyeongchon',
  MG: 'anyang-gwanyang',
  MC: 'anyang-bisan',
  MD: 'anyang-hogye',
  MJ: 'anyang-children',
  MF: 'anyang-beolmal',
};
/** 의왕 공공도서관: 지도 코드 → [id, 홈페이지 경로, 도서관일정 메뉴 번호] */
export const UIWANG_PUBLIC: Record<string, [string, string, string]> = {
  MA: ['uiwang-jungang', 'jungang', '10119'],
  MB: ['uiwang-naeson', 'naeson', '10260'],
  MC: ['uiwang-global', 'global', '10396'],
  MJ: ['uiwang-poil', 'poil', '10533'],
  MK: ['uiwang-baegun', 'baegun', '10668'],
};
export const UIWANG_SMALL: Record<string, string> = {
  MF: 'uiwang-naeson-chaek',
  ME: 'uiwang-bugok',
  NH: 'uiwang-oktalsaem',
  MD: 'uiwang-ojeon',
  ML: 'uiwang-wangsong',
  MH: 'uiwang-cheonggye-sup',
  MG: 'uiwang-cheonggye-cham',
};

interface Base {
  hours?: string;
  closed?: string;
  days?: string[];
  addr?: string;
  tel?: string;
  temp?: string | null;
  geo?: [number, number];
}
interface JobState {
  ok?: string;
  tried?: string;
  err?: string;
}
export interface LibInfoState {
  v: 1;
  /** 마지막으로 새 값을 받은 때 */
  at: string | null;
  libs: Record<string, { base?: Base; cal?: Record<string, CalendarDay[]> }>;
  notices: Partial<Record<City, LibNotice[]>>;
  jobs: Record<string, JobState>;
}
export const emptyState = (): LibInfoState => ({ v: 1, at: null, libs: {}, notices: {}, jobs: {} });

// ---------- 한국 시각 ----------
const KST = 9 * 3600e3;
export function kst(now: Date) {
  const d = new Date(now.getTime() + KST);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), month: iso.slice(0, 7), day: d.getUTCDate(), hour: d.getUTCHours() };
}
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

// ---------- 할 일 ----------
type Kind = 'info' | 'daily';
export interface Job {
  id: string;
  kind: Kind;
  url: string;
  apply(html: string, s: LibInfoState): void;
}

const closuresTuple = (d: CalendarDay): ClosureTuple => (d.room ? [d.date, d.note, 1] : [d.date, d.note]);
const libOf = (s: LibInfoState, id: string) => (s.libs[id] ??= {});

function setBase(s: LibInfoState, id: string, b: Base) {
  const clean: Base = {};
  for (const [k, v] of Object.entries(b)) if (v !== undefined && v !== '') (clean as Record<string, unknown>)[k] = v;
  libOf(s, id).base = clean;
}

function calendarJob(id: string, jobId: string, url: string, month: string, kind: Kind): Job {
  return {
    id: jobId,
    kind,
    url,
    apply(html, s) {
      if (!isCalendarPage(html)) throw new Error('달력 화면이 아니에요');
      const days = parseCalendar(html).filter((d) => d.date.startsWith(month));
      (libOf(s, id).cal ??= {})[month] = days;
    },
  };
}

/** 공지 머리말·제목 → 관련 도서관 (공통이면 제목에 나온 도서관, 없으면 시 전체) */
export function noticeLibs(row: NoticeRow, city: City, libs: Library[] = LIBRARIES): string[] {
  const squash = (x: string) => x.replace(/[\s()·ㆍ,]/g, '');
  const pool = libs.filter((l) => l.city === city && l.kind !== 'smart');
  const short = (l: Library) => squash(l.name.replace(/^의왕\s*/, '').replace(/\(.*?\)/g, '').replace(/(작은)?도서관$/, ''));
  const out = new Set<string>();
  const tag = squash(row.tag);
  if (tag && tag !== '공통') {
    const hit = pool.filter((l) => short(l).startsWith(tag) || tag.startsWith(short(l)));
    const pub = hit.filter((l) => l.kind === 'public');
    for (const l of pub.length ? pub : hit) out.add(l.id);
  }
  const title = squash(row.title);
  for (const l of pool.filter((x) => x.kind === 'public')) {
    const k = short(l);
    // "내손ㆍ포일ㆍ백운도서관" 처럼 앞 두 글자로 줄여 쓰기도 한다 ('안양'은 모든 제목에 나와서 뺌)
    if (title.includes(k) || (k.length > 2 && k.slice(0, 2) !== '안양' && title.includes(k.slice(0, 2)))) out.add(l.id);
  }
  return [...out];
}

function noticeJob(city: City, url: string, detail: (idx: string) => string): Job {
  return {
    id: `${city}-notices`,
    kind: 'daily',
    url,
    apply(html, s) {
      const rows = parseNoticeList(html);
      if (!rows.length && !/<tbody[\s\S]*?없습니다/.test(html)) throw new Error('공지 목록이 아니에요');
      s.notices[city] = rows
        .filter((r) => isClosureNotice(r.title))
        .slice(0, 8)
        .map((r) => ({ libs: noticeLibs(r, city), city, title: r.title, date: r.date, url: detail(r.postIdx) }));
    },
  };
}

/** 지금 할 수 있는 일 전체 (오늘 날짜 기준 달력 달) */
export function allJobs(now: Date, state: LibInfoState): Job[] {
  const { month, day } = kst(now);
  const months = day >= 15 ? [month, nextMonth(month)] : [month];
  const jobs: Job[] = [];
  jobs.push({
    id: 'anyang-index',
    kind: 'info',
    url: `${ANYANG_BASE}/intro/index.do`,
    apply(html, s) {
      const rows = parseAnyangIndex(html);
      if (rows.length < 5) throw new Error('도서관 소개를 못 읽었어요');
      for (const r of rows) {
        const lib = LIBRARIES.find((l) => l.city === 'anyang' && l.kind === 'public' && (l.siteName === r.name || l.name === r.name));
        if (!lib) continue;
        // 휴관 안내 원문은 config 것(법정공휴일 포함)을 두고 요일만 갱신
        setBase(s, lib.id, { hours: r.hours ?? undefined, days: parseClosedDays(r.closed) ?? undefined, addr: r.addr ?? undefined, tel: r.tel ?? undefined, temp: r.temp });
      }
    },
  });
  for (const [path, ids] of [
    ['/jungang/menu/10049/program/30014/libraryMap.do', UIWANG_PUBLIC],
    ['/jungang/menu/10050/program/30015/smallLibraryMap.do', UIWANG_SMALL],
  ] as const) {
    const small = ids === UIWANG_SMALL;
    jobs.push({
      id: small ? 'uiwang-small-map' : 'uiwang-map',
      kind: 'info',
      url: `${UIWANG_BASE}${path}`,
      apply(html, s) {
        const rows = parseUiwangMap(html);
        if (!rows.length) throw new Error('도서관 지도를 못 읽었어요');
        for (const r of rows) {
          const entry = (ids as Record<string, string | [string, string, string]>)[r.code ?? ''];
          const id = Array.isArray(entry) ? entry[0] : entry;
          if (!id) continue;
          // 공공도서관 운영 시간·휴관은 지도 글이 거칠어서(자료실 구분 없음) config 것을 쓴다. 작은도서관은 지도 값이 정확
          setBase(s, id, small ? { hours: r.hours ?? undefined, closed: r.closed ?? undefined, days: parseClosedDays(r.closed) ?? undefined, addr: r.addr ?? undefined, tel: r.tel ?? undefined, geo: r.geo } : { addr: r.addr ?? undefined, tel: r.tel ?? undefined, geo: r.geo });
        }
      },
    });
  }
  for (const m of months) {
    // 이번 달은 매일, 다음 달은 3일마다 (잘 안 바뀜)
    const kind: Kind = m === month ? 'daily' : 'info';
    for (const [code, id] of Object.entries(ANYANG_CODES)) {
      // 오래 쉬는 곳(임시휴관)은 달력을 안 본다
      if (state.libs[id]?.base?.temp) continue;
      jobs.push(calendarJob(id, `cal:${id}:${m}`, `${ANYANG_BASE}/intro/menu/10041/program/30019/calendar.do?manageCd=${code}&searchMonth=${m}`, m, kind));
    }
    for (const [id, path, menu] of Object.values(UIWANG_PUBLIC)) jobs.push(calendarJob(id, `cal:${id}:${m}`, `${UIWANG_BASE}/${path}/menu/${menu}/program/30020/calendar.do?searchMonth=${m}`, m, kind));
    for (const [code, id] of Object.entries(UIWANG_SMALL)) jobs.push(calendarJob(id, `cal:${id}:${m}`, `${UIWANG_BASE}/small/menu/10738/program/30065/calendar.do?manageCd=${code}&searchMonth=${m}`, m, kind));
  }
  jobs.push(noticeJob('anyang', `${ANYANG_BASE}/intro/menu/10037/bbs/20001/bbsPostList.do`, anyangNoticeUrl));
  jobs.push(noticeJob('uiwang', `${UIWANG_BASE}/jungang/menu/10118/bbs/20001/bbsPostList.do?searchManageCdAll=Y`, uiwangNoticeUrl));
  return jobs;
}

const INFO_MAX_AGE = 3 * 86400e3;
const RETRY_MS = 3600e3;

/** 할 때가 된 일인지: 정보는 3일, 나머지는 한국 날짜로 하루 한 번(4시 넘어서). 실패하면 1시간 뒤 */
export function isDue(job: Job, st: JobState | undefined, now: Date): boolean {
  if (st?.tried && (!st.ok || st.tried > st.ok) && now.getTime() - Date.parse(st.tried) < RETRY_MS) return false;
  if (!st?.ok) return true;
  if (job.kind === 'info') return now.getTime() - Date.parse(st.ok) >= INFO_MAX_AGE;
  const k = kst(now);
  return kst(new Date(st.ok)).date < k.date && k.hour >= 4;
}

/** 지난 달 달력·없어진 일 기록 지우기 */
function prune(s: LibInfoState, now: Date, jobs: Job[]) {
  const { month } = kst(now);
  for (const lib of Object.values(s.libs)) for (const m of Object.keys(lib.cal ?? {})) if (m < month) delete lib.cal![m];
  const ids = new Set(jobs.map((j) => j.id));
  for (const id of Object.keys(s.jobs)) if (!ids.has(id)) delete s.jobs[id];
}

export interface RunResult {
  ran: string[];
  failed: Array<[string, string]>;
  changed: boolean;
}

/** 할 때가 된 일을 budget 개까지 하고 KV 에 한 번 쓴다 */
export async function refreshLibInfo(kv: KvLike, opts: { now?: Date; fetchFn?: FetchFn; budget?: number } = {}): Promise<RunResult> {
  const now = opts.now ?? new Date();
  const fetchFn = opts.fetchFn ?? politeFetch;
  const raw = await kv.get(LIBINFO_KEY);
  const state: LibInfoState = raw ? (JSON.parse(raw) as LibInfoState) : emptyState();
  const jobs = allJobs(now, state);
  const due = jobs.filter((j) => isDue(j, state.jobs[j.id], now)).slice(0, opts.budget ?? 4);
  const result: RunResult = { ran: [], failed: [], changed: false };
  for (const job of due) {
    const at = now.toISOString();
    try {
      const res = await fetchFn(job.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      job.apply(await res.text(), state);
      state.jobs[job.id] = { ok: at };
      state.at = at;
      result.ran.push(job.id);
    } catch (e) {
      state.jobs[job.id] = { ...state.jobs[job.id], tried: at, err: (e as Error).message.slice(0, 80) };
      result.failed.push([job.id, (e as Error).message]);
    }
  }
  if (due.length) {
    prune(state, now, jobs);
    await kv.put(LIBINFO_KEY, JSON.stringify(state));
    result.changed = true;
  }
  return result;
}

/** 저장된 상태 → 앱에 보낼 문서 (오늘부터 휴관일만, 비어 있는 칸은 뺌) */
export function serveDoc(state: LibInfoState | null, now: Date = new Date()): LibInfoDoc {
  if (!state?.at) return { at: null, libs: {}, notices: [] };
  const today = kst(now).date;
  const libs: Record<string, LibInfo> = {};
  for (const [id, v] of Object.entries(state.libs)) {
    if (!libraryById(id)) continue;
    const info: LibInfo = { ...v.base };
    const months = Object.entries(v.cal ?? {}).filter(([, days]) => days.length);
    if (months.length) {
      info.months = months.map(([m]) => m).sort();
      const off = months.flatMap(([, days]) => days).filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date));
      if (off.length) info.off = off.map(closuresTuple);
    }
    if (Object.keys(info).length) libs[id] = info;
  }
  const notices = [...(state.notices.anyang ?? []), ...(state.notices.uiwang ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  return { at: state.at, libs, notices };
}
