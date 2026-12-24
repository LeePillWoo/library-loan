import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api, Availability } from '../web/src/api.ts';
import { wrongBook } from '../web/src/autorun.ts';
import { isOtherEdition, libraryBook, openBookInfo, pickCandidate, type BookInfoCtx } from '../web/src/bookinfo.ts';
import { findBook } from '../web/src/find-book.ts';
import { repairLinks } from '../web/src/repair-links.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import { SIMILAR_TEXT } from '../src/core/same-book.ts';
import type { BookCandidate } from '../src/core/types.ts';

const c = (title: string, author: string, isbn13: string): BookCandidate => ({ title, authors: [author], publisher: '출판사', isbn13, isbn10: null, thumbnail: `https://x.example/${isbn13}.jpg`, year: '2010' });
const ZANG = c('Rocky Zang in the amazing Mr. Magic', 'Megan McDonald', '9780000000201');
const GIZMO = c('Gizmo', 'by Ellen Miles', '9780000000300');
const OWNED = [{ libraryId: 'anyang-seoksu', state: 'available' as const }];
const av = (book: BookCandidate | null, asked: string): Availability => ({ isbn13: asked, title: book?.title ?? null, book, holdings: book ? OWNED : [], uiwangChecked: true, pickupId: 'anyang-seoksu', links: {}, caveats: [], advice: { kind: 'wishBook', message: '' } }) as never;
/** 찾는 말 → 결과. ISBN 도 검색어 */
const fake = (by: Record<string, BookCandidate[]>) => {
  const asked: string[] = [];
  const search = async (q: string, src?: 'uiwang') => (asked.push(`${src ?? ''}${q}`), by[q] ?? []);
  return { asked, search, api: { search: async (q: string, src?: 'uiwang') => ({ source: 'site', candidates: await search(q, src) }), availability: async (q: { isbn: string }) => av(Object.values(by).flat().find((x) => x.isbn13 === q.isbn) ?? null, q.isbn) } as unknown as Api };
};
const o = { day: '2026-12-24', pickup: 'x', onUpdate: () => {} };

describe('업데이트 뒤 저장된 연결 다시 보기', () => {
  it('읽을 목록: 다른 책이 붙은 항목만 확인 필요로. 아무것도 지우지 않고, 맞는 책은 다시 묻지 않는다', async () => {
    const repo = new Repo(new MemoryStore());
    const items = [
      { id: 'r1', title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13, week: '2026-12-21', order: 1, memo: '메모' },
      { id: 'r2', title: 'Gizmo', authors: ['Ellen Miles'], isbn13: GIZMO.isbn13, week: null, order: 2 },
      { id: 'r3', title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13, week: null, order: 3, done: true },
    ];
    repo.saveReadingList(items);
    const f = fake({ [ZANG.isbn13!]: [ZANG], [GIZMO.isbn13!]: [GIZMO] });
    await repairLinks(repo, f.api, o);
    const [a, b, d] = repo.readingList();
    expect(a).toMatchObject({ ...items[0], needsChoice: expect.stringContaining(SIMILAR_TEXT) });
    expect(b).toMatchObject({ ...items[1], confirmedIsbn: GIZMO.isbn13 });
    expect(d).toEqual(items[2]);
    expect(f.asked).toHaveLength(2);
    await repairLinks(repo, f.api, { ...o, day: '2026-12-25' });
    expect(f.asked).toHaveLength(2);
  });
  it('퍼플: 잘못 붙은 책을 끊고 한 번만 다시 찾는다', async () => {
    const repo = new Repo(new MemoryStore());
    repo.savePurpleWeeks([{ accountId: 'a', week: '2026-12-21', fetchedAt: '2026-12-21T02:00:00.000Z', entries: [{ book: { kplbn: 'K', title: 'Rocky', author: 'Ellen Miles', surname: 'Miles', series: [], insertedAt: null }, match: { isbn13: ZANG.isbn13, title: ZANG.title, authors: ZANG.authors }, status: 'found', holdings: [] }] } as never]);
    const real = c('Rocky', 'Ellen Miles', '9780000000218');
    const f = fake({ Rocky: [ZANG], 'rocky miles': [real] });
    await repairLinks(repo, f.api, o);
    expect(repo.purpleWeeks()[0]!.entries[0]).toMatchObject({ status: 'found', match: { isbn13: real.isbn13 } });
    const n = f.asked.length;
    await repairLinks(repo, f.api, o);
    expect(f.asked).toHaveLength(n);
  });
});

