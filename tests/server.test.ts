import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.ts';

const env = { MOCK: '1' } as never;
const app = createApp();
const get = (path: string, origin?: string) => app.request(path, { headers: origin ? { Origin: origin } : {} }, env);

describe('server 보안', () => {
  it('CORS 는 앱(https://localhost)만 허용', async () => {
    expect((await get('/api/health', 'https://localhost')).headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect((await get('/api/health', 'https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
  });
  it('검색어 길이 제한', async () => {
    expect((await get(`/api/search?q=${'가'.repeat(101)}`)).status).toBe(400);
    expect((await get('/api/search?q=')).status).toBe(400);
  });
  it('ISBN 이 아니면 400', async () => {
    const r = await get('/api/availability?isbn=https://evil.example');
    expect(r.status).toBe(400);
  });
  it('정상 조회 (MOCK)', async () => {
    const r = await get('/api/availability?isbn=9791191037081');
    expect(r.status).toBe(200);
  });
});
