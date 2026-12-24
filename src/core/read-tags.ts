// 빌린 책 '읽었어요' 체크 + 읽은 사람 태그 (순수 함수).
// 같은 책 = ISBN 이 같거나 제목(titleKey)이 같음. 내 서재·대출 이력은 제목뿐이라 제목으로 맞춘다.
// 저장은 이 폰(localStorage 'read-marks'·'read-tags'), 백업 파일에는 넣는다(가족 데이터). 진단·서버에는 넣지 않는다.
import { titleKey } from './account.ts';
import { localDay } from './libraries.ts';

export interface ReadMark {
  /** 제목 열쇠 (titleKey) */
  key: string;
  title: string;
  isbn13?: string | null;
  read: boolean;
  readAt?: string | null;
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

export function findMark(store: ReadStore, book: BookLike): ReadMark | null {
  const k = titleKey(book.title);
  return store.marks.find((m) => (book.isbn13 && m.isbn13 === book.isbn13) || (k && m.key === k)) ?? null;
}

/** 읽음·태그를 바꾼 새 저장값. 읽지 않음 + 태그 없음이면 기록을 뺀다 */
export function setMark(store: ReadStore, book: BookLike, patch: { read?: boolean; tags?: string[] }, nowIso: string): ReadStore {
  const old = findMark(store, book);
  const read = patch.read ?? old?.read ?? false;
  const tags = uniqTags(patch.tags ?? old?.tags ?? []);
  const rest = store.marks.filter((m) => m !== old);
  const known = uniqTags([...store.tags, ...tags]);
  if (!read && !tags.length) return { marks: rest, tags: known };
  const mark: ReadMark = {
    key: old?.key || titleKey(book.title),
    title: old?.title || book.title,
    isbn13: book.isbn13 || old?.isbn13 || null,
    read,
    readAt: read ? (old?.read ? (old.readAt ?? localDay(nowIso)) : localDay(nowIso)) : null,
    tags,
    updatedAt: nowIso,
  };
  return { marks: [mark, ...rest], tags: known };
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
    .filter((m) => m.read || m.tags.length);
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
  const k = titleKey(book.title);
  let changed = false;
  const next = items.map((i) => {
    const same = (book.isbn13 && (i.isbn13 === book.isbn13 || i.alternates?.includes(book.isbn13))) || (k && titleKey(i.title) === k);
    if (!same || !!i.done === read) return i;
    changed = true;
    return { ...i, done: read };
  });
  return changed ? next : null;
}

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
      }),
    )
    .filter((m) => m.read || m.tags.length);
  const tags = uniqTags(Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string') : []);
  return { marks, tags };
}

/** 백업 합치기: 같은 책은 읽음이면 읽음, 태그는 둘 다. 없는 책은 더함 */
export function mergeReads(mine: ReadStore | null | undefined, theirs: ReadStore | null | undefined): ReadStore {
  const out: ReadStore = { marks: [...(mine?.marks ?? [])], tags: uniqTags([...(mine?.tags ?? []), ...(theirs?.tags ?? [])]) };
  for (const m of theirs?.marks ?? []) {
    const old = findMark(out, m);
    if (!old) out.marks.push(m);
    else {
      const merged: ReadMark = { ...old, read: old.read || m.read, readAt: old.readAt ?? m.readAt ?? null, tags: uniqTags([...old.tags, ...m.tags]), isbn13: old.isbn13 || m.isbn13 || null };
      out.marks = out.marks.map((x) => (x === old ? merged : x));
    }
  }
  out.tags = uniqTags([...out.tags, ...out.marks.flatMap((m) => m.tags)]);
  return out;
}
