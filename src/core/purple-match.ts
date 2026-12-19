// 퍼플 책(영어 원서, ISBN 없음) → 도서관 책 맞추기 (순수 함수). 검색·소장 조회는 web/src/purple-sync.ts.
// 퍼플 목록에는 제목과 저자('Krulik, Nancy')만 있다. 도서관 목록은 표기가 제각각이라 넉넉하게 맞춘다:
// - 대소문자·문장부호(! ? ... ' :)·앞 관사('(The) Panda Puzzle', 'The Tale of' ↔ '(The tale of) Despereaux')를 무시
// - 시리즈가 앞에 붙은 제목('Katie Kazoo, switcheroo. 17, Write on!'), 시리즈가 검색어에 붙은 제목('Cam Jansen and the …')
// - 저자는 성만 본다('by Nancy Krulik;, illustrated …' ↔ 'Krulik, Nancy')
// 그래도 못 찾으면 후보를 남겨 두고 사람이 '비슷한 책 찾기'에서 고른다(고른 것은 책 번호로 기억).
import type { PurpleHolding, PurpleSuggestion } from './purple.ts';
import type { BookCandidate } from './types.ts';

const ARTICLES = new Set(['the', 'a', 'an']);
const STOP = new Set([...ARTICLES, 'and', 'of', 'for', 'to', 'in', 'on', 'is', 'at', 'by', 'with', 'from', 'it', 'its']);