describe('책 찾기·보여주기', () => {
  it('첫 검색 결과를 그냥 쓰지 않는다. 확실하지 않으면 후보만', async () => {
    const r = await findBook(fake({ Rocky: [ZANG, c('Rocky', 'John Smith', '9780000000232')] }).search, { title: 'Rocky', authors: ['Ellen Miles'] });
    expect(r.book).toBeNull();
    expect(r.similar[0]!.isbn13).toBe('9780000000232');
    expect(pickCandidate({ title: 'Rocky', authors: ['Ellen Miles'] }, [ZANG])).toBeNull();
  });
  it('다른 판의 소장이면 제목·저자·표지·ISBN 이 모두 도서관 책의 것', () => {
    const lib = { ...GIZMO, title: 'Puppy place. 33, Gizmo', thumbnail: null };
    const asked = { ...c('Gizmo', 'Ellen Miles', '9780000000324'), description: '다른 판 소개' };
    const a = av(lib, asked.isbn13!);
    expect(isOtherEdition(a)).toBe(true);
    expect(libraryBook(asked, a)).toMatchObject({ title: lib.title, isbn13: lib.isbn13, thumbnail: null, description: null });
  });
  it('자동 신청: 소장을 돌려준 책이 다르면 이유, 소장이 없으면 볼 것 없음', () => {
    const item = { title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13 };
    expect(wrongBook(item, av(ZANG, ZANG.isbn13!))).toContain(SIMILAR_TEXT);
    expect(wrongBook(item, av(null, ZANG.isbn13!))).toBeNull();
    expect(wrongBook({ title: 'Gizmo', authors: ['Ellen Miles'], isbn13: GIZMO.isbn13 }, av(GIZMO, GIZMO.isbn13!))).toBeNull();
  });
});

describe('책 정보 시트', () => {
  afterEach(() => vi.unstubAllGlobals());
  async function open(ref: { title: string; authors?: string[]; isbn13?: string | null }, by: Record<string, BookCandidate[]>) {
    const el = { open: true, dataset: {} as Record<string, string>, querySelector: () => null, querySelectorAll: () => [] };
    vi.stubGlobal('document', { getElementById: () => el });
    const f = fake(by);
    const html: string[] = [];
    const ctx = { esc: String, icon: () => '', libName: String, native: false, today: () => '2026-12-24', myLibraryIds: () => [], openSheet: (h: string) => html.push(h), toast: () => {}, search: f.search, availability: (b: BookCandidate) => f.api.availability({ isbn: b.isbn13! }), readingItemFor: () => null, closedTag: () => '', run: () => {}, openSearch: () => {}, openFull: null } as unknown as BookInfoCtx;
    await openBookInfo(ref, ctx);
    return html.at(-1)!;
  }
  it('다른 책의 ISBN 이 붙어 있으면 그 책을 보여 주지 않고 다시 찾는다', async () => {
    const html = await open({ title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13 }, { [ZANG.isbn13!]: [ZANG], Rocky: [ZANG, c('Rocky', 'Ellen Miles', '9780000000249')] });
    expect(html).toContain('ISBN 9780000000249');
    expect(html).not.toContain('Rocky Zang');
  });
  it('확실한 책이 없으면 후보를 보여 주고 고르게 한다', async () => {
    const html = await open({ title: 'Rocky', authors: ['Ellen Miles'] }, { Rocky: [c('Rocky', 'John Smith', '9780000000256')] });
    expect(html).toContain(SIMILAR_TEXT);
    expect(html).toContain('John Smith');
  });
});
