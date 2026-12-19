// node scripts/icons.mjs — 콩이 아이콘과 마스크 미리보기 생성 (screenshots.ts와 같은 브라우저).
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const mint = '#9be8cf';
const web = 'web/public';
const res = 'android/app/src/main/res';
const svg = (box, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>`;

// mascot.ts의 책 읽는 콩이. 108dp 레이어 가운데 지름 66dp에 귀와 책까지 넣는다.
const head = `
  <g fill="white">
    <rect x="35" y="26" width="13" height="30" rx="6.5" transform="rotate(-10 41.5 41)"/>
    <rect x="60" y="26" width="13" height="30" rx="6.5" transform="rotate(10 66.5 41)"/>
    <path d="M28 59C28 46 39 38 54 38S80 46 80 59C80 70 69 75 54 75S28 70 28 59Z"/>
  </g>`;
const ears = `<path d="M39.8 32.2 41.4 41M68.2 32.2 66.6 41" fill="none" stroke-width="5.5" stroke-linecap="round"/>`;
const eyes = `<circle cx="43.5" cy="54.5" r="3.3"/><circle cx="64.5" cy="54.5" r="3.3"/>
    <path d="M51.3 58Q54 61.2 56.7 58" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/>`;
const book = `M54 66Q46 62 36 62Q34 62 34 64V75Q34 77 36 77Q46 77 54 81Q62 77 72 77Q74 77 74 75V64Q74 62 72 62Q62 62 54 66Z`;
const paws = `<circle cx="35" cy="69" r="4.2"/><circle cx="73" cy="69" r="4.2"/>`;
const kong = `${head}
  <g stroke="#ffb3c3">${ears}</g>
  <g fill="#492f40" color="#492f40">${eyes}</g>
  <g fill="white"><circle cx="44.4" cy="53.4" r="1"/><circle cx="65.4" cy="53.4" r="1"/></g>
  <g fill="#ffabb9"><ellipse cx="36.5" cy="60" rx="4" ry="2.5"/><ellipse cx="71.5" cy="60" rx="4" ry="2.5"/></g>
  <path d="${book}" fill="#fa775b"/>
  <path d="M54 66Q46 62 36 62M54 66Q62 62 72 62" stroke="#fff4d0" stroke-width="2.6" fill="none"/>
  <path d="M54 67V80" stroke="#c74739" stroke-width="2"/>
  <g fill="white">${paws}</g>`;

// 테마 아이콘은 색 대신 투명한 부분으로 표정과 책을 구분한다.
const mono = `
  <mask id="features" maskUnits="userSpaceOnUse" x="0" y="0" width="108" height="108">
    <rect width="108" height="108" fill="white"/>
    <g stroke="black">${ears}</g>
    <g fill="black" color="black">${eyes}</g>
    <path d="${book}" fill="white" stroke="black" stroke-width="3"/>
    <path d="M54 64V82" stroke="black" stroke-width="2.6"/>
    <g fill="black">${paws}</g>
  </mask>
  <g mask="url(#features)">${head}<path d="${book}" fill="white"/></g>`;

const layer = (body) => svg('0 0 108 108', body);
const tile = (radius) => svg('18 18 72 72', `
  <rect x="18" y="18" width="72" height="72" rx="${radius}" fill="${mint}"/>${kong}
`);
const icon = tile(16);
writeFileSync(web + '/icon.svg', icon + '\n');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const page = await browser.newPage();
async function png(path, size, art) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent('<style>body{margin:0}svg{display:block;width:100%}</style>' + art);
  await page.screenshot({ path, omitBackground: true });
}

try {
  for (const [density, scale] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const base = res + '/mipmap-' + density + '/ic_launcher';
    await png(base + '.png', 48 * scale, icon);
    await png(base + '_round.png', 48 * scale, tile(36));
    await png(base + '_foreground.png', 108 * scale, layer(kong));
    await png(base + '_monochrome.png', 108 * scale, layer(mono));
  }
  await png(web + '/favicon.png', 32, icon);
  for (const size of [192, 512]) await png(web + '/icon-' + size + '.png', size, icon);
  // PWA maskable의 안전 영역은 한 변의 80%인 원이다.
  await png(web + '/icon-maskable-512.png', 512, svg('12 12 84 84', '<rect width="108" height="108" fill="' + mint + '"/>' + kong));
  await preview();
} finally {
  await browser.close();
}

async function preview() {
  const masks = [
    ['원형', '50%'], ['둥근 사각형', '23%'], ['물방울', '50% 50% 12% 50%'], ['테마 아이콘', '50%'],
  ];
  // 실제 mipmap의 중앙 72dp를 잘라 런처 모양을 씌운다.
  const sizes = [[48, 'mdpi'], [96, 'xhdpi'], [192, 'xxxhdpi']];
  const data = (density, name) => {
    const bytes = readFileSync(res + '/mipmap-' + density + '/ic_launcher_' + name + '.png');
    return 'data:image/png;base64,' + bytes.toString('base64');
  };
  const row = ([size, density]) => {
    const foreground = data(density, 'foreground');
    const mono = data(density, 'monochrome');
    const cells = masks.map(([, radius], i) => {
      const style = `width:${size}px;height:${size}px;border-radius:${radius}`;
      return i === 3
        ? `<div class="theme" style="${style}"><i style="mask-image:url(${mono})"></i></div>`
        : `<div style="${style};background-image:url(${foreground})"></div>`;
    });
    return `<small>${size} px</small>${cells.join('')}`;
  };
  await page.setViewportSize({ width: 1040, height: 684 });
  await page.setContent(`<meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;padding:38px 44px;background:#f4faf7;color:#0e3a30;font:16px "Malgun Gothic",sans-serif}
    header{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:25px}
    h1{font-size:28px;margin:0;letter-spacing:-1px}span{font-size:15px;color:#41655b}
    main{display:grid;grid-template-columns:104px repeat(4,1fr);grid-template-rows:60px 110px 146px 226px;
      align-items:center;justify-items:center;background:white;border-radius:28px;padding:0 12px 8px}
    b{font-size:16px;color:#355e55}small{font-size:15px;color:#41655b;font-weight:600}
    div{overflow:hidden;background:${mint} center/150% no-repeat}
    .theme{background:#cce6ff}.theme i{display:block;height:100%;background:#10446e;mask:center/150% no-repeat}
  </style><header><h1>콩이의 도서관</h1><span>홈 화면 아이콘 · 크기별 미리보기</span></header>
  <main><small></small>${masks.map(([name]) => '<b>' + name + '</b>').join('')}
    ${sizes.map(row).join('')}</main>`);
  mkdirSync('docs/screenshots', { recursive: true });
  await page.screenshot({ path: 'docs/screenshots/icon-preview.png' });
}
