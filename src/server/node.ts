// 내 PC 실행용: node --env-file-if-exists=.env (npm run dev) → http://localhost:8787
// API 와 웹앱(web/dist)을 함께 서빙한다. 폰에서는 같은 와이파이의 PC IP:8787 또는 Cloudflare Tunnel 주소로 접속.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Env } from '../sources/index.ts';
import { refreshLibInfo } from '../sources/libinfo-refresh.ts';
import { createApp } from './app.ts';
import { fileKv } from './libinfo-file.ts';

const api = createApp();
const app = new Hono<{ Bindings: Env }>();
app.route('/', api);
app.use('/*', serveStatic({ root: './web/dist' }));

const port = Number(process.env.PORT ?? 8787);
const env: Env = {
  KAKAO_REST_API_KEY: process.env.KAKAO_REST_API_KEY,
  DATA4LIBRARY_AUTH_KEY: process.env.DATA4LIBRARY_AUTH_KEY,
  MOCK: process.env.MOCK,
  HOLDINGS_SOURCE: process.env.HOLDINGS_SOURCE,
  CORS_ORIGINS: process.env.CORS_ORIGINS,
  LIBINFO: fileKv(),
};

// 도서관 정보 자동 갱신: LIBINFO_REFRESH=1 일 때만 (기본은 저장된 .cache/libinfo.json 만 씀, 도서관 사이트에 요청 안 함)
if (process.env.LIBINFO_REFRESH === '1' && !env.MOCK) {
  const tick = () => refreshLibInfo(env.LIBINFO!).then((r) => r.ran.length && console.log(`libinfo: ${r.ran.join(', ')}`), console.error);
  void tick();
  setInterval(tick, 10 * 60 * 1000);
}

serve({ fetch: (req) => app.fetch(req, env), port, hostname: '0.0.0.0' }, (info) => {
  const mode = env.MOCK ? ' (샘플 데이터 모드)' : ' (도서관 홈페이지 실시간 조회)';
  console.log(`library-loan: http://localhost:${info.port}${mode}`);
});
