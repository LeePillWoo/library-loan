// Cloudflare Workers 진입점. 정적 파일(web/dist)은 wrangler.toml 의 [assets] 가 서빙한다.
import { createApp } from './app.ts';

const app = createApp();

export default {
  fetch: app.fetch,
  // 2차: 감시·루틴 예약 실행 자리 (wrangler.toml 의 [triggers] crons 와 함께)
  // async scheduled(event, env, ctx) {},
};
