import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { LIBRARIES } from '../core/libraries.ts';
import { PICKUP_CONFIG } from '../core/pickup.ts';
import { RULES } from '../core/quota.ts';
import { LINKS } from '../core/urls.ts';
import type { Library } from '../core/types.ts';
import { isMock, type Env } from '../sources/index.ts';
import { LIBINFO_KEY, serveDoc, type LibInfoState } from '../sources/libinfo-refresh.ts';
import { mockLibInfo } from '../sources/mock.ts';
import { BadRequest, bookCover, bookIntro, checkAvailability, searchBooks } from './service.ts';
import { toIsbn13 } from '../core/urls.ts';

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

/** 앱에 보낼 도서관: 빈 칸과 서버만 쓰는 칸(홈페이지 표기 이름·정보나루 코드)은 뺀다 */
export function compactLibrary(l: Library): Partial<Library> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(l)) if (v !== null && v !== undefined && !['siteName', 'aliases', 'libCode'].includes(k)) out[k] = v;
  return out as Partial<Library>;
}

const clip = (v: string | undefined, max: number) => (v ?? '').trim().slice(0, max);

/** gzip: 내 PC(Node)는 직접 줄인다. Workers 는 Cloudflare 가 손님의 Accept-Encoding 대로 줄이므로 끈다
 *  (Workers 에 오는 요청엔 Cloudflare 가 gzip 을 붙여 넣어서, 직접 줄이면 gzip 을 못 받는 손님에게도 gzip 이 간다) */
export function createApp(opts: { gzip?: boolean } = {}) {
  const app = new Hono<{ Bindings: Env }>();

  app.use('/api/*', async (c, next) => {
    const extra = (c.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter((s) => /^https?:\/\/[^/]+$/.test(s));
    return cors({ origin: [...DEFAULT_CORS_ORIGINS, ...extra], allowMethods: ['GET'], maxAge: 86400 })(c, next);
  });

  if (opts.gzip !== false) app.use('/api/*', compress());

  app.get('/api/health', (c) => c.json({ ok: true, mock: isMock(c.env) }));

  app.get('/api/search', async (c) => {
    const raw = (c.req.query('q') ?? '').trim();
    if (!raw) return c.json({ error: '검색어를 넣어 주세요' }, 400);
    if (raw.length > LIMITS.q) return c.json({ error: `검색어는 ${LIMITS.q}자까지예요` }, 400);
    const q = raw;
    // src=uiwang: 안양에 없는 책을 의왕에서 찾을 때 (퍼플 소장 찾기)
    return c.json(await searchBooks(c.env, q, c.req.query('src') === 'uiwang' ? { src: 'uiwang' } : {}));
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
      libraries: LIBRARIES.map(compactLibrary),
      pickup: PICKUP_CONFIG,
      rules: RULES,
      links: LINKS,
      source: isMock(c.env) ? 'mock' : c.env.HOLDINGS_SOURCE === 'data4library' && c.env.DATA4LIBRARY_AUTH_KEY ? 'data4library' : 'site',
    }),
  );

  /** 책 소개 (카카오 키 없이도): 안양시립도서관 책 상세의 '책소개'. 책 정보 팝업에서 소개가 없을 때만 */
  app.get('/api/bookintro', async (c) => {
    const isbn = toIsbn13(clip(c.req.query('isbn'), 20).replace(/-/g, ''));
    if (!isbn) return c.json({ error: 'ISBN 을 넣어 주세요' }, 400);
    c.header('Cache-Control', 'public, max-age=86400');
    // title: 안양에 없는 책이면 의왕 목록에서 같은 ISBN 을 찾을 때 쓴다
    return c.json(await bookIntro(c.env, isbn, clip(c.req.query('title'), LIMITS.title) || null));
  });

  /** 표지 (목록에 표지가 없는 책): 안양 검색 결과 → 의왕 목록 → Open Library. 출처를 같이 준다 */
  app.get('/api/cover', async (c) => {
    const isbn = toIsbn13(clip(c.req.query('isbn'), 20).replace(/-/g, ''));
    const title = clip(c.req.query('title'), LIMITS.title);
    if (!isbn && (!title || c.req.query('isbn'))) return c.json({ error: 'ISBN 또는 제목을 넣어 주세요' }, 400);
    const ref = c.req.query('detail')?.match(/^(\d{1,20}):(\d{1,20}):([A-Z]{1,4})$/);
    const result = await bookCover(c.env, isbn ?? '', title, undefined, {
      author: clip(c.req.query('author'), LIMITS.author),
      regNo: c.req.query('reg')?.match(/^[a-zA-Z0-9-]{4,24}$/)?.[0],
      detail: ref ? { speciesKey: ref[1]!, bookKey: ref[2]!, pubFormCode: ref[3]! } : undefined,
      skipHost: clip(c.req.query('skip'), 255),
    });
    c.header('Cache-Control', result.url ? 'public, max-age=604800' : 'public, max-age=60');
    return c.json(result);
  });

  /** 도서관 정보 자동 갱신 결과 (운영 시간·휴관 달력·임시 휴관·공지). cron 이 KV 에 넣어 둔 것을 줄여서 */
  app.get('/api/libinfo', async (c) => {
    if (isMock(c.env)) return c.json(mockLibInfo());
    const raw = c.env.LIBINFO ? await c.env.LIBINFO.get(LIBINFO_KEY, { type: 'text', cacheTtl: 300 }) : null;
    const doc = serveDoc(raw ? (JSON.parse(raw) as LibInfoState) : null);
    c.header('Cache-Control', 'public, max-age=600');
    return c.json(doc);
  });

  // 2차 기능 자리: /api/watch (감시 목록), /api/routines (루틴), /mcp (MCP 서버) — 이번엔 만들지 않음

  app.onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400);
    console.error(err);
    // 내부 오류 내용은 로그에만 (응답에 넣지 않음)
    return c.json({ error: '조회 중 오류가 났어요' }, 502);
  });

  return app;
}
