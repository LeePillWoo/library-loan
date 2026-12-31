// 도서관 정보 자동 갱신 (순수 함수). 서버 cron(src/sources/libinfo-refresh.ts)이 홈페이지에서 모은 값을
// 앱이 받아 config 의 도서관 정보 위에 얹는다. 오늘 열었는지(영업중·곧 닫음·휴관), 다가오는 휴관, 내 도서관 휴관 알림.
import { isRegularClosedDay, isTemporarilyClosed, toIsoDate, weekdayName } from './libraries.ts';
import type { City, Library } from './types.ts';
import type { Notice } from './notify.ts';

/** 휴관 하루: [날짜, 사유] 또는 [날짜, 사유, 1] (1 = 열람실만 열고 자료실은 닫음 → 책은 못 빌림) */
export type ClosureTuple = [string, string] | [string, string, 1];

/** 도서관 한 곳의 최신 정보 (응답을 줄이려고 있는 값만 넣는다) */
export interface LibInfo {
  hours?: string;
  /** 휴관 안내 원문 */
  closed?: string;
  /** 정기 휴관 요일 ["월"] */
  days?: string[];
  addr?: string;
  tel?: string;
  /** 임시 휴관 안내. null 이면 홈페이지에서 확인했고 임시 휴관 아님, 없으면(undefined) 모름 */
  temp?: string | null;
  /** 오늘부터 앞으로 휴관일 (홈페이지 휴관 달력) */
  off?: ClosureTuple[];
  /** 휴관 달력을 확인한 달 (YYYY-MM). 이 달은 off 가 전부라고 본다 */
  months?: string[];
  /** 위도·경도 (길찾기) */
  geo?: [number, number];
}

export interface LibNotice {
  /** 관련 도서관 id. 비면 그 시 전체(공통) */
  libs: string[];
  city: City;
  title: string;
  date: string;
  url: string;
}

export interface LibInfoDoc {
  /** 마지막으로 홈페이지에서 새로 받은 때 (ISO). null 이면 아직 없음 */
  at: string | null;
  libs: Record<string, LibInfo>;
  notices: LibNotice[];
}

// ---------- 운영 시간 ----------

/** 분 단위 [여는 시각, 닫는 시각] */
export type Span = [number, number];
export interface OpenHours {
  /** 평일 */
  wd: Span | null;
  /** 주말 */
  we: Span | null;
}

const toMin = (h: string, m = '0') => Number(h) * 60 + Number(m);
export const hhmm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const RANGE = /(\d{1,2})(?::(\d{2})|시)?\s*[~∼-]\s*(\d{1,2})(?::(\d{2})|시)?/;
function firstRange(s: string): Span | null {
  const m = s.replace(/(\d{1,2})시/g, '$1:00').match(/(\d{1,2}):(\d{2})\s*[~∼-]\s*(\d{1,2}):(\d{2})/) ?? s.match(RANGE);
  if (!m) return null;
  const a = toMin(m[1]!, m[2] ?? '0');
  const b = toMin(m[3]!, m[4] ?? '0');
  return b > a ? [a, b] : null;
}

/** 책을 빌리는 자료실 쪽 구간을 고른다 ([열람실]·[어린이실]·[기타자료실] 말고) */
function loanSection(text: string): string {
  const parts = text.split(/(?=\[[^\]]+\])/).filter((p) => p.trim());
  if (parts.length < 2) return text;
  const label = (p: string) => p.match(/^\[([^\]]+)\]/)?.[1] ?? '';
  const pick =
    parts.find((p) => /대출|종합자료|임시자료/.test(label(p))) ??
    parts.find((p) => /자료실/.test(label(p)) && !/기타|어린이|열람/.test(label(p))) ??
    parts.find((p) => !/열람/.test(label(p)));
  return pick ?? text;
}

/**
 * 홈페이지 운영 시간 글 → 평일·주말 시각. 모르는 모양이면 null.
 * 예: "[관외대출실] 평일 09시~21시 / 주말 09시~17시", "화~금 : 09:00 ~ 22:00 토~일 : 09:00 ~ 18:00",
 *     "화, 수, 목, 금, 토 (09:00~18:00)", "09:00 ~ 22:00", "자료실 평일 09:00~21:00(어린이실 ~18:00), 주말 09:00~17:00"
 */
export function parseHours(text: string | null | undefined): OpenHours | null {
  if (!text) return null;
  const s = loanSection(text.replace(/\s+/g, ' '));
  const after = (re: RegExp) => {
    const i = s.search(re);
    return i >= 0 ? firstRange(s.slice(i)) : null;
  };
  const wd = after(/평일|월\s*~\s*[목금]|화\s*~\s*[목금]/);
  const we = after(/주말|토\s*~\s*일|토\s*,\s*일/);
  // 주말 시각이 안 적혀 있으면 평일 시각으로 짐작하지 않는다
  if (wd || we) return { wd: wd ?? we, we };
  const one = firstRange(s);
  return one ? { wd: one, we: one } : null;
}

