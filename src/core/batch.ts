// 책 리스트 한 번에 넣기: 붙여넣은 글(또는 사진에서 읽은 줄)을 책 목록으로, 판(개정판 등) 고르기, 주차 배정.
// 순수 함수만. 검색·소장 조회는 화면 쪽에서 하고 결과를 여기로 넘긴다.
import { compareBooks, SIMILAR_TEXT, type BookLike } from './same-book.ts';
import { normalizeIsbn, toIsbn13 } from './urls.ts';
import type { BookCandidate, HoldingState } from './types.ts';

export interface ListEntry {
  /** 원래 줄 */
  raw: string;
  isbn13: string | null;
  title: string | null;
  author: string | null;
  /** 출판사 (커리큘럼 사진 등에서 알 때) */
  publisher?: string | null;
  /** 같이 허용하는 다른 출판사 (예: '웅진주니어에서 출간된 책을 읽는 경우') */
  altPublishers?: string[];
  /** 다른 출판사 책도 좋음 → 판 상관없음 */
  anyEdition?: boolean;
  /** 책이 필요한 날 (커리큘럼 수업 주 시작일, YYYY-MM-DD) */
  needBy?: string | null;
  /** 수업 범위·비고 (메모로) */
  memo?: string | null;
}

/** 줄 앞 번호·글머리표, 끝의 쓸데없는 기호를 지운다 */
function cleanLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*•·▶▷►☐☑✓✔]|\(?\d{1,3}[.)]|\d{1,3}\s*[.:)]|[①-⑳]|\d{1,2}\s+(?=\D))\s*/, '')
    .replace(/[\s,;]+$/, '')
    .trim();
}

