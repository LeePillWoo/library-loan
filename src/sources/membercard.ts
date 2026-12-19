// 회원증 번호 읽기 (순수 함수). 안양·의왕 홈페이지에는 웹 '모바일 회원증' 화면이 없다(2026-12 조사, docs/VERIFY.md).
// 두 도서관의 모바일 회원증은 리브로피아 앱에서 이름+회원번호로 인증해 내려받는 고정 회원증이라, 바코드 값은 회원번호로 본다.
// 로그인 뒤 '나의정보'(myInfo.do) 화면에서 회원번호 칸을 찾는다. 실제 화면 구조는 아직 모름 → 머리글 이름으로 일반적으로 읽고,
// 디버그 기록에는 구조(칸 이름, 값의 모양: 숫자→9·영문→A·한글→가)만 남긴다. 값 자체는 어디에도 남기지 않는다.
import { canEncode } from '../core/barcode.ts';
import { text } from './html.ts';

/** 회원증 번호로 볼 칸 이름 (앞에 있을수록 먼저) */
const NUMBER_LABELS: RegExp[] = [/회원증\s*번호/, /대출\s*(?:증|카드)\s*번호/, /이용\s*(?:증|카드)\s*번호/, /회원\s*번호/, /이용자\s*번호/, /대출\s*번호/, /카드\s*번호/, /바코드/];
const NOT_NUMBER = /전화|휴대|핸드폰|연락|우편|주소|생년|메일|비밀|아이디|가입/;

export interface MemberCard {
  /** 바코드에 넣을 값. 못 찾으면 null */
  number: string | null;
  /** 찾은 곳 (진단용 이름, 값 없음) */
  source: string | null;
}

export interface LabeledValue {
  label: string;
  value: string;
}

const clean = (html: string) => text(html).replace(/\s+/g, ' ').trim();

/** 표(th/td)·정의 목록(dt/dd)·'이름 : 값' 줄에서 칸 이름과 값 쌍을 모은다 */
export function labeledValues(html: string): LabeledValue[] {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  const out: LabeledValue[] = [];
  for (const m of body.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) out.push({ label: clean(m[1]!), value: clean(m[2]!) });
  for (const m of body.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) out.push({ label: clean(m[1]!), value: clean(m[2]!) });
  // <li><strong>회원번호</strong> : 123</li>, <span class="tit">회원번호</span><span>123</span> 같은 짧은 줄
  for (const m of body.matchAll(/<(?:li|p|div)[^>]*>\s*<(?:strong|span|em|b|label)[^>]*>([^<]{2,16})<\/(?:strong|span|em|b|label)>\s*:?\s*(?:<span[^>]*>)?([^<]{1,40})/gi)) {
    out.push({ label: clean(m[1]!).replace(/\s*:$/, ''), value: clean(m[2]!).replace(/^:\s*/, '') });
  }
  return out.filter((x) => x.label && x.label.length <= 20);
}

/** 값이 회원증 번호처럼 생겼는지: 영문·숫자·하이픈 4~24자, 숫자 포함 */
export function cardLike(v: string): string | null {
  const s = v.replace(/\s+/g, '');
  return /^[A-Za-z0-9-]{4,24}$/.test(s) && /\d/.test(s) ? s : null;
}

