import { describe, expect, it } from 'vitest';
import { bookCover, bookInfoData, bookRow, bookTitleBtn, coverLookup, refFromDataset } from '../web/src/book-row.ts';
import { moveItem as moveIndex } from '../web/src/drag-sort.ts';
import { reorderWithin, groupByWeek, type ReadingItem } from '../src/core/schedule.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe('책 한 줄 공용 (book-row)', () => {
  it('표지: 그림이 있어도 콩이를 깔아 둔다 (못 받으면 그림만 빠짐)', () => {
    const withImg = bookCover('https://example.invalid/a.jpg', esc, 'lg');
    expect(withImg).toContain('bk-cover lg');
    expect(withImg).toContain('class="mascot"');
    expect(withImg).toContain('<img src="https://example.invalid/a.jpg"');
    const blank = bookCover(null, esc, 'sm');
    expect(blank).toContain('class="mascot"');
    expect(blank).not.toContain('<img');
    expect(bookCover(null, esc, 'md', { mood: 'sleepy' })).toContain('M47 63q4 3 8 0');
  });

  it('제목 버튼은 책 정보에 넘길 값을 data-bi-* 로 들고, 다시 그대로 읽힌다', () => {
    const ref = { title: '마법의 "숲"', isbn13: '9780000000001', authors: ['가나', '다라'], publisher: '예시출판', cover: 'https://example.invalid/c.jpg' };
    const html = bookTitleBtn(ref, esc);
    expect(html).toContain('data-bi-title="마법의 &quot;숲&quot;"');
    expect(html).toContain('data-bi-isbn="9780000000001"');
    // DOM 없이: 속성 값을 dataset 모양으로 꺼내 본다
    const plain = { ...ref, title: '마법의 숲' };
    const d: Record<string, string> = {};
    for (const m of bookInfoData(plain, esc).matchAll(/data-bi-(\w+)="([^"]*)"/g)) d[`bi${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)}`] = m[2]!;
    expect(refFromDataset(d)).toEqual(plain);
  });

  it('모르는 값은 속성을 안 붙인다 (내 서재는 제목뿐)', () => {
    const html = bookTitleBtn({ title: '혼자 책' }, esc, { cls: 'lib-name' });
    expect(html).toContain('class="bi-title lib-name"');
    expect(html).not.toContain('data-bi-isbn');
    expect(refFromDataset({ biTitle: '혼자 책' })).toEqual({ title: '혼자 책', isbn13: null, authors: [], publisher: null, cover: null });
  });

  it('책 한 줄: 표지도 제목도 누르면 책 정보, 오른쪽 칩', () => {
    const html = bookRow({ title: '책', cover: null }, esc, { cls: 'hist-row', side: '<span class="due-chip">D-3</span>' });
    expect(html.startsWith('<li class="bk-row hist-row">')).toBe(true);
    expect(html.match(/data-bi-title="책"/g)).toHaveLength(2);
    expect(html).toContain('bk-row-side');
    expect(bookRow({ title: '책' }, esc, { tag: 'div' }).startsWith('<div')).toBe(true);
  });

  it('도서관 기록 표지: 읽을 목록 id → 제목 → 퍼플 제목 순서로 찾는다', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveReadingList([
      { id: 'r1', title: '같은 제목', week: null, order: 0, cover: 'https://example.invalid/r1.jpg' },
      { id: 'r2', title: '같은 제목', week: null, order: 1, cover: 'https://example.invalid/r2.jpg' },
    ]);
    const find = coverLookup(repo);
    expect(find('같은 제목', 'r1')).toBe('https://example.invalid/r1.jpg');
    expect(find(' 같은 제목 ')).toBe('https://example.invalid/r2.jpg');
    expect(find('없는 책')).toBeNull();
  });
});

describe('끌어 옮기기 순서', () => {
  it('moveIndex: 앞으로·뒤로', () => {
    expect(moveIndex(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveIndex(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveIndex(['a'], 0, 5)).toEqual(['a']);
  });

  it('reorderWithin: 같은 주 안 순서만 바뀌고 다른 주는 그대로', () => {
    const items: ReadingItem[] = [
      { id: 'a', title: 'A', week: '2026-12-21', order: 0 },
      { id: 'x', title: 'X', week: '2026-12-28', order: 1 },
      { id: 'b', title: 'B', week: '2026-12-21', order: 2 },
      { id: 'c', title: 'C', week: '2026-12-21', order: 5 },
    ];
    const out = reorderWithin(items, ['c', 'a', 'b']);
    expect(groupByWeek(out)[0]!.items.map((i) => i.id)).toEqual(['c', 'a', 'b']);
    expect(out.find((i) => i.id === 'x')!.order).toBe(1);
    expect(new Set(out.map((i) => i.order)).size).toBe(4);
    // 모르는 id 가 섞이면 손대지 않는다
    expect(reorderWithin(items, ['a', 'zz'])).toBe(items);
  });
});
