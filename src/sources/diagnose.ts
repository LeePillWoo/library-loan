// 첫 실사용 대비 진단: 로그인 후 화면(신청 팝업·내 서재·신청 결과)의 "구조"만 뽑는다.
// 값(이름·회원번호·책 제목·날짜 등)은 넣지 않는다. 폼 칸 이름, 보기 이름, 표 머리글, 응답 종류·길이만.
// 사용자가 "문제 내용 복사"로 채팅에 붙여 주면 파서를 실제 구조에 맞게 고친다.
import { looksLikePerson, maskNames } from './anyang-mypage.ts';
import { text } from './html.ts';

export interface PageShape {
  /** 어떤 요청이었나 (예: 'popup', 'loans', 'submit') */
  step: string;
  /** 경로만 (쿼리 값 없이 이름만) */
  path: string;
  status: number;
  kind: 'html' | 'json' | 'text' | 'empty';
  length: number;
  title: string | null;
  loginRequired: boolean;
  forms: { action: string | null; method: string | null; fields: { name: string; type: string }[] }[];
  selects: { name: string; options: string[] }[];
  tableHeads: string[][];
  /** <script> 안의 *.do 주소 (경로만) */
  scriptUrls: string[];
  /** alert 문구·JSON msg (가린 뒤) */
  messages: string[];
  jsonKeys: string[];
}

/** 숫자 3자리 이상·영문+숫자 섞인 번호·이메일·전화번호를 가린다 */
export function mask(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[메일]')
    .replace(/\b[A-Z]{1,4}\d{4,}\b/g, '[번호]')
    .replace(/\d[\d\s-]{2,}\d/g, (m) => m.replace(/\d/g, '#'))
    .slice(0, 80);
}

/** 사람 이름처럼 보일 수 있는 값은 아예 빼고, 짧은 고정 문구만 둔다 */
function label(s: string): string {
  return mask(text(s)).trim();
}

/** 주소 → 호스트+경로+쿼리 이름. 상대 주소(폼 action 등)는 그 화면 주소(base) 기준으로 붙인다 (의왕 화면을 안양 호스트로 보이지 않게) */
export function pathOnly(url: string, base = 'https://lib.anyang.go.kr'): string {
  try {
    const u = new URL(url, base);
    const keys = [...u.searchParams.keys()];
    return `${u.host}${u.pathname}${keys.length ? `?${keys.join('&')}` : ''}`;
  } catch {
    return '(주소 아님)';
  }
}

export function describePage(step: string, url: string, status: number, body: string): PageShape {
  const trimmed = body.trim();
  const base = /^https?:\/\//.test(url) ? url : 'https://lib.anyang.go.kr';
  const shape: PageShape = {
    step,
    path: pathOnly(url),
    status,
    kind: !trimmed ? 'empty' : /^[[{]/.test(trimmed) ? 'json' : /<[a-z!]/i.test(trimmed) ? 'html' : 'text',
    length: body.length,
    title: null,
    loginRequired: /로그인\s*후\s*이용/.test(body),
    forms: [],
    selects: [],
    tableHeads: [],
    scriptUrls: [],
    messages: [],
    jsonKeys: [],
  };
  if (shape.kind === 'json') {
    try {
      const j = JSON.parse(trimmed) as unknown;
      const obj = Array.isArray(j) ? (j[0] as Record<string, unknown>) : (j as Record<string, unknown>);
      if (obj && typeof obj === 'object') {
        shape.jsonKeys = Object.keys(obj).slice(0, 30);
        for (const k of ['msg', 'message', 'resultMsg', 'result']) {
          const v = obj[k];
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') shape.messages.push(`${k}: ${mask(String(v))}`);
        }
      }
    } catch {
      shape.kind = 'text';
    }
    return shape;
  }
  if (shape.kind !== 'html') {
    shape.messages.push(mask(trimmed.slice(0, 80)));
    return shape;
  }
  shape.title = body.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim().slice(0, 60) ?? null;
  for (const f of body.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const attrs = f[1]!;
    const fields = [...f[2]!.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)]
      .map((m) => ({ name: m[2]!.match(/\bname=["']?([^"'\s>]+)/i)?.[1] ?? '', type: m[1]!.toLowerCase() === 'input' ? (m[2]!.match(/\btype=["']?([^"'\s>]+)/i)?.[1] ?? 'text') : m[1]!.toLowerCase() }))
      .filter((x) => x.name);
    shape.forms.push({
      action: attrs.match(/\baction=["']([^"']*)["']/i)?.[1] ? pathOnly(attrs.match(/\baction=["']([^"']*)["']/i)![1]!, base) : null,
      method: attrs.match(/\bmethod=["']?(\w+)/i)?.[1]?.toLowerCase() ?? null,
      fields: fields.slice(0, 40),
    });
  }
  for (const s of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const name = s[1]!.match(/\bname=["']?([^"'\s>]+)/i)?.[1] ?? '(이름 없음)';
    const opts = [...s[2]!.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((o) => ({ value: o[1]!.match(/\bvalue=["']([^"']*)["']/i)?.[1] ?? '', label: label(o[2]!) }));
    // 가족회원처럼 사람 이름이 보기인 칸은 '가족회원 n' 으로 (도서관 이름은 그대로)
    const personal = /user|member|family|mem_?no/i.test(name) || opts.some((o) => o.value && looksLikePerson(o.label));
    let n = 0;
    shape.selects.push({
      name,
      options: opts.map((o) => (personal && o.value ? `가족회원 ${++n}` : `${o.value ? `${mask(o.value)}=` : ''}${o.label}`)).slice(0, 60),
    });
  }
  for (const t of body.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const heads = [...t[0].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((h) => label(h[1]!)).filter(Boolean);
    if (heads.length) shape.tableHeads.push(heads.slice(0, 20));
  }
  if (!shape.tableHeads.length) {
    // 표 대신 목록(dl/dt)일 수 있다
    const dts = [...new Set([...body.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/gi)].map((d) => label(d[1]!)).filter(Boolean))];
    if (dts.length) shape.tableHeads.push(dts.slice(0, 20));
  }
  const scripts = [...body.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!).join('\n');
  shape.scriptUrls = [...new Set([...scripts.matchAll(/["']([^"'\s]*\.do)\b/g)].map((m) => pathOnly(m[1]!, base)))].slice(0, 20);
  shape.messages = [...body.matchAll(/alert\(\s*["']([^"']{1,120})["']\s*\)/g)].map((m) => mask(maskNames(m[1]!))).slice(0, 10);
  return shape;
}

/** 복사할 글 (채팅에 붙이기 좋게) */
export function diagnosticText(info: { appVersion: string | null; when: string; problem: string; pages: PageShape[] }): string {
  return [
    '[도서관 상호대차 문제 내용]',
    `앱 ${info.appVersion ?? '웹'} · ${info.when}`,
    `문제: ${mask(info.problem)}`,
    '(아래는 화면 구조만 담았어요. 이름·회원번호·책 제목 같은 값은 없어요)',
    JSON.stringify(info.pages, null, 1),
  ].join('\n');
}