/** 운영 시간 글에 적힌 요일 [일..토]. 요일 이야기가 없으면 null. "월~금 10:00~16:00" → 월~금만 true */
export function openWeekdays(text: string | null | undefined): boolean[] | null {
  const s = (text ?? '').replace(/공휴일|휴일|요일/g, '').replace(/평일/g, '월~금').replace(/주말/g, '토~일');
  const on = Array<boolean>(7).fill(false);
  for (const m of s.matchAll(/([월화수목금토일])(?:\s*[~∼-]\s*([월화수목금토일]))?/g)) {
    const from = '일월화수목금토'.indexOf(m[1]!);
    const to = m[2] ? '일월화수목금토'.indexOf(m[2]) : from;
    for (let d = from; ; d = (d + 1) % 7) {
      on[d] = true;
      if (d === to) break;
    }
  }
  return on.includes(true) ? on : null;
}

/** 요일 글 → ["월","일"] ("매주 월요일", "매주 월, 일요일", "매주 금요일(단, ...)") */
export function parseClosedDays(text: string | null | undefined): string[] | null {
  if (!text) return null;
  const m = text.match(/매주\s*([월화수목금토일](?:\s*[,·ㆍ]\s*[월화수목금토일])*)\s*요일/);
  if (!m) return null;
  return [...m[1]!.matchAll(/[월화수목금토일]/g)].map((x) => x[0]);
}

// ---------- 합치기 ----------

/** config 의 도서관에 최신 정보를 얹는다 (최신 값이 있는 칸만) */
export function applyInfo(lib: Library, info: LibInfo | undefined): Library {
  if (!info) return lib;
  const out: Library = { ...lib };
  if (info.addr) out.address = info.addr;
  if (info.tel) out.tel = info.tel;
  if (info.hours) out.hours = info.hours;
  if (info.closed) out.closedText = info.closed;
  if (info.days?.length) {
    // 요일이 바뀌었는데 원문이 안 왔으면 원문도 요일로 (예전 요일이 남지 않게)
    if (!info.closed && info.days.join() !== (lib.closedDays ?? []).join()) out.closedText = `매주 ${info.days.join('·')}요일`;
    out.closedDays = info.days;
  }
  if (info.temp) out.temporaryClosure = { from: null, until: null, note: info.temp };
  else if (info.temp === null) out.temporaryClosure = null;
  return out;
}

export function applyInfoAll(libs: Library[], doc: LibInfoDoc | null | undefined): Library[] {
  if (!doc?.at) return libs;
  return libs.map((l) => applyInfo(l, doc.libs[l.id]));
}

// ---------- 오늘 상태 ----------

export type OpenState = 'open' | 'closing' | 'before' | 'after' | 'closed';
export interface TodayStatus {
  state: OpenState;
  /** 배지 글: 영업중 / 곧 닫음 / 휴관 / 9:00 열어요 / 오늘 마감 */
  label: string;
  /** 자세히: "21:00까지", "정기휴관일" */
  detail: string;
}

/** 날짜가 해마다 같은 법정공휴일 (설·추석 같은 음력 날과 대체공휴일은 홈페이지 달력으로만 안다) */
const FIXED_HOLIDAYS = new Set(['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25']);

/** 이 날짜가 휴관인지: 임시 휴관 → 홈페이지 달력(확인한 달) → 정기 휴관 요일 → 법정공휴일(휴관 안내에 적힌 곳, 일요일 제외) */
export function closureOn(lib: Library, info: LibInfo | undefined, iso: string): { note: string; room: boolean } | null {
  const date = new Date(`${iso}T12:00:00`);
  if (isTemporarilyClosed(lib, date)) return { note: lib.temporaryClosure?.note || '임시 휴관', room: false };
  const hit = info?.off?.find((c) => c[0] === iso);
  if (hit) return { note: hit[1] || '휴관일', room: hit[2] === 1 };
  if (info?.months?.includes(iso.slice(0, 7))) return null;
  if (isRegularClosedDay(lib, date)) return { note: '정기 휴관일', room: false };
  // 새달 달력이 아직 안 올라왔을 때 (예: 1월 1일)
  if (FIXED_HOLIDAYS.has(iso.slice(5)) && date.getDay() !== 0 && /법정\s*공휴일/.test(lib.closedText ?? '')) return { note: '법정공휴일', room: false };
  return null;
}

