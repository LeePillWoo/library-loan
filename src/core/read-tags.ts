// 빌린 책 '읽었어요' 체크 + 읽은 사람 태그 (순수 함수).
// 같은 책 = same-book.ts 규칙(부제·권차까지). 체크할 때의 전체 제목·저자·ISBN·등록번호를 같이 적는다.
// 예전 체크(v 없음)는 부제 앞 제목으로만 맞췄다: 어느 권인지 알면 그 권에만, 모르면 예전처럼 보인다. 지우거나 나눠 붙이지 않는다.
// 저장은 이 폰(localStorage 'read-marks'·'read-tags'), 백업 파일에는 넣는다(가족 데이터). 진단·서버에는 넣지 않는다.
import { titleKey } from './account.ts';
import { compareAuthors, compareTitles, identicalTitle, isShortTitle, otherVolume, sameTitle, titleIndexKeys } from './same-book.ts';
import { localDay } from './libraries.ts';

export interface ReadMark {
  /** 제목 열쇠 (titleKey) */
  key: string;
  title: string;
  isbn13?: string | null;
  read: boolean;
  readAt?: string | null;
  /** 2 = 권별로 적은 체크. 없으면 예전 체크 */
  v?: 2;
  authors?: string[] | null;
  /** 체크할 때(또는 상세 화면에서) 본 도서관 등록번호 */
  regNos?: string[];
  /** 같은 권의 다른 제목 표기 */
  also?: string[];
  /** 예전 체크가 보이지만 이 권은 읽지 않았다고 끈 것 */
  off?: boolean;
  /** 읽은 사람 태그 (예: 아들·딸) */
  tags: string[];
  updatedAt: string;
}

export interface ReadStore {
  marks: ReadMark[];
  /** 한 번 쓴 태그 (책에서 빠져도 자동완성·태그 관리에 남김). 순서 = 처음 쓴 순서 */
  tags: string[];
}

export interface BookLike {
  title: string;
  isbn13?: string | null;
  authors?: string[] | null;
  regNo?: string | null;
  /** 같은 권의 다른 제목 표기 (백업 합치기) */
  also?: string[];
  /** 상세 화면에서 찾은 도서관 책. 저장할 때만 쓴다: 보일지는 목록과 같은 값으로 정해야 화면마다 같다 */
  found?: { title: string; isbn13?: string | null };
}

export const EMPTY_READS: ReadStore = { marks: [], tags: [] };

