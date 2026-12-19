import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { LIBRARIES } from '../core/libraries.ts';
import { PICKUP_CONFIG } from '../core/pickup.ts';
import { RULES } from '../core/quota.ts';
import { LINKS } from '../core/urls.ts';
import { isMock, type Env } from '../sources/index.ts';
import { BadRequest, checkAvailability, searchBooks } from './service.ts';

/**
 * API 라우트. Workers(src/server/worker.ts)와 Node(src/server/node.ts)가 같은 앱을 쓴다.
 * 환경변수는 c.env 로 받는다 (Node 에서는 process.env 를 넘겨줌).
 *
 * 원칙: 이 서버는 조회만 한다. 도서관 로그인·신청은 하지 않는다 (신청 버튼은 사용자가 누름).
 */
export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.use('/api/*', async (c, next) => {
    const allowed = (c.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return cors({ origin: allowed.length ? allowed : '*' })(c, next);
  });

  app.get('/api/health', (c) => c.json({ ok: true, mock: isMock(c.env) }));

  app.get('/api/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (!q) return c.json({ error: '검색어를 넣어 주세요' }, 400);
    return c.json(await searchBooks(c.env, q));
  });

  app.get('/api/availability', async (c) => {
    const result = await checkAvailability(c.env, {
      isbn: c.req.query('isbn') ?? '',
      title: c.req.query('title'),
      authors: (c.req.query('authors') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      pickupId: c.req.query('pickup'),
      savedPickupId: c.req.query('savedPickup'),
      includeUiwang: c.req.query('uiwang') === '1',
    });
    return c.json(result);
  });

  /** 도서관 목록·수령처 기본값·규정·링크 (앱이 처음 켜질 때 받아 둠) */
  app.get('/api/config', (c) =>
    c.json({
      libraries: LIBRARIES,
      pickup: PICKUP_CONFIG,
      rules: RULES,
      links: LINKS,
      source: isMock(c.env) ? 'mock' : c.env.HOLDINGS_SOURCE === 'data4library' && c.env.DATA4LIBRARY_AUTH_KEY ? 'data4library' : 'site',
    }),
  );

  // 2차 기능 자리: /api/watch (감시 목록), /api/routines (루틴), /mcp (MCP 서버) — 이번엔 만들지 않음

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: '조회 중 오류가 났어요', detail: err.message }, 502);
  });

  return app;
}