/** 화면에 바코드를 그리는 흔적 (JsBarcode·data-barcode·barcode 이미지 주소) */
function barcodeHints(html: string): Array<{ where: string; value: string }> {
  const out: Array<{ where: string; value: string }> = [];
  for (const m of html.matchAll(/JsBarcode\(\s*[^,]+,\s*['"]([^'"]+)['"]/g)) out.push({ where: '바코드 스크립트', value: m[1]! });
  for (const m of html.matchAll(/data-barcode\s*=\s*["']([^"']+)["']/gi)) out.push({ where: 'data-barcode', value: m[1]! });
  for (const m of html.matchAll(/<img[^>]+src=["']([^"']*barcode[^"']*)["']/gi)) {
    const q = /[?&](?:data|code|value|text|barcode|no)=([^&"']+)/i.exec(m[1]!.replace(/&amp;/g, '&'));
    if (q) out.push({ where: '바코드 이미지 주소', value: decodeURIComponent(q[1]!) });
  }
  return out;
}

/** 나의정보 화면에서 회원증 번호를 찾는다 */
export function parseMemberCard(html: string): MemberCard {
  for (const h of barcodeHints(html)) {
    const n = cardLike(h.value);
    if (n) return { number: n, source: h.where };
  }
  const pairs = labeledValues(html).filter((p) => !NOT_NUMBER.test(p.label));
  for (const re of NUMBER_LABELS) {
    for (const p of pairs) {
      if (!re.test(p.label)) continue;
      const n = cardLike(p.value);
      if (n) return { number: n, source: `'${p.label}' 칸` };
    }
  }
  // 표가 아니라 글줄에 '회원번호 : 1234' 로 있는 경우
  const t = text(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
  for (const re of NUMBER_LABELS) {
    const m = new RegExp(`${re.source}\\s*[:：]?\\s*([A-Za-z0-9-]{4,24})`).exec(t);
    const n = m && cardLike(m[1]!);
    if (n) return { number: n, source: `글줄 '${re.source.replace(/\\s\*|\(\?:|\)|\|/g, '').slice(0, 12)}'` };
  }
  return { number: null, source: null };
}

/** 값의 모양만 (숫자→9, 영문 대문자→A, 소문자→a, 한글→가). 길이와 형식은 보이고 값은 안 보인다 */
export function valueShape(v: string): string {
  const s = v.trim();
  if (!s) return '(빈 값)';
  const shape = s.replace(/[0-9]/g, '9').replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/[가-힣]/g, '가');
  return `${s.length}자 ${shape.length > 28 ? `${shape.slice(0, 28)}…` : shape}`;
}

/** 디버그용 구조 (값 없음): 칸 이름과 값 모양, 바코드 흔적, 회원증·카드 관련 링크 경로, 고른 칸 */
export function memberCardStructure(html: string, site: string): string {
  const lines: string[] = [`[회원증 구조 ${site} 나의정보]`];
  const pairs = labeledValues(html);
  lines.push(pairs.length ? `칸: ${pairs.slice(0, 24).map((p) => `${p.label.replace(/\d/g, '9')}=${valueShape(p.value)}`).join(' | ')}` : '칸: 못 찾음 (th/td·dt/dd 없음)');
  const hints = barcodeHints(html);
  if (hints.length) lines.push(`바코드 흔적: ${hints.map((h) => `${h.where} ${valueShape(h.value)}`).join(' | ')}`);
  const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]!.split('?')[0]!).filter((s) => /barcode|qr/i.test(s));
  if (scripts.length) lines.push(`바코드·QR 스크립트: ${[...new Set(scripts)].join(', ')}`);
  if (/<canvas|qrcode|QRCode\(/i.test(html)) lines.push('QR·캔버스 흔적 있음');
  const links = [...html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ href: m[1]!.split('?')[0]!, label: clean(m[2]!) }))
    .filter((l) => /회원증|card|mobile|barcode/i.test(`${l.href} ${l.label}`));
  if (links.length) lines.push(`회원증 관련 링크: ${[...new Map(links.map((l) => [l.href, l])).values()].slice(0, 8).map((l) => `${l.label.slice(0, 16)}(${l.href})`).join(' | ')}`);
  const found = parseMemberCard(html);
  lines.push(found.number ? `고른 값: ${found.source}, ${valueShape(found.number)}, CODE39 가능: ${canEncode(found.number, 'code39') ? '예' : '아니오'}` : '고른 값: 없음 (회원번호 칸을 못 찾음)');
  return lines.join('\n');
}

/** 화면에 보일 번호: 4자리씩 띄움 (읽어 주기 쉬움) */
export function groupNumber(n: string): string {
  return n.length <= 6 ? n : n.replace(/(.{4})(?=.)/g, '$1 ');
}
