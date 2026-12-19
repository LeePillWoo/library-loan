// 내 PC 실행용: node --env-file-if-exists=.env (npm run dev) → http://localhost:8787
// API 와 웹앱(web/dist)을 함께 서빙한다. 폰에서는 같은 와이파이의 PC IP:8787 또는 Cloudflare Tunnel 주소로 접속.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Env } from '../sources/index.ts';
import { createApp } from './app.ts';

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
};

serve({ fetch: (req) => app.fetch(req, env), port, hostname: '0.0.0.0' }, (info) => {
  const mode = env.MOCK ? ' (샘플 데이터 모드)' : ' (도서관 홈페이지 실시간 조회)';
  console.log(`library-loan: http://localhost:${info.port}${mode}`);
});