/** 태그 이름 다듬기: 앞뒤 공백·여러 칸 공백·쉼표·# 정리, 20자까지 */
export function cleanTag(s: string): string {
  return s
    .replace(/[#,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
}

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const uniqTags = (list: string[]) => {
  const out: string[] = [];
  for (const t of list.map(cleanTag)) if (t && !out.some((x) => sameTag(x, t))) out.push(t);
  return out;
};

const idsOf = (b: Pick<BookLike, 'title'> & { also?: string[] }) => [b.title, ...(b.also ?? [])];
/** 부제·괄호까지 다 붙인 열쇠. titleKey 와 다르면 어느 권인지 적힌 제목 */
const specific = (title: string) => titleKey(title.replace(/[:=/()[\]]|-/g, '')) !== titleKey(title);

/**
 * 이 체크가 바로 이 책의 것인지 (같은 책 규칙 same-book.ts, 부제·권차까지).
 * 등록번호나 ISBN 이 같거나, 제목이 사실상 똑같고 저자가 다르지 않음. ISBN 이 서로 다르면 저자까지 맞아야 한다.
 */
function isMarkOf(m: ReadMark, book: BookLike): boolean {
  const titles = idsOf(m);
  const mine = idsOf(book);
  const some = (f: (t: string, b: string) => boolean) => titles.some((t) => mine.some((b) => f(t, b)));
  if (book.isbn13 && m.isbn13 === book.isbn13 && some((t, b) => !otherVolume(t, b))) return true;
  if (book.regNo && m.regNos?.includes(book.regNo) && some((t, b) => sameText(t, b) || compareTitles(t, b) !== 'no')) return true;
  if (!some(sameText)) return false;
  const author = compareAuthors(m.authors, book.authors);
  return author !== false && (!m.v || !differ(m, book) || author === true);
}
/** 제목이 괄호 안까지 사실상 똑같은지 */
const sameText = (a: string, b: string) => identicalTitle(a, b);
const differ = (a: { isbn13?: string | null }, b: { isbn13?: string | null }) => !!a.isbn13 && !!b.isbn13 && a.isbn13 !== b.isbn13;

/**
 * 예전 방식(부제 앞 제목만)으로 적힌 체크가 이 책에도 보이는지.
 * 어느 권인지 알면(부제가 적혀 있거나 ISBN 이 다름) 다른 권에는 보이지 않고, 모르면 예전처럼 보인다.
 */
function isOldMarkOf(m: ReadMark, book: BookLike): boolean {
  if (m.v || !m.key || differ(m, book) || m.key !== titleKey(book.title)) return false;
  const known = idsOf(m).filter(specific);
  return !known.length || known.some((t) => sameTitle(t, book.title));
}

interface MarkIndex {
  id: Map<string, ReadMark[]>;
  title: Map<string, ReadMark[]>;
  old: Map<string, ReadMark[]>;
}
const indexes = new WeakMap<ReadMark[], MarkIndex>();
function indexOf(marks: ReadMark[]): MarkIndex {
  const hit = indexes.get(marks);
  if (hit) return hit;
  const x: MarkIndex = { id: new Map(), title: new Map(), old: new Map() };
  const put = (map: Map<string, ReadMark[]>, k: string, m: ReadMark) => void (map.get(k)?.push(m) ?? map.set(k, [m]));
  for (const m of marks) {
    for (const k of new Set([m.isbn13, ...(m.regNos ?? [])])) if (k) put(x.id, k, m);
    for (const k of new Set(idsOf(m).flatMap(titleIndexKeys))) put(x.title, k, m);
    if (!m.v && m.key) put(x.old, m.key, m);
  }
  indexes.set(marks, x);
  return x;
}

/** 바로 이 책의 체크 (새 방식으로 적은 것 먼저) */
function exactMark(store: ReadStore, book: BookLike, kind?: 'new' | 'old', ok: (m: ReadMark) => boolean = () => true): ReadMark | null {
  const x = indexOf(store.marks);
  const near = [
    ...[book.regNo, book.isbn13].flatMap((k) => (k ? (x.id.get(k) ?? []) : [])),
    ...idsOf(book).flatMap(titleIndexKeys).flatMap((k) => x.title.get(k) ?? []),
  ].filter((m) => isMarkOf(m, book));
  if (kind) return near.find((m) => !!m.v === (kind === 'new') && ok(m)) ?? null;
  return near.find((m) => m.v) ?? near[0] ?? null;
}

/** 이 책의 체크. 없으면 어느 권인지 모르는 옛 체크(예전처럼 앞 제목이 같은 책에 모두 보임) */
export function findMark(store: ReadStore, book: BookLike): ReadMark | null {
  return exactMark(store, book) ?? indexOf(store.marks).old.get(titleKey(book.title))?.find((m) => isOldMarkOf(m, book)) ?? null;
}
/** 이 체크가 어느 권인지 모른 채 예전처럼 보이는 것인지 */
export const isLoose = (m: ReadMark, book: BookLike): boolean => !isMarkOf(m, book);

/** 두 기록이 같은 책(같은 권)인지: 대출 이력 묶기·읽을 목록 맞추기 */
export function sameVolume(a: BookLike, b: BookLike): boolean {
  if (a.isbn13 && a.isbn13 === b.isbn13) return !otherVolume(a.title, b.title);
  return sameText(a.title, b.title) && compareAuthors(a.authors, b.authors) !== false;
}

/**
 * 읽음·태그를 바꾼 새 저장값. 읽지 않음 + 태그 없음이면 기록을 뺀다.
 * 옛 체크가 여러 권에 보이던 것이면 그 체크는 두고, 이 권의 것만 따로 적는다(끄면 '이 권은 아님'으로).
 */
export function setMark(store: ReadStore, book: BookLike, patch: { read?: boolean; tags?: string[] }, nowIso: string): ReadStore {
  const seen = findMark(store, book);
  const old = exactMark(store, book);
  const read = patch.read ?? seen?.read ?? false;
  const tags = uniqTags(patch.tags ?? seen?.tags ?? []);
  const rest = store.marks.filter((m) => m !== old);
  const known = uniqTags([...store.tags, ...tags]);
  const off = !read && !tags.length;
  if (off && !findMark({ marks: rest, tags: [] }, book)) return { marks: rest, tags: known };
  // 부제가 빠진 도서관 제목('Why?')까지 적으면 다른 권에도 맞게 되니 적지 않는다
  const found = book.found && (!specific(book.title) || specific(book.found.title)) && !otherVolume(book.title, book.found.title) ? book.found : null;
  const base: ReadMark = old ?? { key: titleKey(book.title), title: book.title, read, tags, updatedAt: nowIso, v: 2 };
  const also = [...new Set([...(base.also ?? []), ...idsOf(book), ...(found ? [found.title] : [])])].filter((t) => t.trim() && !sameText(t, base.title));
  const regNos = [...new Set([...(base.regNos ?? []), ...(book.regNo ? [book.regNo] : [])])];
  const authors = base.authors?.length ? base.authors : book.authors;
  const mark: ReadMark = {
    ...base,
    isbn13: base.isbn13 || book.isbn13 || book.found?.isbn13 || null,
    ...(authors?.length ? { authors } : {}),
    ...(also.length ? { also } : {}),
    ...(regNos.length ? { regNos } : {}),
    read,
    readAt: read ? (seen?.read ? (seen.readAt ?? localDay(nowIso)) : localDay(nowIso)) : null,
    tags,
    updatedAt: nowIso,
  };
  delete mark.off;
  if (off) mark.off = true;
  return { marks: [mark, ...rest], tags: known };
}

/**
 * 옛 체크 중 어느 권인지 알아낼 수 있는 것에 전체 제목을 적는다: 체크의 ISBN 과 같은 책이 이 폰의 기록에 있을 때만.
 * 체크는 지우거나 나누지 않는다. 바뀐 게 없으면 null
 */
export function pinOldMarks(store: ReadStore, books: BookLike[]): ReadStore | null {
  let changed = false;
  const marks = store.marks.map((m) => {
    if (m.v || !m.isbn13 || idsOf(m).some(specific)) return m;
    const titles = [...new Set(books.filter((b) => b.isbn13 === m.isbn13 && titleKey(b.title) === m.key && specific(b.title)).map((b) => b.title))];
    // 같은 ISBN 이 여러 권에 적혀 있으면 믿을 수 없다
    if (!titles.length || titles.some((t) => otherVolume(t, titles[0]!))) return m;
    changed = true;
    return { ...m, also: [titles[0]!] };
  });
  return changed ? { ...store, marks } : null;
}

/** 쓰인 책 수 (태그 관리 화면). 한 번 쓴 태그는 0권이어도 나온다 */
export function tagCounts(store: ReadStore): Array<{ tag: string; count: number }> {
  const all = uniqTags([...store.tags, ...store.marks.flatMap((m) => m.tags)]);
  return all.map((tag) => ({ tag, count: store.marks.filter((m) => m.tags.some((t) => sameTag(t, tag))).length }));
}

/**
 * 칩으로 추천할 태그: 많이 쓴 태그 → 가족 이름(아직 태그가 아니어도) 순. 이미 고른 건 빼고, 입력한 글자가 있으면 그 글자가 든 것만.
 */
export function suggestTags(store: ReadStore, family: string[], picked: string[], typed = '', max = 12): string[] {
  const used = tagCounts(store).sort((a, b) => b.count - a.count);
  const q = cleanTag(typed).toLowerCase();
  const pool = uniqTags([...used.map((u) => u.tag), ...family]);
  return pool.filter((t) => !picked.some((p) => sameTag(p, t)) && (!q || t.toLowerCase().includes(q))).slice(0, max);
}

const mapTags = (store: ReadStore, fn: (t: string) => string | null): ReadStore => {
  const marks = store.marks
    .map((m) => ({ ...m, tags: uniqTags(m.tags.map(fn).filter((t): t is string => !!t)) }))
    .filter((m) => m.read || m.tags.length || m.off);
  return { marks, tags: uniqTags(store.tags.map(fn).filter((t): t is string => !!t)) };
};

/** 이름 바꾸기 (이미 있는 이름으로 바꾸면 합쳐진다) */
export function renameTag(store: ReadStore, from: string, to: string): ReadStore {
  const name = cleanTag(to);
  if (!name) return store;
  return mapTags(store, (t) => (sameTag(t, from) ? name : t));
}

/** 지우기: 모든 책에서 뺀다 (읽음 체크는 그대로) */
export function deleteTag(store: ReadStore, tag: string): ReadStore {
  return mapTags(store, (t) => (sameTag(t, tag) ? null : t));
}

/** 합치기: 여러 태그를 하나로 */
export function mergeTags(store: ReadStore, from: string[], to: string): ReadStore {
  const name = cleanTag(to);
  if (!name) return store;
  return mapTags(store, (t) => (from.some((f) => sameTag(f, t)) ? name : t));
}

/** 대출 이력 '읽은 사람' 필터: 그 태그가 붙은 책만 */
export function filterByReader<T extends BookLike>(list: T[], store: ReadStore, tag: string | null): T[] {
  if (!tag) return list;
  return list.filter((b) => findMark(store, b)?.tags.some((t) => sameTag(t, tag)));
}

/** 읽을 목록의 같은 책 '다 읽음'을 읽음 체크와 맞춘다. 바뀐 게 없으면 null */
export function syncReadingDone<T extends BookLike & { done?: boolean; alternates?: string[] }>(items: T[], book: BookLike, read: boolean): T[] | null {
  let changed = false;
  const next = items.map((i) => {
    const same = sameVolume(i, book) || (!!book.isbn13 && !!i.alternates?.includes(book.isbn13) && !otherVolume(i.title, book.title));
    if (!same || !!i.done === read) return i;
    changed = true;
    return { ...i, done: read };
  });
  return changed ? next : null;
}

const strings = (v: unknown) => (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined);

/** 백업 파일에서 읽은 값 확인 (모양이 이상한 건 버림) */
export function parseReads(v: unknown): ReadStore | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const marks = (Array.isArray(o.marks) ? o.marks : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as ReadMark).title === 'string')
    .map(
      (m): ReadMark => ({
        key: typeof m.key === 'string' && m.key ? m.key : titleKey(String(m.title)),
        title: String(m.title),
        isbn13: typeof m.isbn13 === 'string' ? m.isbn13 : null,
        read: m.read === true,
        readAt: typeof m.readAt === 'string' ? m.readAt : null,
        tags: uniqTags(Array.isArray(m.tags) ? m.tags.filter((t): t is string => typeof t === 'string') : []),
        updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : '',
        ...(m.v === 2 ? { v: 2 as const } : {}),
        ...(m.off === true ? { off: true } : {}),
        ...(strings(m.authors) ? { authors: strings(m.authors) } : {}),
        ...(strings(m.regNos) ? { regNos: strings(m.regNos) } : {}),
        ...(strings(m.also) ? { also: strings(m.also) } : {}),
      }),
    )
    .filter((m) => m.read || m.tags.length || m.off);
  const tags = uniqTags(Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string') : []);
  return { marks, tags };
}

function union(a: ReadMark, b: ReadMark): ReadMark {
  const list = (k: 'regNos' | 'also') => [...new Set([...(a[k] ?? []), ...(b[k] ?? [])])].filter((t) => k === 'regNos' || t.trim() !== a.title.trim());
  const m: ReadMark = { ...a, read: a.read || b.read, readAt: a.readAt ?? b.readAt ?? null, tags: uniqTags([...a.tags, ...b.tags]), isbn13: a.isbn13 || b.isbn13 || null };
  if (list('regNos').length) m.regNos = list('regNos');
  const also = list('also');
  // 한쪽에만 권 이름이 적혀 있으면 잃지 않게 남긴다
  if (specific(b.title) && !sameText(a.title, b.title) && !also.includes(b.title)) also.push(b.title);
  if (also.length) m.also = also;
  if (m.read || m.tags.length) delete m.off;
  return m;
}

/**
 * 두 체크를 한 줄로 합쳐도 잃는 게 없는지. 아니면 둘 다 남긴다.
 * ISBN 이 서로 다르거나, 옛 체크의 짧은 제목('Why?')에 한쪽만 ISBN 이 있으면 다른 권일 수 있다.
 */
function canJoin(a: ReadMark, b: ReadMark): boolean {
  if (a.regNos?.some((r) => b.regNos?.includes(r)) || (a.isbn13 && a.isbn13 === b.isbn13)) return true;
  if (differ(a, b) || !identicalTitle(a.title, b.title)) return false;
  return !!a.v || !!a.isbn13 === !!b.isbn13 || !isShortTitle(a.title);
}

/** 백업 합치기: 같은 책은 읽음이면 읽음, 태그는 둘 다. 없는 책은 더함 */
export function mergeReads(mine: ReadStore | null | undefined, theirs: ReadStore | null | undefined): ReadStore {
  const out: ReadStore = { marks: [...(mine?.marks ?? [])], tags: uniqTags([...(mine?.tags ?? []), ...(theirs?.tags ?? [])]) };
  for (const m of theirs?.marks ?? []) {
    const book = { ...m, regNo: m.regNos?.[0] };
    const same = exactMark(out, book, m.v ? 'new' : 'old', (x) => canJoin(x, m));
    const other = exactMark(out, book, m.v ? 'old' : 'new');
    // '이 권은 아님'은 내 폰에 그 책 체크가 없을 때만 (합치면서 읽음을 끄지 않게)
    if (!same && m.off && findMark(out, book)) continue;
    // 새로 적은 체크와 옛 체크는 범위가 달라 둘 다 둔다
    // (화면에는 새 체크가 먼저 보이니 옛 체크의 읽음·태그도 거기에 합친다)
    if (same) out.marks = out.marks.map((x) => (x === same ? union(same, m) : x));
    else out.marks = [...out.marks, m.v && other ? union(m, other) : m];
    if (!m.v && other) out.marks = out.marks.map((x) => (x === other ? union(other, m) : x));
  }
  out.tags = uniqTags([...out.tags, ...out.marks.flatMap((m) => m.tags)]);
  return out;
}
