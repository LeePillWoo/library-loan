// 도서관 사이트로 가는 요청 줄: 간격, 멈춘 요청, 줄 길이. 화면을 못 읽은 것과 '소장 없음' 가르기.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seoulNoon } from '../src/core/greeting.ts';
import { toIsoDate } from '../src/core/libraries.ts';
import { checkAvailability } from '../src/server/service.ts';
import { anyangClient } from '../src/sources/anyang.ts';
import { createPoliteFetch } from '../src/sources/polite.ts';
import { uiwangClient } from '../src/sources/uiwang.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const URL1 = 'https://library.example/a';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('politeFetch', () => {
  it('같은 사이트는 한 번에 하나씩, 간격을 둔다', async () => {
    const at: number[] = [];
    let open = 0;
    vi.stubGlobal('fetch', async () => {
      at.push(performance.now());
      expect(++open).toBe(1);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return new Response('ok');
    });
    const f = createPoliteFetch({ gapMs: 40 });
    await Promise.all([f(URL1), f(URL1), f(URL1)]);
    expect(at[1]! - at[0]!).toBeGreaterThan(30);
    expect(at[2]! - at[1]!).toBeGreaterThan(30);
  });
  it('답이 없는 요청은 끊고, 뒤 요청은 이어서 보낸다', async () => {
    let n = 0;
    vi.stubGlobal('fetch', (_: string, init: RequestInit) =>
      ++n === 1 ? new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))) : Promise.resolve(new Response('ok')),
    );
    const f = createPoliteFetch({ gapMs: 0, timeoutMs: 40 });
    const first = f(URL1);
    const second = f(URL1);
    await expect(first).rejects.toThrow('답하지 않아요');
    expect((await second).ok).toBe(true);
  });
  it('앞 요청이 영영 안 끝나도 막히지 않는다 (손님이 끊긴 경우)', async () => {
    let n = 0;
    vi.stubGlobal('fetch', () => (++n === 1 ? new Promise(() => {}) : Promise.resolve(new Response('ok'))));
    const f = createPoliteFetch({ gapMs: 0, timeoutMs: 40 });
    void f(URL1);
    expect((await f(URL1)).ok).toBe(true);
  });
  it('줄이 너무 길면 보내지 않고 알린다', async () => {
    const fetched = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetched);
    const f = createPoliteFetch({ gapMs: 5, maxWaiting: 2 });
    const all = await Promise.allSettled([f(URL1), f(URL1), f(URL1)]);
    expect(all.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect((await f(URL1)).ok).toBe(true); // 줄이 빠지면 다시 받는다
  });
});

describe('화면을 못 읽으면 소장 없음이 아니라 실패', () => {
  const ay = (html: string) => anyangClient(async () => new Response(html));
  const uw = (html: string) => uiwangClient(async () => new Response(html));
  const book = { speciesKey: '1', pubFormCode: 'MO' };
  it('안양 검색', async () => {
    expect(await ay('검색결과 총 <span id="totalCnt">\n0\n</span> 건 <div class="bookList listViewStyle"></div>').search('x')).toEqual({ total: 0, items: [] });
    await expect(ay('<html>점검 중입니다</html>').search('x')).rejects.toThrow('읽지 못했어요');
    await expect(ay(fx('anyang-search.html').replaceAll('fnDetail', 'fnView')).search('x')).rejects.toThrow('읽지 못했어요');
  });
  it('안양 소장정보', async () => {
    const page = fx('anyang-holdings.html');
    expect(await ay(page.replace(/<tbody>[\s\S]*<\/tbody>/, '<tbody></tbody>')).holdings(book)).toEqual([]);
    await expect(ay('<html>점검 중입니다</html>').holdings(book)).rejects.toThrow('읽지 못했어요');
    await expect(ay(page.replaceAll('<tr class="', '<tr data-x="')).holdings(book)).rejects.toThrow('읽지 못했어요');
  });
  it('의왕 검색', async () => {
    expect(await uw('총 <strong class="highlight">0</strong> 건 <ul class="listWrap"></ul>').search('x')).toEqual({ total: 0, items: [] });
    await expect(uw('<script>alert("자료 검색에 실패하였습니다")</script>').search('x')).rejects.toThrow('실패');
    await expect(uw('<html>점검 중입니다</html>').search('x')).rejects.toThrow('읽지 못했어요');
  });
});

describe('서버의 오늘은 한국 날짜', () => {
  it('UTC 로 전날이어도 한국 날짜', () => {
    expect(toIsoDate(seoulNoon(new Date('2026-12-20T16:00:00Z')))).toBe('2026-12-21');
  });
  it('한국 새벽에 어제 지난 반납예정일을 다음 반납일로 보이지 않고, 안양 화면이 깨지면 조회 못 함으로', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T16:00:00Z') });
    const row = (due: string) => `<tr class="MA"><td>석수도서관</td><td>대출중</td><td>${due}</td><td>813.6</td></tr>`;
    let broken = false;
    vi.stubGlobal('fetch', async (url: string) => {
      vi.setSystemTime(Date.now() + 1000); // 간격만큼 시각만 옮긴다
      if (broken) return new Response('<html>점검 중</html>');
      if (url.includes('collectionBookList')) return new Response(`소장 도서관 정보<tbody>${row('2026.12.20')}${row('2026.12.28')}</tbody>`);
      if (url.includes('uwlib')) return new Response('총 <strong class="highlight">0</strong> 건');
      return new Response(fx('anyang-search.html'));
    });
    const seoksu = async (isbn: string) => {
      const r = await checkAvailability({} as never, { isbn });
      return { r, h: r.holdings.find((x) => x.libraryId === 'anyang-seoksu')! };
    };
    expect((await seoksu('9788936434120')).h).toMatchObject({ state: 'onLoan', earliestDue: '2026-12-28' });
    broken = true;
    const { r, h } = await seoksu('9791191037081');
    expect(h.state).toBe('unknown');
    expect(r.caveats.join()).toContain('안양 도서관 조회 실패');
  });
});
