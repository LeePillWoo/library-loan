// 학원 커리큘럼 사이트(book.imsc21.com) 응답 → 주별 책, 바뀐 점, 이력.
// 요청은 폰에서만(네이티브 HTTP) 한다. 학생 이름·부모님 전화는 폰 보관함(키스토어)에만 두고 여기로는 오지 않는다.
// 응답 모양(사이트 main-*.js 의 inputValue): { crcl: [{ size, result: { className, title, author, publisher, imgURL,
//   classDate: 'MMDD' | null, year, weekDate, itemId, amount, saleStatus, promotionFlag } }], nextYear, nextStartDate: 'MMDD', nextCourse, error? }
// classDate 가 없으면 '{nextYear}년 {weekDate} 주차' → nextStartDate 부터 (주차-1)×7일.
import { otherVolume, sameTitle } from './same-book.ts';

export interface AcademyItem {
  className?: string | null;
  title: string;
  author?: string | null;
  publisher?: string | null;
  imgURL?: string | null;
  classDate?: string | null;
  year?: string | number | null;
  weekDate?: string | number | null;
  itemId?: string | number | null;
  amount?: string | null;
  saleStatus?: string | null;
  promotionFlag?: boolean | null;
}
export interface AcademyResponse {
  error?: string | null;
  crcl?: Array<{ size?: number; result: AcademyItem }>;
  nextYear?: string | number | null;
  nextStartDate?: string | null;
  nextCourse?: string | null;
}

export const ACADEMY_ERRORS: Record<string, string> = {
  error1: '핸드폰 번호를 정확히 입력해 주세요',
  error2: '검색 결과가 없어요. 학생 이름과 전화번호를 확인해 주세요',
  error3: '커리큘럼이 여러 개예요. 학원에 문의해 주세요',
  error4: '학생 정보가 2개 이상이에요. 학원에 문의해 주세요',
  error5: '등록된 커리큘럼이 없어요',
};

export interface AcademyWeek {
  classDate: string;
  title: string;
  author: string | null;
  publisher: string | null;
  cover: string | null;
  amount: string | null;
  className: string | null;
  /** 학년도가 바뀌는 다음 과정 */
  next: boolean;
}

export interface AcademyBook {
  title: string;
  author: string | null;
  publisher: string | null;
  cover: string | null;
  amount: string | null;
  classDate: string;
  classDates: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}
const clean = (s: unknown) => (s == null ? null : String(s).replace(/\s+/g, ' ').trim() || null);

/** 다음 과정 시작일 (YYYY-MM-DD) */
export const nextStartOf = (data: AcademyResponse): string | null =>
  data.nextYear && data.nextStartDate && /^\d{4}$/.test(data.nextStartDate) ? `${data.nextYear}-${data.nextStartDate.slice(0, 2)}-${data.nextStartDate.slice(2, 4)}` : null;

/** 한 행의 수업일: classDate+year, 없으면 다음 과정 시작일부터 (주차-1)×7일 */
export function rowClassDate(r: AcademyItem, nextStart: string | null): string | null {
  if (r.classDate && /^\d{4}$/.test(r.classDate) && r.year) return `${r.year}-${r.classDate.slice(0, 2)}-${r.classDate.slice(2, 4)}`;
  if (nextStart && r.weekDate != null) {
    const w = parseInt(String(r.weekDate), 10);
    if (w >= 1) return addDays(nextStart, (w - 1) * 7);
  }
  return null;
}

/** 책 없는 행인지 (itemId "0" = 테스트·휴강 등, 또는 제목 없음). 이런 주는 academy-gaps.ts 가 빈 칸으로 보여 준다 */
export const isEmptyRow = (r: AcademyItem) => String(r.itemId ?? '') === '0' || !clean(r.title);

/** 응답 → 주별 책 (책 없는 행은 뺌, 빈 칸 안내는 academyGaps) */
export function academyWeeks(data: AcademyResponse): AcademyWeek[] {
  if (data.error) throw new Error(ACADEMY_ERRORS[data.error] ?? `학원 사이트 오류 (${data.error})`);
  const out: AcademyWeek[] = [];
  const nextStart = nextStartOf(data);
  for (const c of data.crcl ?? []) {
    const r = c.result;
    if (!r || isEmptyRow(r)) continue;
    const classDate = rowClassDate(r, nextStart);
    if (!classDate) continue;
    out.push({
      classDate,
      title: clean(r.title)!,
      author: clean(r.author),
      publisher: clean(r.publisher),
      cover: clean(r.imgURL),
      amount: clean(r.amount),
      className: clean(r.className),
      next: !r.classDate,
    });
  }
  return out.sort((a, b) => a.classDate.localeCompare(b.classDate));
}

