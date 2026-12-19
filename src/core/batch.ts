// 책 리스트 한 번에 넣기: 붙여넣은 글(또는 사진에서 읽은 줄)을 책 목록으로, 판(개정판 등) 고르기, 주차 배정.
// 순수 함수만. 검색·소장 조회는 화면 쪽에서 하고 결과를 여기로 넘긴다.
import { normalizeIsbn, toIsbn13 } from './urls.ts';
import type { BookCandidate, HoldingState } from './types.ts';

export interface ListEntry {
  /** 원래 줄 */
  raw: string;
  isbn13: string | null;
  title: string | null;
  author: string | null;
}

/** 줄 앞 번호·글머리표, 끝의 쓸데없는 기호를 지운다 */
function cleanLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*•·▶▷►☐☑✓✔]|\(?\d{1,3}[.)]|\d{1,3}\s*[.:)]|[①-⑳])\s*/, '')
    .replace(/[\s,;]+$/, '')
    .trim();
}

/** 붙여넣은 글 → 책 목록. 한 줄에 한 권: "제목", "제목 / 저자", "제목 - 저자", "제목 (저자)", "제목, 저자", ISBN */
export function parseBookList(text: string): ListEntry[] {
  const out: ListEntry[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = cleanLine(rawLine);
    if (line.length < 2) continue;
    // ISBN 만 있거나 줄 안에 ISBN 이 있으면 그걸로
    const isbnMatch = line.match(/(?:97[89][-\s]?)?\d{1,5}[-\s]?\d{1,7}[-\s]?\d{1,7}[-\s]?[\dX]/i);
    const isbn = isbnMatch ? normalizeIsbn(isbnMatch[0]) : null;
    let entry: ListEntry;
    if (isbn) {
      const rest = line.replace(isbnMatch![0], '').replace(/^[\s:/\-–|]+|[\s:/\-–|]+$/g, '');
      entry = { raw: rawLine.trim(), isbn13: toIsbn13(isbn), title: rest || null, author: null };
    } else {
      let title = line;
      let author: string | null = null;
      const paren = line.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
      const sep = line.match(/^(.+?)\s+(?:\/|-|–|—|\|)\s+(.+)$/) ?? line.match(/^(.+?)\s*,\s*([^,]+)$/);
      if (sep) [title, author] = [sep[1]!, sep[2]!];
      else if (paren && !/개정|판$|권$|상$|하$|^\d/.test(paren[2]!)) [title, author] = [paren[1]!, paren[2]!];
      author = author?.replace(/\s*(지음|저|글|옮김|역|외)\s*$/g, '').trim() || null;
      entry = { raw: rawLine.trim(), isbn13: null, title: title.trim(), author };
    }
    const key = entry.isbn13 ?? `${baseTitle(entry.title ?? '')}|${entry.author ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

// ---------- 판 구분 ----------

const EDITION_WORDS = /(개정\s*증보판|개정\s*판|증보판|전면\s*개정판?|개정|리커버(?:\s*에디션)?|리마스터|특별\s*판|한정\s*판|기념\s*판|양장\s*본?|반양장|무선\s*본?|보급\s*판|합본|에디션|edition|\d+\s*판)/gi;

/** 판·장정 표시를 뺀 제목 (같은 책 다른 판을 묶는 키) */
export function baseTitle(title: string): string {
  return title
    .split(/\s:\s|\s=\s/)[0]!
    .replace(/\[[^\]]*\]|\([^)]*\)/g, (m) => (new RegExp(EDITION_WORDS.source, 'i').test(m) ? '' : m))
    .replace(EDITION_WORDS, '')
    .replace(/[\s·.,:;!?'"()\-[\]]/g, '')
    .toLowerCase();
}

/** 권차 표시 (1권, 2, 상/하, vol.3). 없으면 null */
export function volumeOf(title: string): string | null {
  const m = title.match(/(?:^|\s|\(|\[)(?:제\s*)?(\d{1,3})\s*(?:권|부|편)|(?:vol\.?|volume)\s*(\d{1,3})|(?:^|\s|\(|\[|\.)\s*([상중하])(?:권)?(?:\)|\]|$|\s)|\s(\d{1,2})$/i);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? m[4])!.toString();
}

/** 판차 숫자 (2판 → 2, 개정판 → 1.5 정도로 초판보다 뒤) */
export function editionRank(title: string): number {
  const n = title.match(/(\d+)\s*판/);
  if (n) return Number(n[1]);
  if (/개정\s*증보|전면\s*개정/.test(title)) return 2.5;
  if (/개정|증보|리커버|리마스터/.test(title)) return 2;
  return 1;
}

const normName = (s: string | null | undefined) => (s ?? '').replace(/\s*(지음|저|글|옮김|역|외|\(.*?\))\s*/g, '').replace(/\s/g, '').toLowerCase();

export type EditionPick =
  | { kind: 'auto'; book: BookCandidate; others: BookCandidate[] }
  | { kind: 'confirm'; reason: string; options: BookCandidate[] }
  | { kind: 'none' };

/** 검색 후보 중 이 줄의 책 고르기. 같은 책의 여러 판이면 최신 판, 섞여 있으면 확인 필요 */
export function pickEdition(entry: Pick<ListEntry, 'title' | 'author' | 'isbn13'>, candidates: BookCandidate[]): EditionPick {
  const withIsbn = candidates.filter((c) => c.isbn13);
  if (entry.isbn13) {
    const hit = withIsbn.find((c) => c.isbn13 === entry.isbn13);
    if (hit) return { kind: 'auto', book: hit, others: [] };
  }
  if (!entry.title) return withIsbn.length === 1 ? { kind: 'auto', book: withIsbn[0]!, others: [] } : withIsbn.length ? { kind: 'confirm', reason: '어느 책인지 골라 주세요', options: withIsbn } : { kind: 'none' };
  const key = baseTitle(entry.title);
  let same = withIsbn.filter((c) => baseTitle(c.title) === key);
  if (!same.length) same = withIsbn.filter((c) => baseTitle(c.title).startsWith(key) && key.length >= 2);
  if (entry.author) {
    const a = normName(entry.author);
    const byAuthor = same.filter((c) => c.authors.some((x) => normName(x).includes(a) || a.includes(normName(x))));
    if (byAuthor.length) same = byAuthor;
  }
  if (!same.length) return { kind: 'none' };
  if (same.length === 1) return { kind: 'auto', book: same[0]!, others: [] };
  const vols = new Set(same.map((c) => volumeOf(c.title) ?? ''));
  if (vols.size > 1) return { kind: 'confirm', reason: '여러 권(1권·2권, 상·하)으로 나뉜 책이에요', options: same };
  const authors = new Set(same.map((c) => normName(c.authors[0])));
  if (authors.size > 1) return { kind: 'confirm', reason: '제목이 같은 다른 저자의 책이 있어요', options: same };
  const pubs = new Set(same.map((c) => normName(c.publisher)).filter(Boolean));
  if (pubs.size > 1) return { kind: 'confirm', reason: '출판사가 다른 판이 있어요', options: same };
  const sorted = [...same].sort((x, y) => Number(y.year ?? 0) - Number(x.year ?? 0) || editionRank(y.title) - editionRank(x.title));
  return { kind: 'auto', book: sorted[0]!, others: sorted.slice(1) };
}

/** 판 고르기 결과를 소장 상태와 맞춰 본다:
 *  최신 판을 안양에서 못 빌리는데(미소장·모두 대출중) 이전 판은 대출가능이면 확인 필요 (판 상관없음이면 이전 판으로) */
export function editionByAvailability(
  latest: { state: HoldingState | 'none' },
  older: { isbn13: string; availableAt: string[] }[],
  anyEdition: boolean,
): { kind: 'latest' } | { kind: 'older'; isbn13: string } | { kind: 'confirm'; olderIsbn13: string; availableAt: string[] } {
  if (latest.state === 'available') return { kind: 'latest' };
  const alt = older.find((o) => o.availableAt.length);
  if (!alt) return { kind: 'latest' };
  return anyEdition ? { kind: 'older', isbn13: alt.isbn13 } : { kind: 'confirm', olderIsbn13: alt.isbn13, availableAt: alt.availableAt };
}

// ---------- 주차 배정 ----------

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + n));
  return dt.toISOString().slice(0, 10);
}

/** 이번 주 신청일이 지났으면 다음 주부터, 아니면 이번 주부터 n권씩 주를 매긴다 (월요일 날짜) */
export function assignWeeks(count: number, perWeek: number, todayIso: string, routineWeekday: number, alreadyPerWeek: Record<string, number> = {}): string[] {
  const [y, m, d] = todayIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  const monday = addDays(todayIso, -((dow + 6) % 7));
  const routineOffset = (routineWeekday + 6) % 7; // 월=0
  const passed = (dow + 6) % 7 > routineOffset;
  let week = passed ? addDays(monday, 7) : monday;
  const used: Record<string, number> = { ...alreadyPerWeek };
  const out: string[] = [];
  const per = Math.max(1, perWeek);
  for (let i = 0; i < count; i++) {
    while ((used[week] ?? 0) >= per) week = addDays(week, 7);
    out.push(week);
    used[week] = (used[week] ?? 0) + 1;
  }
  return out;
}
