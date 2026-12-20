import { expect, it, vi } from 'vitest';
import { parseLoans } from '../src/sources/anyang-mypage.ts';
import { findLoanCover } from '../web/src/shelf.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

it('삭제한 알림은 다시 추가하지 않고 상태가 바뀌면 표시한다', () => {
  const store = new MemoryStore();
  const repo = new Repo(store);
  const n = { key: 'arrival:1', target: 'library', at: '2026-12-20', title: '예약', text: '준비 중' };
  repo.addNotices([n]);
  repo.markNoticesRead();
  repo.dismissNotice(n);
  const reopened = new Repo(store);
  reopened.addNotices([n]);
  expect(reopened.notices()).toEqual([]);
  const changed = { ...n, text: '도착' };
  reopened.addNotices([changed]);
  expect(reopened.notices()).toEqual([changed]);
});

it('등록번호와 ISBN, 연기 불가 문구를 구분한다', () => {
  const html = '<ul class="article-list"><li><p class="title">예시</p><p>등록번호 : AB1234</p><p>ISBN : 9788936434267</p><p>반납연기 : 예약자가 있어 연기 불가</p><p>대출일 : 2026.12.12</p></li></ul>';
  expect(parseLoans(html, '2026-12-20')[0]).toMatchObject({ regNo: 'AB1234', isbn13: '9788936434267', renewReason: '예약자가 있어 연기 불가' });
});

it('ISBN이 있으면 바로 표지를 찾고 다른 권의 표지는 쓰지 않는다', async () => {
  const api = { search: vi.fn().mockResolvedValue({ candidates: [{ title: '예시 2', thumbnail: 'wrong' }] }), cover: vi.fn().mockResolvedValue({ url: 'ok' }) };
  expect(await findLoanCover(api, '예시 1', '9788936434267')).toBe('ok');
  expect(api.search).not.toHaveBeenCalled();
  expect(await findLoanCover(api, '예시 1')).toBeNull();
});
