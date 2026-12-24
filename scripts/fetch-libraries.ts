// 정보나루 libSrch 로 안양시·의왕시 도서관 코드·주소·전화·운영시간을 받아 config/libraries.json 에 채운다.
// 사람이 고친 값(temporaryClosure, closedDays, pickup)은 건드리지 않는다.
// 사용: .env 에 DATA4LIBRARY_AUTH_KEY 넣고 `npm run fetch:libraries` (--dry 면 파일 안 씀)
import { readFileSync, writeFileSync } from 'node:fs';
import { seoulParts } from '../src/core/greeting.ts';
import { DATA4LIBRARY_BASE } from '../src/sources/index.ts';
import type { Library } from '../src/core/types.ts';

const key = process.env.DATA4LIBRARY_AUTH_KEY;
if (!key) {
  console.error('DATA4LIBRARY_AUTH_KEY 가 없습니다. README 의 키 발급 방법 참고.');
  process.exit(1);
}
const dry = process.argv.includes('--dry');

interface D4lLib {
  libCode: string;
  libName: string;
  address: string;
  tel: string;
  operatingTime: string;
  closed: string;
  homepage: string;
}

async function fetchRegion(): Promise<D4lLib[]> {
  const out: D4lLib[] = [];
  for (let page = 1; page <= 20; page++) {
    // region=31 경기도. 시 단위 코드(dtl_region)는 확실치 않아 주소로 거른다.
    const params = new URLSearchParams({ authKey: key!, region: '31', pageNo: String(page), pageSize: '200', format: 'json' });
    const res = await fetch(`${DATA4LIBRARY_BASE}/libSrch?${params}`);
    const json = (await res.json()) as { response: { libs?: Array<{ lib: D4lLib }>; numFound?: number; error?: string } };
    if (json.response.error) throw new Error(json.response.error);
    const libs = (json.response.libs ?? []).map((l) => l.lib);
    out.push(...libs);
    if (libs.length < 200) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return out.filter((l) => /안양시|의왕시/.test(l.address));
}

const norm = (s: string) => s.replace(/\s+/g, '').replace(/^(안양시립|안양시|의왕시립|의왕시|의왕)/, '');

const path = 'config/libraries.json';
const file = JSON.parse(readFileSync(path, 'utf8')) as { libraries: Library[]; updatedAt: string };
const remote = await fetchRegion();
console.log(`정보나루: 안양·의왕 도서관 ${remote.length}곳`);

const used = new Set<string>();
for (const lib of file.libraries) {
  const hit = remote.find((r) => norm(r.libName) === norm(lib.name)) ?? remote.find((r) => norm(r.libName).includes(norm(lib.name).replace(/도서관$/, '')));
  if (!hit) {
    console.log(`  못 찾음: ${lib.name}`);
    continue;
  }
  used.add(hit.libCode);
  Object.assign(lib, {
    libCode: hit.libCode,
    address: hit.address || lib.address,
    tel: hit.tel || lib.tel,
    hours: hit.operatingTime || lib.hours,
    closedText: hit.closed || null,
  });
  console.log(`  ${lib.name} ← ${hit.libName} (${hit.libCode})`);
}
const extra = remote.filter((r) => !used.has(r.libCode));
if (extra.length) {
  console.log('\n설정에 없는 도서관 (필요하면 libraries.json 에 직접 추가):');
  for (const r of extra) console.log(`  ${r.libCode}  ${r.libName}  ${r.address}`);
}
file.updatedAt = seoulParts().date;
if (!dry) {
  writeFileSync(path, JSON.stringify(file, null, 2) + '\n');
  console.log(`\n${path} 갱신`);
}
