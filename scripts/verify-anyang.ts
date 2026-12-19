// 1차 검증: 로그인 없이 안양시 도서관 검색 결과·소장정보를 서버 코드로 읽을 수 있는지 확인.
// 요청은 3번만, 사이에 5초씩 쉰다. 결과는 docs/VERIFY.md 에 사람이 옮겨 적는다.
// 사용: npm run verify:anyang [ISBN]   (Workers 에서도 같은 fetch 코드로 비교 가능)
import { anyangSearchUrl } from '../src/core/urls.ts';

const isbn = process.argv[2] ?? '9788936434120';
const UA = 'Mozilla/5.0 (library-loan verify; low-frequency)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

// 1) 검색 결과 페이지 (ISBN)
const url = anyangSearchUrl(isbn);
let t = Date.now();
const res = await fetch(url, { headers: { 'User-Agent': UA } });
const html = await res.text();
const total = html.match(/id="totalCnt">\s*(\d+)/)?.[1];
const speciesKey = html.match(/fnCollectionInfo\('\d+',\s*'([^']+)',\s*'(\w+)'\)/);
console.log(`1. 검색 ${res.status} ${html.length}B ${Date.now() - t}ms  결과 ${total ?? '?'}건  ${url}`);

// 2) 한글 검색어 (GET) — 0건이면 서버가 한글을 깨서 받는 것
await sleep(5000);
const kw = '소년이 온다';
const res2 = await fetch(anyangSearchUrl(kw), { headers: { 'User-Agent': UA } });
const total2 = (await res2.text()).match(/id="totalCnt">\s*(\d+)/)?.[1];
console.log(`2. 한글 검색 "${kw}" ${res2.status} 결과 ${total2 ?? '?'}건`);

// 3) 소장정보 (도서관별 실시간 대출상태)
if (speciesKey) {
  await sleep(5000);
  t = Date.now();
  const res3 = await fetch('https://lib.anyang.go.kr/search/include/collectionBookList.do', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Referer: url },
    body: new URLSearchParams({ speciesKey: speciesKey[1]!, pubFormCode: speciesKey[2]! }),
  });
  const body = await res3.text();
  const rows = [...text(body).matchAll(/([가-힣]+도서관) (대출가능|대출중|대출불가)/g)];
  const summary = new Map<string, string[]>();
  for (const [, lib, st] of rows) summary.set(lib!, [...(summary.get(lib!) ?? []), st!]);
  console.log(`3. 소장정보 ${res3.status} ${body.length}B ${Date.now() - t}ms  권수 ${rows.length}  상호대차 버튼 ${(body.match(/fnLibraryOneApplyPop/g) ?? []).length}개`);
  for (const [lib, sts] of summary) console.log(`   ${lib}: ${sts.join(', ')}`);
}
