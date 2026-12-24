// 의왕 서버가 http:// 주소로 이동시킬 때 (공개 응답 2026-12-24: / → 302 Location http://www.uwlib.or.kr/intro/index.do)
import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => ({ ...(await orig<object>()), CapacitorHttp: { request: native.request } }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal('navigator', { userAgent: 'test', onLine: true });
const { http } = await import('../web/src/library.ts');

beforeEach(() => {
  vi.stubGlobal('setTimeout', (fn: () => void) => (queueMicrotask(fn), 0));
  native.request.mockReset();
});

it('보낸 신청은 되풀이하지 않고, 결과 화면만 https GET 으로 이어 읽는다', async () => {
  native.request
    .mockResolvedValueOnce({ status: 302, url: 'https://www.uwlib.or.kr/unmanned/unmannedApplyProc.do', headers: { Location: 'http://www.uwlib.or.kr/unmanned/done.do' }, data: '' })
    .mockResolvedValueOnce({ status: 200, url: 'https://www.uwlib.or.kr/unmanned/done.do', headers: {}, data: '끝' });
  const r = await http('https://uwlib.or.kr/unmanned/unmannedApplyProc.do', { method: 'POST', data: { regNo: 'FAKE' } });
  expect(r).toEqual({ status: 200, url: 'https://www.uwlib.or.kr/unmanned/done.do', body: '끝' });
  const [first, second] = native.request.mock.calls.map((c) => c[0]);
  expect(first).toMatchObject({ method: 'POST', url: 'https://www.uwlib.or.kr/unmanned/unmannedApplyProc.do', data: { regNo: 'FAKE' } });
  expect(second).toMatchObject({ method: 'GET', url: 'https://www.uwlib.or.kr/unmanned/done.do' });
  expect(second.data).toBeUndefined();
  expect(second.headers['Content-Type']).toBeUndefined();
});

it('도서관 밖으로 이동하라면 따라가지 않고, 끝없이 돌지 않는다', async () => {
  native.request.mockResolvedValue({ status: 302, url: 'https://www.uwlib.or.kr/', headers: { location: 'https://example.org/' }, data: '' });
  expect((await http('https://www.uwlib.or.kr/')).status).toBe(302);
  expect(native.request).toHaveBeenCalledTimes(1);
  native.request.mockResolvedValue({ status: 302, url: 'https://www.uwlib.or.kr/', headers: { location: 'http://www.uwlib.or.kr/' }, data: '' });
  expect((await http('https://www.uwlib.or.kr/')).status).toBe(302);
  expect(native.request).toHaveBeenCalledTimes(7);
});
