// 웹앱 정적 빌드: web/src/main.ts → web/dist/app.js, web/public/* 복사.
// 결과물(web/dist)은 어디서나 서빙 가능 (Node 서버, Workers assets, 나중에 Capacitor/TWA).
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');
rmSync('web/dist', { recursive: true, force: true });
mkdirSync('web/dist', { recursive: true });
cpSync('web/public', 'web/dist', { recursive: true });

const options = {
  entryPoints: ['web/src/main.ts'],
  bundle: true,
  format: 'esm',
  target: ['es2020', 'chrome90', 'safari15'],
  outfile: 'web/dist/app.js',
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
