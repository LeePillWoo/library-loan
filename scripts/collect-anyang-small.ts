// 안양시 작은도서관 목록(수령처 후보)을 한 번 모아 config/anyang-small-libraries.json 에 저장한다.
// 출처: https://lib.anyang.go.kr/small/menu/11069/program/30039/smallLibList.do (로그인 불필요)
// 페이지 사이 3초 쉼. 자주 돌리지 말 것 (목록이 바뀌었을 때만).
import { writeFileSync } from 'node:fs';
import { seoulParts } from '../src/core/greeting.ts';
import { parseSmallLibraryList, type SmallLibrary } from '../src/sources/anyang.ts';

const BASE = 'https://lib.anyang.go.kr/small/menu/11069/program/30039/smallLibList.do';
const all: SmallLibrary[] = [];
for (let page = 1; page <= 10; page++) {
  const res = await fetch(`${BASE}?currentPageNo=${page}`, { headers: { 'User-Agent': 'Mozilla/5.0 (library-loan; low-frequency)' } });
  const items = parseSmallLibraryList(await res.text());
  console.log(`page ${page}: ${items.length}`);
  if (!items.length) break;
  all.push(...items);
  if (items.length < 10) break;
  await new Promise((r) => setTimeout(r, 3000));
}
const out = {
  _comment: '안양시 작은도서관 목록. scripts/collect-anyang-small.ts 로 수집. 상호대차는 공공도서관→작은도서관 방향만 가능(작은도서관은 수령처 전용).',
  source: BASE,
  collectedAt: seoulParts().date,
  libraries: all,
};
writeFileSync('config/anyang-small-libraries.json', JSON.stringify(out, null, 2) + '\n');
console.log(`저장: ${all.length}곳`);
