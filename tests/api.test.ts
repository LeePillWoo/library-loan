import { afterEach, expect, it, vi } from 'vitest';
import { Api } from '../web/src/api.ts';

afterEach(() => vi.unstubAllGlobals());

const reply = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }));

it('서버 대신 웹페이지가 오면(공용 와이파이 로그인 화면) 빈 결과로 넘기지 않고 쉬운 말로 알린다', async () => {
  const api = new Api(() => 'https://server.invalid');
  for (const body of ['<html>와이파이 로그인</html>', '', 'null']) {
    reply(body);
    await expect(api.search('책')).rejects.toThrow('서버에 닿지 못했어요');
  }
  reply('{"error":"잠시 뒤 다시 해 주세요"}', 503);
  await expect(api.search('책')).rejects.toThrow('잠시 뒤 다시 해 주세요');
  reply('<html>', 502);
  await expect(api.search('책')).rejects.toThrow('서버 오류 (502)');
  reply('{"source":"site","candidates":[]}');
  expect((await api.search('책')).candidates).toEqual([]);
});
