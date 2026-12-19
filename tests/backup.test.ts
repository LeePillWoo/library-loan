import { describe, expect, it } from 'vitest';
import { applyBackup, buildBackup, parseBackup, type BackupData } from '../src/core/backup.ts';
import { appIntentUrl, bookShareUrl, parseBookLink } from '../src/core/urls.ts';

const mine: BackupData = {
  settings: { defaultPickupId: 'a', activeAccountId: 'acc1', autoApply: { acc1: { enabled: true } }, apiBase: 'https://x' },
  reading: [{ id: 'r1', title: '소년이 온다', isbn13: '9788936434120', order: 1 }],
  records: [{ id: 'k1', kind: 'interloan', title: '혼모노', libraryId: 'anyang-seoksu', status: 'requested', requestedAt: '2026-12-01' } as BackupData['records'][number]],
  watch: [],
};

describe('백업', () => {
  it('기기·계정 설정은 파일에 넣지 않는다 (로그인 정보 없음)', () => {
    const f = buildBackup(mine, new Date('2026-12-19T00:00:00Z'));
    expect(f.app).toBe('library-loan');
    expect(f.settings).toEqual({ defaultPickupId: 'a' });
    const text = JSON.stringify(f);
    expect(text).not.toMatch(/acc1|cookie|password|autoApply/);
  });

  it('다른 파일·깨진 파일은 거절', () => {
    expect(() => parseBackup('nope')).toThrow('JSON');
    expect(() => parseBackup('{"app":"other","reading":[]}')).toThrow('이 앱의');
    expect(() => parseBackup('{"x":1}')).toThrow('내용이 없어요');
  });

  it('합치기: 내 설정 유지, 없는 책만 뒤에 더함', () => {
    const file = parseBackup(
      JSON.stringify({
        app: 'library-loan',
        settings: { defaultPickupId: 'b', activeAccountId: 'other' },
        reading: [
          { id: 'x1', title: '소년이 온다 (리커버)', isbn13: '9788936434120', order: 1 },
          { id: 'x2', title: '혼모노', isbn13: null, order: 2 },
          { bad: true },
        ],
        records: [],
        watch: [{ isbn13: '9791141602567', title: '혼모노', addedAt: '2026-12-10' }],
      }),
    );
    expect(file.settings).toEqual({ defaultPickupId: 'b' });
    const r = applyBackup(mine, file, 'merge');
    expect(r.added).toEqual({ reading: 1, records: 0, watch: 1 });
    expect(r.data.settings).toBe(mine.settings);
    expect(r.data.reading.map((x) => x.title)).toEqual(['소년이 온다', '혼모노']);
    expect(r.data.reading[1]!.order).toBe(2);
  });

  it('덮어쓰기: 파일 내용으로, 기기 설정은 내 것 유지', () => {
    const file = parseBackup(JSON.stringify({ settings: { defaultPickupId: 'b' }, reading: [], records: [] }));
    const r = applyBackup(mine, file, 'overwrite');
    expect(r.data.reading).toEqual([]);
    expect(r.data.settings).toMatchObject({ defaultPickupId: 'b', activeAccountId: 'acc1' });
  });
});

describe('책 링크', () => {
  it('ISBN·제목만 담고 다시 읽는다', () => {
    const url = bookShareUrl('https://library-loan.example.dev/', '9788936434120', '소년이 온다');
    expect(url).toBe('https://library-loan.example.dev/?isbn=9788936434120&t=%EC%86%8C%EB%85%84%EC%9D%B4+%EC%98%A8%EB%8B%A4');
    expect(parseBookLink(url)).toEqual({ isbn13: '9788936434120', title: '소년이 온다' });
    expect(parseBookLink('libraryloan://book?isbn=89-364-3412-0&t=x')).toEqual({ isbn13: '9788936434120', title: 'x' });
    expect(parseBookLink('?q=1')).toBeNull();
    expect(parseBookLink('?t=<script>')!.title).toBe('script');
  });
  it('앱 여는 intent 링크', () => {
    expect(appIntentUrl('9788936434120', '소년이 온다', 'https://w/?isbn=9788936434120')).toMatch(/^intent:\/\/book\?isbn=9788936434120&t=.+#Intent;scheme=libraryloan;package=io\.github\.leepillwoo\.libraryloan;S\.browser_fallback_url=https%3A/);
  });
});