/** 지금 열었는지. 운영 시간을 모르면(스마트도서관 등) 휴관만 알려 주고 나머지는 null */
export function todayStatus(lib: Library, info: LibInfo | undefined, now: Date = new Date(), soonMin = 60): TodayStatus | null {
  const iso = toIsoDate(now);
  const off = closureOn(lib, info, iso);
  if (off) return { state: 'closed', label: isTemporarilyClosed(lib, now) ? '임시 휴관' : '휴관', detail: off.room ? `${off.note} (자료실 휴관)` : off.note };
  const hours = parseHours(lib.hours);
  if (!hours) return null;
  // 휴관 요일을 따로 모르는 곳(안양 작은도서관)은 운영 시간에 적힌 요일로 본다
  if (!lib.closedDays && openWeekdays(lib.hours)?.[now.getDay()] === false) return { state: 'closed', label: '휴관', detail: '운영 요일이 아니에요' };
  // 공휴일에 여는지 적힌 곳이 없으면 열었다고 말하지 않는다
  if (FIXED_HOLIDAYS.has(iso.slice(5)) && !info?.months?.includes(iso.slice(0, 7)) && !/법정\s*공휴일/.test(lib.closedText ?? '')) return null;
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  const span = weekend ? hours.we : hours.wd;
  if (!span) return null;
  const t = now.getHours() * 60 + now.getMinutes();
  if (t < span[0]) return { state: 'before', label: `${hhmm(span[0])} 열어요`, detail: `${hhmm(span[0])}~${hhmm(span[1])}` };
  if (t >= span[1]) return { state: 'after', label: '오늘 마감', detail: `${hhmm(span[1])}에 닫았어요` };
  if (span[1] - t <= soonMin) return { state: 'closing', label: '곧 닫음', detail: `${hhmm(span[1])}에 닫아요` };
  return { state: 'open', label: '영업중', detail: `${hhmm(span[1])}까지` };
}

/** 오늘부터 days 일 안의 휴관일 (달력 + 확인 안 한 달은 정기 휴관 요일로) */
export function closuresAhead(lib: Library, info: LibInfo | undefined, todayIso: string, days = 14): Array<{ date: string; note: string; room: boolean; regular: boolean }> {
  const out: Array<{ date: string; note: string; room: boolean; regular: boolean }> = [];
  const base = new Date(`${todayIso}T12:00:00`);
  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = toIsoDate(d);
    const c = closureOn(lib, info, iso);
    if (c) out.push({ ...c, date: iso, regular: isRegularClosedDay(lib, d) && !/임시|공사/.test(c.note) });
  }
  return out;
}

export const dayLabel = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}(${weekdayName(new Date(`${iso}T12:00:00`).getDay())})`;

/** 관련 공지 (그 도서관 것 + 같은 시 공통), 최근 것부터 */
export function noticesFor(lib: Library, doc: LibInfoDoc | null | undefined, max = 4): LibNotice[] {
  return (doc?.notices ?? []).filter((n) => n.city === lib.city && (n.libs.length === 0 || n.libs.includes(lib.id))).slice(0, max);
}

/**
 * 내 도서관 휴관 알림: 임시 휴관, 또는 3일 안에 정기 휴관 요일이 아닌 휴관(공휴일·공사 등).
 * 열쇠로 같은 알림은 한 번만 (notify.ts dedupe).
 */
export function closureNotices(myIds: string[], libs: Library[], doc: LibInfoDoc | null | undefined, todayIso: string, ahead = 3): Notice[] {
  if (!doc?.at) return [];
  const out: Notice[] = [];
  for (const id of myIds) {
    const lib = libs.find((l) => l.id === id);
    if (!lib) continue;
    const info = doc.libs[id];
    if (lib.temporaryClosure && isTemporarilyClosed(lib, new Date(`${todayIso}T12:00:00`))) {
      out.push({ key: `libclosed:${id}:temp:${lib.temporaryClosure.note.slice(0, 20)}`, at: todayIso, title: `${lib.name} 임시 휴관`, text: lib.temporaryClosure.note, target: `libinfo:${id}` });
      continue;
    }
    const soon = closuresAhead(lib, info, todayIso, ahead + 1).filter((c) => !c.regular);
    if (!soon.length) continue;
    const first = soon[0]!;
    out.push({
      key: `libclosed:${id}:${first.date}`,
      at: todayIso,
      title: `${lib.name} ${first.date === todayIso ? '오늘' : dayLabel(first.date)} 휴관`,
      text: soon.map((c) => `${dayLabel(c.date)} ${c.note}${c.room ? '(열람실만 열어요)' : ''}`).join(' · '),
      target: `libinfo:${id}`,
    });
  }
  return out;
}

// ---------- 길찾기 ----------

/**
 * 지도 앱으로 길찾기. 앱(안드로이드)은 geo: 주소 → 설치된 지도 앱(카카오맵·네이버 지도·구글 지도)을 고르게 한다.
 * 웹은 카카오맵 웹 검색.
 */
export function mapLink(lib: Library, info: LibInfo | undefined, native: boolean): string | null {
  const q = lib.address ? `${lib.address.replace(/\s*\([^)]*\)\s*$/, '')}` : null;
  const geo = info?.geo;
  if (native) {
    if (geo) return `geo:${geo[0]},${geo[1]}?q=${geo[0]},${geo[1]}(${encodeURIComponent(lib.name)})`;
    return q ? `geo:0,0?q=${encodeURIComponent(q)}` : null;
  }
  if (geo) return `https://map.kakao.com/link/map/${encodeURIComponent(lib.name)},${geo[0]},${geo[1]}`;
  return q ? `https://map.kakao.com/?q=${encodeURIComponent(q)}` : null;
}