/** 낱말들 (소문자, 글자·숫자만) */
export function words(t: string): string[] {
  return t
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** 비교용: 앞 관사를 빼고 붙인 글 ('( THE ) PANDA PUZZLE' → 'pandapuzzle') */
export function pnorm(t: string): string {
  const w = words(t);
  while (w.length > 1 && ARTICLES.has(w[0]!)) w.shift();
  return w.join('');
}

/** 도서관 제목의 여러 모양: 전체, ':' 앞(본제목)·뒤, 시리즈 권호 뒤('… 17, Write on!'), '=' 앞 */
function forms(title: string): string[] {
  const out = [title];
  const eq = title.split(/\s=\s?|=\s/)[0]!;
  out.push(eq);
  const colon = eq.split(/\s?:\s/);
  if (colon.length > 1) out.push(colon[0]!, colon.slice(1).join(' '), colon[colon.length - 1]!);
  // 시리즈. 17, 제목 / 시리즈 . 1 , 제목 / 시리즈 #3: 제목
  const vol = eq.match(/^(.+?)[.\s#]\s*\d{1,3}\s*[,:.]\s*(.+)$/);
  if (vol) out.push(vol[2]!);
  // 끝에 붙은 권호 ('… smelly bus. 1')
  out.push(eq.replace(/[\s.,#]+\d{1,3}\s*$/, ''));
  return [...new Set(out.map(pnorm).filter((x) => x.length >= 2))];
}

/** 검색어 쪽 모양: 전체, ':' 앞 */
function qforms(title: string): string[] {
  return [...new Set([title, title.split(/\s?:\s/)[0]!].map(pnorm).filter((x) => x.length >= 2))];
}

/** 제목 점수 (0~100) */
export function titleScore(q: string, candidate: string): number {
  const qs = qforms(q);
  const cs = forms(candidate);
  const [qFull] = qs;
  if (!qFull) return 0;
  if (cs.includes(qFull)) return 100;
  if (qs.some((x) => cs.includes(x))) return 95; // 부제만 다름 ('Flat Stanley: His Original Adventure!' ↔ 'Flat Stanley')
  // 시리즈가 한쪽에만 붙음: 'katiekazooswitcheroo17writeon' ↔ 'writeon', 'camjansenandthemystery…' ↔ 'mystery…'
  if (cs.some((c) => c.endsWith(qFull) && qFull.length >= 5) || cs.some((c) => c.length >= 10 && qFull.endsWith(c))) return 90;
  // 앞이 같음: 같은 시리즈의 다른 책일 수 있어 낮게 ('Nate the great' ↔ 'Nate the great and the lost list')
  if (cs.some((c) => (c.startsWith(qFull) || qFull.startsWith(c)) && Math.min(c.length, qFull.length) >= 5)) return 65;
  const a = new Set(words(q).filter((w) => !STOP.has(w) && w.length >= 2));
  if (!a.size) return 0;
  const b = new Set(words(candidate));
  const hit = [...a].filter((w) => b.has(w)).length;
  return Math.round((hit / a.size) * 60);
}

/** 저자 성이 후보 저자에 있는지. 모르면 null */
export function authorHit(surname: string | null | undefined, authors: string[]): boolean | null {
  const s = (surname ?? '').toLowerCase().replace(/[^\p{L}]/gu, '');
  const a = authors.join(' ').toLowerCase().replace(/[^\p{L}]/gu, '');
  if (s.length < 2 || !a) return null;
  return a.includes(s);
}

/** 원서가 아닌 다른 형태 (검색어에 없을 때만 감점) */
const VARIANT = /graphic\s*novel|large\s*print|큰\s*글|movie\s*storybook|workbook|활동지|워크북|오디오|audio/i;

export interface PurpleScored {
  book: BookCandidate;
  score: number;
  title: number;
  author: boolean | null;
}

export function scorePurple(q: { title: string; surname: string | null }, c: BookCandidate): PurpleScored {
  const title = titleScore(q.title, c.title);
  const author = authorHit(q.surname, c.authors);
  let score = title + (author === true ? 20 : author === false ? -30 : 0);
  if (VARIANT.test(c.title) && !VARIANT.test(q.title)) score -= 25;
  if (/[가-힣]/.test(c.title) && !/[가-힣]/.test(q.title)) score -= 40; // 번역서
  if (c.isbn13) score += 3;
  if (pnorm(c.title) === pnorm(q.title)) score += 2; // 부제 없이 딱 같은 제목 먼저
  return { book: c, score, title, author };
}

/** 자동으로 고를 만큼 확실한 점수: 제목이 같거나(부제·시리즈만 다름) 저자 성까지 같음 */
export const SURE = 100;

export interface PurplePick {
  /** 자동으로 고른 책 (ISBN 있음). 없으면 null */
  pick: BookCandidate | null;
  /** 같은 책의 다른 ISBN (소장 합칠 때, 최대 2) */
  alt: string[];
  /** '비슷한 책 찾기'에 보여 줄 후보 (ISBN 있는 것, 점수 순 최대 6) */
  suggestions: BookCandidate[];
  /** 확실한 후보(같은 책의 여러 판, 최대 4). 둘 이상이면 '판 고르기' */
  editions: BookCandidate[];
}

/** 후보들 중 퍼플 책 고르기 */
export function pickPurple(q: { title: string; surname: string | null }, candidates: BookCandidate[]): PurplePick {
  const seen = new Set<string>();
  const ranked = candidates
    .filter((c) => c.isbn13 && !seen.has(c.isbn13) && seen.add(c.isbn13))
    .map((c) => scorePurple(q, c))
    .sort((a, b) => b.score - a.score || Number(b.book.year ?? 0) - Number(a.book.year ?? 0));
  const sure = ranked.filter((r) => r.score >= SURE);
  const suggestions = ranked.filter((r) => r.score >= 20 || r.author === true).slice(0, 6).map((r) => r.book);
  if (!sure.length) return { pick: null, alt: [], suggestions, editions: [] };
  return { pick: sure[0]!.book, alt: sure.slice(1, 3).map((r) => r.book.isbn13!), suggestions, editions: sure.slice(0, 4).map((r) => r.book) };
}

/**
 * 안양 검색어들 (앞에서부터, 찾으면 멈춘다. 많아야 3번):
 * 1) 지금 쓰는 검색어(부제 뗌) 2) 문장부호·앞 관사를 뺀 낱말 ('Three Cheers for...Who?' → 'Three Cheers for Who')
 * 3) 긴 낱말 3개 (시리즈 이름이 섞인 제목: 'Cam Jansen and the Mystery of the Stolen Diamonds' → 'Jansen Mystery Diamonds')
 */
export function purpleQueries(title: string, first: string): string[] {
  const w = title
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  while (w.length > 1 && ARTICLES.has(w[0]!.toLowerCase())) w.shift();
  const plain = w.join(' ');
  const key = w.filter((x) => !STOP.has(x.toLowerCase()) && x.length >= 2);
  const long = key.length > 3 ? [...key].sort((a, b) => b.length - a.length).slice(0, 3) : [];
  const short = key.filter((x) => long.includes(x)).join(' ');
  const out: string[] = [];
  for (const x of [first, plain, short]) if (x && x.length >= 2 && !out.some((o) => o.toLowerCase() === x.toLowerCase())) out.push(x);
  return out.slice(0, 3);
}

/** 의왕에서 찾을 검색어: 문장부호를 뺀 앞 낱말들 (의왕 검색은 넉넉하게 나온다) */
export function uiwangQuery(title: string): string {
  const w = words(title.split(/\s?:\s/)[0]!);
  while (w.length > 1 && ARTICLES.has(w[0]!)) w.shift();
  return w.slice(0, 4).join(' ');
}

const rank = (s: PurpleHolding['state']) => (s === 'available' ? 0 : s === 'onLoan' ? 1 : 2);

/** 같은 책 여러 ISBN 의 소장을 도서관별로 합친다: 더 좋은 상태, 대출중이면 빠른 반납일, 청구기호는 모두 */
export function mergePurpleHoldings(...lists: PurpleHolding[][]): PurpleHolding[] {
  const by = new Map<string, PurpleHolding>();
  for (const h of lists.flat()) {
    const o = by.get(h.libraryId);
    if (!o) {
      by.set(h.libraryId, { ...h, callNos: [...h.callNos] });
      continue;
    }
    const best = rank(h.state) < rank(o.state) ? h : o;
    const dues = [o.due, h.due].filter((x): x is string => !!x).sort();
    by.set(h.libraryId, { libraryId: h.libraryId, state: best.state, due: best.state === 'onLoan' ? (dues[0] ?? null) : null, callNos: [...new Set([...o.callNos, ...h.callNos])] });
  }
  return [...by.values()];
}

/** 후보 → 저장용 (적게) */
export const toSuggestion = (c: BookCandidate): PurpleSuggestion => ({ isbn13: c.isbn13!, title: c.title, authors: c.authors.slice(0, 1), publisher: c.publisher, year: c.year, thumbnail: c.thumbnail ?? null });