const key = (t: string) => t.replace(/\(\s*\d\s*\/\s*\d\s*\)/g, '').replace(/[\s·.,:;!?'"()\-]/g, '').toLowerCase();

/** 주별 → 책 (같은 책이 이어지는 주는 하나로, '(1/2)' 표시는 뗌) */
export function academyBooks(weeks: AcademyWeek[]): AcademyBook[] {
  const out: AcademyBook[] = [];
  for (const w of weeks) {
    const k = key(w.title);
    const same = out.find((b) => key(b.title) === k);
    if (same) {
      same.classDates.push(w.classDate);
      continue;
    }
    out.push({ title: w.title.replace(/\s*\(\s*\d\s*\/\s*\d\s*\)\s*$/, ''), author: w.author, publisher: w.publisher, cover: w.cover, amount: w.amount, classDate: w.classDate, classDates: [w.classDate] });
  }
  return out;
}

/** 비교용 정규화 + 해시 (같으면 아무것도 안 함) */
export function academyHash(books: AcademyBook[]): string {
  const norm = books.map((b) => [key(b.title), (b.author ?? '').replace(/\s/g, ''), (b.publisher ?? '').replace(/\s/g, ''), b.classDates.join(',')].join('|')).sort().join('\n');
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < norm.length; i++) {
    h1 = Math.imul(h1 ^ norm.charCodeAt(i), 16777619) >>> 0;
    h2 = (h2 * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return `${h1.toString(16)}${h2.toString(16)}`;
}

export interface AcademyDiff {
  added: AcademyBook[];
  removed: AcademyBook[];
  /** 수업일이 바뀐 책 (나눠 읽는 책은 둘째 주만 바뀐 것도). from·to 는 처음으로 달라진 날 */
  moved: Array<{ book: AcademyBook; from: string; to: string }>;
  /** 같은 수업일에 다른 책으로 바뀜 */
  replaced: Array<{ classDate: string; from: AcademyBook; to: AcademyBook }>;
}

/** 처음으로 달라진 수업일. 주가 늘거나 줄었으면 마지막 수업일끼리 */
function changedDate(prev: string[], next: string[]): { from: string; to: string } {
  const i = prev.findIndex((d, n) => next[n] !== undefined && next[n] !== d);
  return i >= 0 ? { from: prev[i]!, to: next[i]! } : { from: prev[prev.length - 1]!, to: next[next.length - 1]! };
}

export function diffAcademy(prev: AcademyBook[], next: AcademyBook[]): AcademyDiff {
  const pk = new Map(prev.map((b) => [key(b.title), b]));
  const nk = new Map(next.map((b) => [key(b.title), b]));
  const added = next.filter((b) => !pk.has(key(b.title)));
  const removed = prev.filter((b) => !nk.has(key(b.title)));
  const moved = next
    .filter((b) => pk.has(key(b.title)) && pk.get(key(b.title))!.classDates.join() !== b.classDates.join())
    .map((b) => ({ book: b, ...changedDate(pk.get(key(b.title))!.classDates, b.classDates) }));
  const replaced: AcademyDiff['replaced'] = [];
  for (const a of added) {
    const r = removed.find((x) => x.classDate === a.classDate);
    if (r) replaced.push({ classDate: a.classDate, from: r, to: a });
  }
  return {
    added: added.filter((a) => !replaced.some((r) => r.to === a)),
    removed: removed.filter((x) => !replaced.some((r) => r.from === x)),
    moved,
    replaced,
  };
}

export const diffEmpty = (d: AcademyDiff) => !d.added.length && !d.removed.length && !d.moved.length && !d.replaced.length;

/** "2권 추가, 1권 날짜 변경" */
export function diffSummary(d: AcademyDiff): string {
  const parts = [
    d.added.length ? `${d.added.length}권 추가` : '',
    d.replaced.length ? `${d.replaced.length}권 바뀜` : '',
    d.moved.length ? `${d.moved.length}권 날짜 변경` : '',
    d.removed.length ? `${d.removed.length}권 빠짐` : '',
  ].filter(Boolean);
  return parts.join(', ') || '바뀐 것 없음';
}

// ---------- 시즌 알림 ----------
// 다음 시즌 커리큘럼은 시작 1~2주 전에 나온다. 매일 사이트를 조회하지 않고, 시작일만 계산해 알림을 띄운다.

/** 다음 시즌 시작일: 응답의 nextYear+nextStartDate 가 지금 커리큘럼 마지막 수업 뒤면 그것, 아니면 마지막 수업 다음 토요일 */
export function nextSeasonStart(lastClassDate: string | null, next: { nextYear?: string | number | null; nextStartDate?: string | null } | null): string | null {
  const given = next?.nextYear && next.nextStartDate && /^\d{4}$/.test(next.nextStartDate) ? `${next.nextYear}-${next.nextStartDate.slice(0, 2)}-${next.nextStartDate.slice(2, 4)}` : null;
  if (given && (!lastClassDate || given > lastClassDate)) return given;
  if (!lastClassDate) return null;
  const [y, m, d] = lastClassDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return addDays(lastClassDate, ((6 - dow + 7) % 7) || 7);
}

export type SeasonAlert = 'first' | 'again' | 'last';

/**
 * 오늘 띄울 시즌 알림. 시작 14일 전 첫 알림, 확인했는데 새 커리큘럼이 아니면 3일 뒤(11일 전) 한 번 더, 7일 전 마지막.
 * sent: 이 시즌에 이미 보낸 것. 새 커리큘럼을 가져오면 시작일이 바뀌어 sent 가 비워진다(부르는 쪽).
 */
export function seasonAlertDue(start: string | null, today: string, sent: SeasonAlert[]): SeasonAlert | null {
  if (!start || today >= start) return null;
  const days = Math.round((Date.parse(`${start}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days <= 7) return sent.includes('last') ? null : 'last';
  if (days <= 11 && sent.includes('first')) return sent.includes('again') ? null : 'again';
  if (days <= 14 && !sent.includes('first')) return 'first';
  return null;
}

// ---------- 읽을 목록에 반영 ----------

export interface ListItemLike {
  id: string;
  title: string;
  isbn13?: string | null;
  needBy?: string | null;
  classDates?: string[];
  source?: { kind: 'academy'; studentId: string } | { kind: string } | null;
  flag?: string | null;
  done?: boolean;
  /** 2주 나눠 읽는 책의 둘째 주 분(part 2)은 따로 신청하는 같은 책 (twoweek.ts) */
  pair?: { part: 1 | 2; otherId: string } | null;
}

/**
 * 바뀐 점을 읽을 목록에 반영할 계획. 이미 신청·대출한 책(applied)은 바꾸지 않고 표시만.
 * - 날짜 바뀜: 신청 전이면 날짜를 바꾸고, 신청했으면 '커리큘럼이 바뀌었어요'
 * - 빠짐: 지우지 않고 '커리큘럼에서 빠짐'
 * - 추가·바뀐 책: 새로 넣을 책 목록으로 (화면에서 검색·확인 후 넣음)
 */
export function planAcademyUpdate<T extends ListItemLike>(
  items: T[],
  studentId: string,
  diff: AcademyDiff,
  applied: (item: T) => boolean,
): { updates: Array<{ id: string; patch: Partial<ListItemLike> }>; toAdd: AcademyBook[] } {
  // 둘째 주 분(part 2)은 첫 주 항목을 따라 twoweek.ts 가 맞춘다
  const mine = items.filter((i) => i.source?.kind === 'academy' && 'studentId' in i.source && i.source.studentId === studentId && !i.done && i.pair?.part !== 2);
  const find = (b: AcademyBook) => mine.find((i) => key(i.title) === key(b.title)) ?? mine.find((i) => (i.classDates ?? []).includes(b.classDate) && nearTitle(b.title, i.title, key(i.title)));
  const updates: Array<{ id: string; patch: Partial<ListItemLike> }> = [];
  for (const m of diff.moved) {
    const it = find(m.book);
    if (!it) continue;
    const firstSame = it.needBy === m.book.classDate;
    // 신청한 책이라도 첫 수업일이 그대로면 둘째 주 날짜는 맞춘다 (둘째 주 분은 따로 신청하므로)
    if (applied(it)) updates.push({ id: it.id, patch: { flag: `커리큘럼이 바뀌었어요: 수업 ${m.from.slice(5)} → ${m.to.slice(5)}`, ...(firstSame ? { classDates: m.book.classDates } : {}) } });
    else updates.push({ id: it.id, patch: { ...(firstSame ? {} : { needBy: m.book.classDate }), classDates: m.book.classDates, flag: null } });
  }
  for (const r of diff.removed) {
    const it = find(r);
    if (it) updates.push({ id: it.id, patch: { flag: '커리큘럼에서 빠짐' } });
  }
  for (const r of diff.replaced) {
    const it = find(r.from);
    if (it) updates.push({ id: it.id, patch: { flag: applied(it) ? `커리큘럼이 바뀌었어요: ${r.to.title} 로 바뀜` : '커리큘럼에서 빠짐 (다른 책으로 바뀜)' } });
  }
  return { updates, toAdd: [...diff.added, ...diff.replaced.map((r) => r.to)] };
}

// ---------- 지난 수업·읽을 목록에 없는 책·사람이 지운 책 ----------

/** 수업일이 모두 지난 책은 담지 않는다 (마지막 수업일이 오늘이면 포함) */
export function splitPast<B extends { classDates: string[] }>(books: B[], today: string): { upcoming: B[]; past: number } {
  const upcoming = books.filter((b) => (b.classDates[b.classDates.length - 1] ?? '') >= today);
  return { upcoming, past: books.length - upcoming.length };
}
export const pastNote = (n: number) => (n ? `지난 수업 ${n}권은 뺐어요` : '');

/** 사람이 읽을 목록에서 지운 학원 책. 다음부터 자동 반영(새 책 담기)에서 빼고, '다시 담기'로만 담는다 */
export interface DismissedBook {
  key: string;
  /** 온 제목 (예전 표시에는 없음) */
  title?: string;
  classDates: string[];
}

type BookLike = { title: string; classDates?: string[] };
/**
 * 같은 수업일의 책이 제목 표기만 다른 같은 책인지 (도서관 판 제목에 부제가 붙는 등).
 * 앞 몇 글자만 같은 시리즈의 다른 권('Why? : 우주' ↔ 'Why? : 바다')은 아니다. 옛 '지운 책' 표시는 제목 없이 열쇠(k)만 있다.
 */
function nearTitle(curriculum: string, title: string | undefined, k: string): boolean {
  if (title && sameTitle(curriculum, title)) return true;
  if (title && otherVolume(curriculum, title)) return false;
  const [short, long] = [key(curriculum), k].sort((a, b) => a.length - b.length) as [string, string];
  return short.length >= 2 && long.startsWith(short) && !/^\d/.test(long.slice(short.length));
}
/** 커리큘럼 책과 같은 책인지: 제목이 같거나, 같은 수업일에 표기만 조금 다름 */
function sameBook(b: AcademyBook, k: string, dates: string[], title?: string): boolean {
  return key(b.title) === k || (dates.some((d) => b.classDates.includes(d)) && nearTitle(b.title, title, k));
}

/** 앞 목록에 있던 이 학생의 학원 책 중 뒤 목록에서 빠진 것 (읽음 처리한 책은 빼고) */
export function removedAcademyItems(prev: ListItemLike[], next: ListItemLike[], studentId: string): DismissedBook[] {
  const ids = new Set(next.map((i) => i.id));
  return prev
    .filter((i) => !ids.has(i.id) && !i.done && i.pair?.part !== 2 && i.source?.kind === 'academy' && 'studentId' in i.source && i.source.studentId === studentId)
    .map((i) => ({ key: key(i.title), title: i.title, classDates: i.classDates ?? (i.needBy ? [i.needBy] : []) }));
}

export const isDismissed = (b: AcademyBook, dismissed: DismissedBook[] | null | undefined) => (dismissed ?? []).some((d) => sameBook(b, d.key, d.classDates, d.title));

/** 지운 표시에 더하기 (같은 책은 한 번만) */
export function addDismissed(list: DismissedBook[] | null | undefined, more: DismissedBook[]): DismissedBook[] {
  const out = [...(list ?? [])];
  for (const m of more) if (!out.some((d) => d.key === m.key)) out.push(m);
  return out;
}
/** 다시 담은 책은 지운 표시에서 빼기 */
export const undismiss = (list: DismissedBook[] | null | undefined, books: AcademyBook[]) => (list ?? []).filter((d) => !books.some((b) => sameBook(b, d.key, d.classDates, d.title)));

/** 커리큘럼 책 중 지금 읽을 목록에 없는 책 (어디서 담았든 같은 제목이면 있는 것) */
export function missingFromList(books: AcademyBook[], items: ListItemLike[], studentId: string): AcademyBook[] {
  return books.filter(
    (b) =>
      !items.some((i) => {
        const mine = i.source?.kind === 'academy' && 'studentId' in i.source && i.source.studentId === studentId;
        return mine ? sameBook(b, key(i.title), i.classDates ?? (i.needBy ? [i.needBy] : []), i.title) : key(i.title) === key(b.title);
      }),
  );
}