/** 붙여넣은 글 → 책 목록. 한 줄에 한 권: "제목", "제목 / 저자", "제목 - 저자", "제목 (저자)", "제목, 저자", ISBN */
export function parseBookList(text: string): ListEntry[] {
  const out: ListEntry[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = cleanLine(rawLine);
    if (line.length < 2 || !/[가-힣A-Za-z0-9]/.test(line)) continue;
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
      // '제목 / 저자'. 쉼표·하이픈 뒤는 사람 이름처럼 보일 때만 저자로 (아니면 '빈센트 반 고흐, 세상을…' 같은 부제)
      const slash = line.match(/^(.+?)\s+(?:\/|\|)\s+(.+)$/);
      const sep = slash ?? line.match(/^(.+?)\s*(?:\s[-–—]\s|,)\s*([^,]+)$/);
      if (sep && (slash || looksLikeAuthor(sep[2]!))) [title, author] = [sep[1]!, sep[2]!];
      else if (paren && !/개정|판$|권$|상$|하$|^\d/.test(paren[2]!)) [title, author] = [paren[1]!, paren[2]!];
      author = author?.replace(/\s*(지음|저|글|옮김|역|외)\s*$/g, '').trim() || null;
      entry = { raw: rawLine.trim(), isbn13: null, title: title.trim(), author };
    }
    const key = entry.isbn13 ?? `${baseTitle((entry.title ?? '').replace(/\s[:=]\s/g, ' '))}|${entry.author ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

/** 쉼표·하이픈 뒤 글이 저자 이름처럼 보이는지 (한글 2~4자, 또는 지음·옮김 등이 붙음) */
function looksLikeAuthor(s: string): boolean {
  const t = s.trim();
  if (/(지음|저|글|옮김|역|외|그림)\s*$/.test(t)) return true;
  return /^[가-힣]{2,4}$/.test(t) && !/(이야기|에너지|모험|생명|편지|열전|교과서)$/.test(t);
}

// ---------- 판 구분 ----------

export const EDITION_WORDS = /(개정\s*증보판|개정\s*판|증보판|전면\s*개정판?|개정|리커버(?:\s*에디션)?|리마스터|특별\s*판|한정\s*판|기념\s*판|양장\s*본?|반양장|무선\s*본?|보급\s*판|합본|에디션|edition|\d+\s*판)/gi;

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

/** '한 주에 n권씩'이 쓰이는 카드: 빼지 않았고 수업일·주가 없는 것. 0이면 그 칸을 숨긴다 (커리큘럼처럼 모두 수업일이 있으면 효과 없음) */
export function undatedCount(cards: Array<{ removed?: boolean; needBy?: string | null; week?: string | null }>): number {
  return cards.filter((c) => !c.removed && !c.needBy && !c.week).length;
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

// ---------- 책 식별 (점수) ----------
// 같은 책인지는 same-book.ts 가 정하고, 점수는 그 안에서 고르고 후보를 줄 세우는 데만 쓴다.
// 확실한 책이 하나(또는 같은 책의 여러 판)면 자동 선택, 비슷하기만 하면 확인 필요, 없으면 못 찾음.
// 제목은 공백·문장부호·괄호를 무시하고 비교한다. 권차(1, 2, 10)가 다르면 크게 깎는다.

const PUNCT = /[\s·.,:;!?'"“”‘’()\[\]{}<>〈〉《》「」『』\-–—_/~]/g;
/** 비교용 제목 (괄호 안 글자는 남김) */
export const normTitle = (t: string) => t.replace(PUNCT, '').toLowerCase();
/** 괄호 부분을 뺀 제목 ('(교양있는 우리아이를 위한) 세계 역사 이야기' → '세계 역사 이야기') */
const dropParens = (t: string) => t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
/** 부제를 뗀 본제목: ' : ' 앞. 사이트 제목은 '제목 . 1 , 부제' 꼴도 있다 */
const mainPart = (t: string) => t.split(/\s:\s|\s?:\s|\s,\s(?=\D)|\s-\s/)[0]!;
/** 제목 속 권차 숫자들 (연도·쪽수는 빼고) */
export function volumeNumbers(t: string): string[] {
  return [...t.replace(/\(\d\/\d\)/g, '').matchAll(/(?<![\d/])(\d{1,2})(?![\d/]|\s*(쪽|년|세|살|가지|명|개))/g)].map((m) => String(Number(m[1])));
}
/** 축약·만화·워크북 같은 다른 책 표시 (검색어에 없을 때만 감점) */
const VARIANT = /만화|그림책|축약|요약|워크북|생각책|영어|리딩|스터디북|논술|읽기\s*노트|활동지|컬러링|스티커|오디오|e\s*book|큰글자/i;
const normPub = (p: string | null | undefined) => (p ?? '').replace(/\(주\)|주식회사|출판사|출판|도서|북스$|\s/g, '').toLowerCase();

export interface ScoredCandidate {
  book: BookCandidate;
  score: number;
  /** 점수 근거 (짧게) */
  why: string[];
}

export type Identify =
  | { kind: 'auto'; book: BookCandidate; ranked: ScoredCandidate[]; others: BookCandidate[]; why: string }
  | { kind: 'confirm'; reason: string; ranked: ScoredCandidate[] }
  | { kind: 'none'; ranked: ScoredCandidate[] };

export function scoreCandidate(entry: Pick<ListEntry, 'title' | 'author' | 'publisher' | 'altPublishers'>, c: BookCandidate): ScoredCandidate {
  const why: string[] = [];
  const q = entry.title ?? '';
  const qFull = normTitle(q);
  const qMain = normTitle(mainPart(q));
  const forms = [c.title, dropParens(c.title), mainPart(c.title), mainPart(dropParens(c.title))].map(normTitle).filter(Boolean);
  // 시리즈명이 앞에 붙은 제목: '시리즈: 제목' 의 뒤쪽
  const tail = c.title.split(/\s?:\s/).slice(1).join(' ');
  if (tail) forms.push(normTitle(tail), normTitle(mainPart(tail)));
  // 시리즈 권호 뒤가 책 제목: 'Katie Kazoo, switcheroo. 17, Write on!' · '마법의 시간여행. 1, 공룡 시대로 간 잭과 애니'
  const afterVol = c.title.match(/^(.+?)[.\s#]\s*\d{1,3}\s*[,:]\s*(.+)$/)?.[2];
  if (afterVol) forms.push(normTitle(afterVol), normTitle(mainPart(afterVol)));
  let score = 0;
  if (forms.some((f) => f === qFull)) (score = 100), why.push('제목 같음');
  else if (forms.some((f) => f === qMain) && qMain.length >= 2) (score = 92), why.push('본제목 같음');
  else if (forms.some((f) => f.startsWith(qFull)) && qFull.length >= 3) (score = 85), why.push('제목으로 시작');
  else if (forms.some((f) => f.includes(qFull)) && qFull.length >= 4) (score = 76), why.push('제목 포함');
  else if (forms.some((f) => f.startsWith(qMain)) && qMain.length >= 3) (score = 70), why.push('본제목으로 시작');
  else if (forms.some((f) => f.length >= 4 && qFull.includes(f))) (score = 60), why.push('검색어가 더 김');
  else {
    const a = new Set(q.split(/\s+/).map(normTitle).filter((x) => x.length >= 2));
    const b = c.title.split(/\s+/).map(normTitle).filter((x) => a.has(x)).length;
    score = Math.round((b / Math.max(1, a.size)) * 50);
    why.push(`낱말 ${b}/${a.size}`);
  }
  // 권차: 검색어의 숫자가 후보에 다 있어야
  const qv = volumeNumbers(q);
  const cv = volumeNumbers(c.title);
  if (qv.length && !qv.every((v) => cv.includes(v))) (score -= 50), why.push('권차 다름');
  else if (!qv.length && cv.length) (score -= 15), why.push('권차 있음');
  if (VARIANT.test(c.title) && !VARIANT.test(q)) (score -= 30), why.push('다른 형태(만화·워크북 등)');
  if (entry.author) {
    const a = normName(entry.author).replace(/\(.*$/, '');
    const hit = c.authors.some((x) => {
      const n = normName(x);
      return n.includes(a) || (a.length >= 2 && a.includes(n.slice(0, Math.max(2, a.length))));
    });
    if (hit) (score += 20), why.push('저자 같음');
    else (score -= 10), why.push('저자 다름');
  }
  const pubs = [entry.publisher, ...(entry.altPublishers ?? [])].map(normPub).filter(Boolean);
  if (pubs.length) {
    const p = normPub(c.publisher);
    if (p && pubs.some((x) => p.includes(x) || x.includes(p) || similar(p, x))) (score += 15), why.push('출판사 같음');
    else (score -= 8), why.push('출판사 다름');
  }
  if (c.isbn13) score += 3;
  return { book: c, score, why };
}

/** 한 글자 정도 다른 출판사 이름 (OCR·오타: 사랑in ↔ 사람in) */
function similar(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a.length < 3) return false;
  let diff = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) diff++;
  return diff <= 1;
}

/** 같은 책의 다른 판끼리 묶는 키 (제목 앞부분 + 출판사) */
const workKey = (c: BookCandidate) => `${normTitle(mainPart(c.title))}|${normPub(c.publisher).slice(0, 2)}`;

/**
 * 후보 점수 → 자동/확인 필요/못 찾음.
 * - 자동은 제목·저자가 맞는 책(same-book.ts) 중에서만. 비슷한 점수(15점 안)가 모두 같은 책의 다른 판이면 최신, ISBN 있는 것
 * - 확실한 책이 없으면 점수가 높아도 확인 필요 ('Rocky' ↔ 'Rocky Zang in the …')
 * - 같은 제목인데 출판사·저자가 다른 책이 비슷한 점수면 확인 필요
 */
export function identifyBook(entry: Pick<ListEntry, 'title' | 'author' | 'publisher' | 'altPublishers' | 'isbn13' | 'anyEdition'>, candidates: BookCandidate[]): Identify {
  const r = identifyRaw(entry, candidates);
  if (r.kind !== 'auto' || r.book.isbn13) return r;
  // ISBN 없는 옛 자료로 정해졌으면: 판 상관없음이면 ISBN 있는 비슷한 책으로, 아니면 확인 필요
  const alt = r.ranked.find((x) => x.book.isbn13 && sameEntry(entry, x.book) && (entry.anyEdition || workKey(x.book) === workKey(r.book)));
  if (alt) return { ...r, book: alt.book, why: entry.anyEdition ? '다른 출판사 판(허용)' : r.why };
  return { kind: 'confirm', reason: 'ISBN 이 없는 옛 자료예요. 다른 판을 골라 주세요', ranked: r.ranked };
}

const likeOf = (e: Pick<ListEntry, 'title' | 'author'>): BookLike => ({ title: e.title ?? '', authors: e.author ? [e.author] : [] });
const sameEntry = (e: Pick<ListEntry, 'title' | 'author'>, c: BookCandidate) => compareBooks(likeOf(e), c).level === 'same';

function identifyRaw(entry: Pick<ListEntry, 'title' | 'author' | 'publisher' | 'altPublishers' | 'isbn13'>, candidates: BookCandidate[]): Identify {
  if (entry.isbn13) {
    const hit = candidates.find((c) => c.isbn13 === entry.isbn13);
    if (hit) return { kind: 'auto', book: hit, ranked: [{ book: hit, score: 100, why: ['ISBN 같음'] }], others: [], why: 'ISBN 같음' };
  }
  const ranked = candidates.map((c) => scoreCandidate(entry, c)).sort((a, b) => b.score - a.score || Number(b.book.year ?? 0) - Number(a.book.year ?? 0));
  const top5 = ranked.slice(0, 5);
  const sure = ranked.filter((r) => sameEntry(entry, r.book));
  const best = sure[0];
  if (!best) return (ranked[0]?.score ?? 0) >= 45 ? { kind: 'confirm', reason: SIMILAR_TEXT, ranked: top5 } : { kind: 'none', ranked: top5 };
  const close = sure.filter((r) => r.score >= best.score - 15);
  const sameWork = close.every((r) => workKey(r.book) === workKey(best.book));
  const pickNewest = (list: ScoredCandidate[]) => [...list].sort((a, b) => Number(!!b.book.isbn13) - Number(!!a.book.isbn13) || Number(b.book.year ?? 0) - Number(a.book.year ?? 0) || editionRank(b.book.title) - editionRank(a.book.title))[0]!;
  if (sameWork) {
    const chosen = pickNewest(close);
    return { kind: 'auto', book: chosen.book, ranked: top5, others: close.filter((r) => r !== chosen).map((r) => r.book).filter((b) => b.isbn13), why: close.length > 1 ? `같은 책 ${close.length}판 중 최신` : best.why.join(', ') };
  }
  const pubs = new Set(close.map((r) => normPub(r.book.publisher)));
  const reason = pubs.size > 1 ? '제목이 같은 다른 출판사 책이 있어요' : '비슷한 책이 여러 권이에요';
  return { kind: 'confirm', reason, ranked: top5 };
}

/** 검색에 쓸 말: 부제를 떼고 권차는 남긴다 ('생각학교 초등 경제 교과서 1 : 시장경제' → '생각학교 초등 경제 교과서 1') */
export function searchQuery(title: string): string {
  const main = mainPart(title).replace(/\(\d\/\d\)/g, '').trim();
  return main.length >= 2 ? main : title;
}
