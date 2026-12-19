// 웹앱 정적 빌드: web/src/main.ts → web/dist/app.js, web/public/* 복사.
// 결과물(web/dist)은 어디서나 서빙 가능 (Node 서버, Workers assets, 나중에 Capacitor/TWA).
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
rmSync('web/dist', { recursive: true, force: true });
mkdirSync('web/dist', { recursive: true });
cpSync('web/public', 'web/dist', { recursive: true });

// auto.html 은 백그라운드 작업(APK, WorkManager 의 화면 없는 WebView)이 여는 페이지
writeFileSync(
  'web/dist/auto.html',
  '<!doctype html><html lang="ko"><head><meta charset="utf-8" /><title>자동 신청</title><script src="./config.js"></script></head><body><script type="module" src="./auto.js"></script></body></html>\n',
);

const options = {
  entryPoints: { app: 'web/src/main.ts', auto: 'web/src/auto-entry.ts' },
  bundle: true,
  format: 'esm',
  target: ['es2020', 'chrome90', 'safari15'],
  // 바코드 스캐너처럼 큰 부분은 누를 때만 불러온다 (chunks/)
  outdir: 'web/dist',
  entryNames: '[name]',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  minify: !watch,
  sourcemap: watch,
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
