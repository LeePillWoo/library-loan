import { describe, expect, it } from 'vitest';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import { findPurpleMatch, refreshPurple } from '../web/src/purple-sync.ts';
import type { Api } from '../web/src/api.ts';
import type { BookCandidate } from '../src/core/types.ts';
import type { PurpleBook } from '../src/sources/purple.ts';

// 가짜 서버: 안양·의왕 검색 결과를 검색어별로 정해 두고, 물어본 검색어를 적어 둔다
function fakeApi(anyang: Record<string, BookCandidate[]>, uiwang: Record<string, BookCandidate[]> = {}) {
  const asked: string[] = [];
  const api = {
    async search(q: string, src?: 'uiwang') {
      asked.push(`${src ?? 'anyang'}:${q}`);
      return { source: src ?? 'site', candidates: (src ? uiwang : anyang)[q] ?? [] };
    },
    async availability(q: { isbn: string }) {
      asked.push(`av:${q.isbn}`);
      return { holdings: [{ libraryId: 'anyang-seoksu', state: 'available', callNos: ['E 813 K'] }] };
    },
  } as unknown as Api;
  return { api, asked };
}
const c = (title: string, author: string, isbn13: string): BookCandidate => ({ title, authors: [author], publisher: null, isbn13, isbn10: null, thumbnail: null, year: '2010' });
const book = (kplbn: string, title: string, surname: string): PurpleBook => ({ kplbn, title, author: null, surname, fiction: true, genre: null, ar: null, lexile: null, cover: null, kind: 'level', series: [], insertedAt: null });

describe('퍼플 책 찾기 (검색 순서)', () => {
  it('첫 검색에서 찾으면 더 묻지 않는다', async () => {
    const { api, asked } = fakeApi({ 'Write On!': [c('Write on!', 'by Nancy Krulik', '9780000000011')] });
    const r = await findPurpleMatch(api, { title: 'Write On!', surname: 'Krulik' });
    expect(r.match?.isbn13).toBe('9780000000011');
    expect(asked).toEqual(['anyang:Write On!']);
  });
  it('안양에 없으면 문장부호 뺀 검색어 → 의왕', async () => {
    const { api, asked } = fakeApi({}, { 'three cheers for who': [c('Three Cheers for ... Who ?', 'by Nancy Krulik ; illustrated', '9780000000110')] });
    const r = await findPurpleMatch(api, { title: 'Three Cheers for...Who?', surname: 'Krulik' });
    expect(r.match?.isbn13).toBe('9780000000110');
    expect(asked).toEqual(['anyang:Three Cheers for...Who?', 'anyang:Three Cheers for Who', 'uiwang:three cheers for who']);
  });
  it('그래도 없으면 후보를 남긴다', async () => {
    const { api } = fakeApi({ 'Nate the Great and the Missing Key': [c('Nate the great and the lost list', 'Marjorie Weinman Sharmat', '9780000000103')] });
    const r = await findPurpleMatch(api, { title: 'Nate the Great and the Missing Key', surname: 'Sharmat' });
    expect(r.match).toBeNull();
    expect(r.suggestions.map((s) => s.isbn13)).toEqual(['9780000000103']);
  });
});

describe('가져오기', () => {
  it('못 찾은 책은 후보와 같이 저장, 사람이 고른 책은 다음에 검색 없이 쓴다', async () => {
    const repo = new Repo(new MemoryStore());
    const books = [book('K1', 'Nate the Great and the Missing Key', 'Sharmat')];
    const { api } = fakeApi({ 'Nate the Great and the Missing Key': [c('Nate the great and the lost list', 'Marjorie Weinman Sharmat', '9780000000103')] });
    const w = await refreshPurple(repo, api, 'acc', { today: '2026-12-14', pickup: 'x', books });
    expect(w.entries[0]).toMatchObject({ status: 'none', suggestions: [{ isbn13: '9780000000103' }] });

    repo.savePurplePick('K1', { isbn13: '9780000000134', title: 'Nate the great and the missing key', authors: ['Sharmat'], picked: true });
    const again = fakeApi({});
    const w2 = await refreshPurple(repo, again.api, 'acc', { today: '2026-12-21', pickup: 'x', books });
    expect(again.asked).toEqual(['av:9780000000134']);
    expect(w2.entries[0]).toMatchObject({ status: 'found', match: { picked: true }, holdings: [{ libraryId: 'anyang-seoksu', state: 'available' }] });
  });
});
