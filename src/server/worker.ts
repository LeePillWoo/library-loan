// Cloudflare Workers 진입점. 정적 파일(web/dist)은 wrangler.toml 의 [assets] 가 서빙한다.
import type { Env } from '../sources/index.ts';
import { refreshLibInfo } from '../sources/libinfo-refresh.ts';
import { createApp } from './app.ts';

const app = createApp({ gzip: false });

export default {
  fetch: app.fetch,
  /** 도서관 정보 자동 갱신 (wrangler.toml [triggers] 10분마다). 할 때가 된 일만 몇 개씩, 하루 25쪽 안팎 */
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    if (!env.LIBINFO) return;
    ctx.waitUntil(
      refreshLibInfo(env.LIBINFO).then(
        (r) => r.ran.length + r.failed.length > 0 && console.log(`libinfo: ${r.ran.join(', ') || '-'}${r.failed.length ? ` / 실패 ${r.failed.map(([id, e]) => `${id}(${e})`).join(', ')}` : ''}`),
        (e) => console.error('libinfo 갱신 실패', e),
      ),
    );
  },
};
