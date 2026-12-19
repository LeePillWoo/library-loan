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
/** 다른 주소에서 이 API 를 부를 수 있는 곳: 안드로이드 앱(Capacitor)뿐. 웹앱은 같은 주소라 CORS 가 필요 없다.
 *  다른 곳에 웹앱을 따로 올리면 CORS_ORIGINS 에 쉼표로 더한다. */
export const DEFAULT_CORS_ORIGINS = ['https://localhost', 'capacitor://localhost'];

/** 입력 길이 제한 (도서관 사이트에 이상한 검색을 떠넘기지 않게) */
export const LIMITS = { q: 100, title: 200, author: 60, authors: 5, id: 40 };

const clip = (v: string | undefined, max: number) => (v ?? '').trim().slice(0, max);

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  app.use('/api/*', async (c, next) => {
    const extra = (c.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter((s) => /^https?:\/\/[^/]+$/.test(s));
    return cors({ origin: [...DEFAULT_CORS_ORIGINS, ...extra], allowMethods: ['GET'], maxAge: 86400 })(c, next);
  });

  app.get('/api/health', (c) => c.json({ ok: true, mock: isMock(c.env) }));

  app.get('/api/search', async (c) => {
    const raw = (c.req.query('q') ?? '').trim();
    if (!raw) return c.json({ error: '검색어를 넣어 주세요' }, 400);
    if (raw.length > LIMITS.q) return c.json({ error: `검색어는 ${LIMITS.q}자까지예요` }, 400);
    const q = raw;
    return c.json(await searchBooks(c.env, q));
  });

  app.get('/api/availability', async (c) => {
    const result = await checkAvailability(c.env, {
      isbn: clip(c.req.query('isbn'), 20),
      title: clip(c.req.query('title'), LIMITS.title) || undefined,
      authors: (c.req.query('authors') ?? '')
        .split(',')
        .map((s) => s.trim().slice(0, LIMITS.author))
        .filter(Boolean)
        .slice(0, LIMITS.authors),
      pickupId: clip(c.req.query('pickup'), LIMITS.id) || undefined,
      savedPickupId: clip(c.req.query('savedPickup'), LIMITS.id) || undefined,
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
    // 내부 오류 내용은 로그에만 (응답에 넣지 않음)
    return c.json({ error: '조회 중 오류가 났어요' }, 502);
  });

  return app;
}
