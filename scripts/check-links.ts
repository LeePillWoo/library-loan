// 앱에 나오는 도서관 홈페이지 링크를 실제로 한 번씩 열어 본다 (도서관 사이트 부담을 줄이려 주소별 1번, 1초 간격)
// npx tsx scripts/check-links.ts
import { LIBRARIES } from '../src/core/libraries.ts';
import { LINKS, anyangSearchUrl } from '../src/core/urls.ts';

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const BAD = /경로가 올바르지|잘못된 접근|비정상적인 접근|존재하지 않는|404 Not Found/;

const urls = new Map<string, string>();
// anyangSearch 는 검색어를 붙여 쓰는 바탕 주소라 뺀다. 내 서재 주소는 로그인 전엔 '로그인 후 이용' 안내가 정상
for (const [k, v] of Object.entries(LINKS)) if (k !== 'anyangSearch') urls.set(v as string, `links.${k}`);
urls.set(anyangSearchUrl('9788936434120'), '안양 소장정보(ISBN 검색)');
// 작은도서관(40여 곳)까지 보려면 ALL=1
for (const l of LIBRARIES.filter((x) => process.env.ALL || x.kind !== 'small')) {
  const u = l.sources?.[0];
  if (u && !urls.has(u)) urls.set(u, `${l.name} 홈페이지`);
}

let bad = 0;
for (const [url, label] of urls) {
  await new Promise((r) => setTimeout(r, 1000));
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
    const body = await res.text();
    const loginGate = /mypage/.test(url) && /로그인\s*후\s*이용/.test(body);
    const problem = loginGate ? '' : !url.startsWith('https://') ? 'https 아님' : res.status >= 400 ? `HTTP ${res.status}` : BAD.test(body) ? body.match(BAD)![0] : body.length < 500 ? `너무 짧음(${body.length})` : '';
    if (problem) bad++;
    console.log(`${problem ? 'X' : 'O'} ${label}: ${problem || loginGate ? '로그인 필요(정상)' : `${res.status} ${body.length}B`}  ${url}`);
  } catch (e) {
    bad++;
    console.log(`X ${label}: ${(e as Error).message}  ${url}`);
  }
}
console.log(bad ? `문제 ${bad}개` : '모두 정상');
process.exit(bad ? 1 : 0);
