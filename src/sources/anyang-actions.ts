// 내 서재 화면의 반납연기·상호대차 취소·예약 취소. 순수 함수 — 화면 HTML 을 읽어 "보낼 요청"만 만든다(보내지 않음).
// 실제 화면·스크립트를 본 적이 없다. 알려진 것은 스크립트가 보내는 파일 이름뿐(returnDelayProc.do 등)이라
// ① 줄마다 버튼의 onclick / href="javascript:" 호출 ② 그 함수 본문에서 주소·보내는 값의 출처를 일반적으로 읽는다.
// 값 하나라도 확실히 못 채우면 ok:false → 앱은 홈페이지 화면을 앱 안 브라우저로 연다.
// 화면이 다르면 tests/fixtures/actions-*.html (가짜 이름·번호)을 실제 구조로 바꾸고 테스트부터 고친다.
import { flatTitle, sameTitle } from '../core/same-book.ts';
import { text } from './html.ts';
import { ANYANG_HOST, TITLE, alerts, isLoginRequired, maskNames, parseRows, pick, type ApplyResult } from './anyang-mypage.ts';

export type ActionKind = 'renew' | 'cancelInterloan' | 'cancelReservation' | 'cancelUnmanned';

/** 스크립트가 보내는 곳 (경로는 화면 스크립트에서 읽는다. 여기엔 파일 이름만) */
export const ACTION_FILES: Record<ActionKind, string> = {
  renew: 'returnDelayProc.do',
  cancelInterloan: 'mutualLoanCancelProc.do',
  cancelReservation: 'reservationCancelProc.do',
  /** 의왕 무인예약 취소 (실제 이름 모름. 아래 ACTION_FILE_RE 로 비슷한 이름도 본다) */
  cancelUnmanned: 'unmannedCancelProc.do',
};

/**
 * 같은 동작으로 보는 주소 글자. 안양과 의왕은 같은 솔루션이라 이름이 같을 것으로 보지만,
 * 의왕 로그인 뒤 화면은 아직 못 봤으므로 흔한 변형까지 받는다(앞에 다른 낱말이 붙으면 다른 동작: unmannedReservationCancel ≠ reservationCancel).
 */
const ACTION_FILE_RE: Record<ActionKind, RegExp> = {
  renew: /(?:^|\/)(?:returnDelay|loanDelay|loanExtend|returnExtend)\w*Proc\.do/i,
  cancelInterloan: /(?:^|\/)mutualLoanCancelProc\.do/i,
  cancelReservation: /(?:^|\/)(?:loanReservation|reservation)Cancel\w*Proc\.do/i,
  cancelUnmanned: /(?:^|\/)unmanned\w*Cancel\w*\.do|(?:^|\/)\w*Cancel\w*Unmanned\w*\.do/i,
};
const isActionFile = (kind: ActionKind, s: string | null | undefined) => !!s && ACTION_FILE_RE[kind].test(s);

export const ACTION_NAMES: Record<ActionKind, string> = {
  renew: '반납연기',
  cancelInterloan: '상호대차 취소',
  cancelReservation: '예약 취소',
  cancelUnmanned: '무인예약 취소',
};

// ---------- 작은 JS 읽기 도구 (문자열 안의 괄호·쉼표는 건너뛴다) ----------

/** 따옴표 시작 위치 → 닫는 따옴표 위치 */
function skipString(src: string, i: number): number {
  const q = src[i];
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === q) return j;
  }
  return src.length - 1;
}

/** 주석 지우기 (문자열 속 "https://" 는 그대로) */
function stripComments(src: string): string {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === '`') {
      const j = skipString(src, i);
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
    } else out += c;
  }
  return out;
}

/** i 부터 식 하나 (최상위 , ; ) } 또는 + 로 이어지지 않는 줄바꿈에서 끝) */
function readExpr(src: string, i: number): { expr: string; end: number } {
  let depth = 0;
  let j = i;
  for (; j < src.length; j++) {
    const c = src[j]!;
    if (c === '"' || c === "'" || c === '`') {
      j = skipString(src, j);
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (c === ',' || c === ';')) break;
    else if (depth === 0 && c === '\n') {
      const before = src.slice(i, j).trimEnd();
      const after = src.slice(j).trimStart();
      if (before && !before.endsWith('+') && !after.startsWith('+') && !after.startsWith('.')) break;
    }
  }
  return { expr: src.slice(i, j).trim(), end: j };
}

/** 최상위에서 sep 로 나누기 */
function splitTop(src: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let last = 0;
  for (let j = 0; j < src.length; j++) {
    const c = src[j]!;
    if (c === '"' || c === "'" || c === '`') j = skipString(src, j);
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && c === sep) {
      out.push(src.slice(last, j));
      last = j + 1;
    }
  }
  out.push(src.slice(last));
  return out.map((s) => s.trim());
}

/** 문자열 글자들과 시작 위치 (따옴표 짝을 처음부터 맞춰 가며) */
function stringLiterals(src: string): Array<{ index: number; value: string }> {
  const out: Array<{ index: number; value: string }> = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      const j = skipString(src, i);
      out.push({ index: i, value: src.slice(i + 1, j) });
      i = j;
    }
  }
  return out;
}

/** 여는 괄호 위치 → 닫는 괄호 위치 */
function matchParen(src: string, i: number): number {
  const open = src[i]!;
  const close = open === '(' ? ')' : open === '{' ? '}' : ']';
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j]!;
    if (c === '"' || c === "'" || c === '`') j = skipString(src, j);
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return j;
  }
  return src.length;
}

const unescapeJs = (s: string) => s.replace(/\\n/g, '\n').replace(/\\t/g, ' ').replace(/\\(.)/g, '$1');

/** 문자열·숫자 글자 그대로면 값, 아니면 null */
function literalOf(expr: string): string | null {
  const e = expr.trim();
  if (/^["'`]/.test(e) && skipString(e, 0) === e.length - 1 && !(e[0] === '`' && e.includes('${'))) return unescapeJs(e.slice(1, -1));
  if (/^-?\d+(\.\d+)?$/.test(e)) return e;
  return null;
}

const decodeEntities = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? decodeEntities(m[1] ?? m[2] ?? '') : null;
};

// ---------- 1. 줄마다 버튼 ----------

export interface RowCall {
  /** 버튼 글자 */
  label: string;
  fn: string;
  /** 인자 (문자열·숫자는 값, 그 밖은 식 글자 그대로) */
  args: string[];
  /** 인자가 글자 그대로의 값인지 (this·변수면 false) */
  literal: boolean[];
}

export interface RowActions {
  /** parseRows 순서 */
  index: number;
  title: string;
  calls: RowCall[];
}

const NOT_ACTION = /^(?:void|confirm|alert|return|if|event\.preventDefault|history\.\w+|window\.close|self\.close|location\.\w+)$/;

/** onclick / href="javascript:" 글 → 호출 (confirm·return false 같은 것은 건너뜀) */
export function parseCall(js: string): Omit<RowCall, 'label'> | null {
  const src = js.replace(/^\s*javascript\s*:/i, '');
  for (const stmt of splitTop(src, ';')) {
    const m = stmt.match(/^(?:return\s+)?([A-Za-z_$][\w$.]*)\s*\(/);
    if (!m || NOT_ACTION.test(m[1]!)) continue;
    const open = stmt.indexOf('(', m[0].length - 1);
    const inner = stmt.slice(open + 1, matchParen(stmt, open));
    const raw = inner.trim() ? splitTop(inner, ',') : [];
    const vals = raw.map(literalOf);
    return { fn: m[1]!.split('.').pop()!, args: raw.map((r, i) => vals[i] ?? r), literal: vals.map((v) => v !== null) };
  }
  return null;
}

const TAG = /<(a|button|input|span|img|div|em|strong)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;

function callsIn(html: string): RowCall[] {
  const out: RowCall[] = [];
  for (const m of html.matchAll(TAG)) {
    const tag = m[2]!;
    const onclick = attr(tag, 'onclick');
    const href = attr(tag, 'href');
    const js = onclick && parseCall(onclick) ? onclick : href && /^\s*javascript:/i.test(href) ? href : null;
    if (!js) continue;
    const call = parseCall(js);
    if (!call) continue;
    const name = m[1]!.toLowerCase();
    let label = '';
    if (name === 'input' || name === 'img') label = attr(tag, 'value') ?? attr(tag, 'alt') ?? '';
    else {
      const rest = html.slice(m.index! + m[0].length);
      const end = rest.search(new RegExp(`</${name}\\s*>`, 'i'));
      const inner = end < 0 ? '' : rest.slice(0, end);
      label = text(inner) || attr(inner, 'alt') || '';
    }
    out.push({ label: label || attr(tag, 'title') || '', ...call });
  }
  return out;
}

/** 줄(표의 tr 또는 목록 li)마다 제목과 버튼 호출들. 줄 나누기는 parseRows 와 같다 */
export function rowActions(html: string): RowActions[] {
  return parseRows(html).map((r, index) => ({ index, title: pick(r, TITLE) ?? '', calls: callsIn(r._html) }));
}

// ---------- 2. 스크립트 함수 ----------

/** 보내는 값 하나의 출처 */
export type ValueSource =
  | { kind: 'arg'; index: number; name: string }
  | { kind: 'field'; name: string }
  | { kind: 'literal'; value: string }
  | { kind: 'unknown'; expr: string };

export interface ScriptAction {
  kind: ActionKind;
  fn: string;
  params: string[];
  /** 절대 주소 (화면 주소 기준으로 푼 것. 도서관 밖 주소일 수도 있음 → buildAction 이 거른다) */
  url: string;
  method: 'POST' | 'GET';
  /** 보내는 방법: $.ajax/$.post · form.submit · location.href */
  via: 'ajax' | 'form' | 'location';
  fields: Array<{ name: string; source: ValueSource }>;
  /** confirm("…") 문구 (사람 이름·긴 번호는 가림) */
  confirmText: string | null;
}

interface FnDef {
  name: string;
  params: string[];
  body: string;
}

function functionDefs(script: string): FnDef[] {
  const out: FnDef[] = [];
  const re = /(?:function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|([A-Za-z_$][\w$.]*)\s*=\s*function\s*\(([^)]*)\))\s*\{/g;
  for (const m of script.matchAll(re)) {
    const open = m.index! + m[0].length - 1;
    const body = script.slice(open + 1, matchParen(script, open));
    const name = (m[1] ?? m[3]!).split('.').pop()!;
    const params = (m[2] ?? m[4] ?? '').split(',').map((p) => p.trim()).filter(Boolean);
    out.push({ name, params, body });
  }
  return out;
}

const inlineScripts = (html: string) =>
  stripComments([...html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n'));

/** 화면 속 폼: 이름·id·action·method·칸들 */
interface PageForm {
  name: string | null;
  id: string | null;
  action: string | null;
  method: string | null;
  inputs: Array<{ name: string; id: string | null; value: string }>;
}

function pageForms(html: string): PageForm[] {
  return [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => {
    const inputs: PageForm['inputs'] = [];
    for (const t of m[2]!.matchAll(/<(input|select|textarea)\b([^>]*)>([\s\S]*?<\/select>)?/gi)) {
      const tag = t[2]!;
      const name = attr(tag, 'name');
      if (!name) continue;
      const kind = t[1]!.toLowerCase();
      const type = (attr(tag, 'type') ?? 'text').toLowerCase();
      if (kind === 'input' && ['button', 'submit', 'image', 'file', 'reset'].includes(type)) continue;
      if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/i.test(tag)) continue;
      let value = attr(tag, 'value') ?? '';
      if (kind === 'select') value = selectValue(t[3] ?? '') ?? '';
      if (kind === 'textarea') value = text(m[2]!.slice(t.index! + t[0].length).split(/<\/textarea>/i)[0] ?? '');
      inputs.push({ name, id: attr(tag, 'id'), value });
    }
    return { name: attr(m[1]!, 'name'), id: attr(m[1]!, 'id'), action: attr(m[1]!, 'action'), method: attr(m[1]!, 'method'), inputs };
  });
}

function selectValue(inner: string): string | null {
  const opts = [...inner.matchAll(/<option\b([^>]*)>([\s\S]*?)(?=<option|<\/select>|$)/gi)].map((o) => ({ value: attr(o[1]!, 'value') ?? text(o[2]!), selected: /\bselected\b/i.test(o[1]!) }));
  return (opts.find((o) => o.selected) ?? opts[0])?.value ?? null;
}

/** 화면에서 id 또는 name 으로 칸 값 (없으면 null) */
export function fieldValue(html: string, key: string): string | null {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<(input|select|textarea)\\b((?:[^>"']|"[^"]*"|'[^']*')*\\b(?:id|name)\\s*=\\s*["']${esc}["'](?:[^>"']|"[^"]*"|'[^']*')*)>`, 'i');
  const m = html.match(re);
  if (!m) return null;
  const kind = m[1]!.toLowerCase();
  const rest = html.slice(m.index! + m[0].length);
  if (kind === 'select') return selectValue(rest.split(/<\/select>/i)[0] ?? '');
  if (kind === 'textarea') return text(rest.split(/<\/textarea>/i)[0] ?? '');
  return attr(m[2]!, 'value') ?? '';
}

const SEL = String.raw`\$\(\s*["'](?:#([\w-]+)|(?:input|select|textarea)?\[name\s*=\s*['"]?([\w-]+)['"]?\])(?:\s+option:selected)?["']\s*\)`;

interface Ctx {
  params: string[];
  locals: Map<string, string>;
  /** 폼 별칭 (var f = document.frm) */
  formAliases: Set<string>;
}

/** 식 → 값의 출처 */
function resolve(expr: string, ctx: Ctx, depth = 0): ValueSource {
  let e = expr.trim();
  if (depth > 6) return { kind: 'unknown', expr: e };
  // 감싼 것 벗기기
  for (;;) {
    const w = e.match(/^(?:encodeURIComponent|encodeURI|escape|String|\$\.trim)\s*\(([\s\S]*)\)$/);
    if (w && matchParen(e, e.indexOf('(')) === e.length - 1) {
      e = w[1]!.trim();
      continue;
    }
    if (e.startsWith('(') && matchParen(e, 0) === e.length - 1) {
      e = e.slice(1, -1).trim();
      continue;
    }
    const t = e.match(/^([\s\S]+?)\.(?:trim|toString)\(\s*\)$/);
    if (t) {
      e = t[1]!.trim();
      continue;
    }
    break;
  }
  const lit = literalOf(e);
  if (lit !== null) return { kind: 'literal', value: lit };
  const parts = splitTop(e, '+');
  if (parts.length > 1) {
    const rs = parts.map((p) => resolve(p, ctx, depth + 1));
    if (rs.every((r) => r.kind === 'literal')) return { kind: 'literal', value: rs.map((r) => (r as { value: string }).value).join('') };
    const nonEmpty = rs.filter((r) => !(r.kind === 'literal' && r.value === ''));
    if (nonEmpty.length === 1) return nonEmpty[0]!;
    return { kind: 'unknown', expr: e };
  }
  if (/^[A-Za-z_$][\w$]*$/.test(e)) {
    const i = ctx.params.indexOf(e);
    if (i >= 0) return { kind: 'arg', index: i, name: e };
    const local = ctx.locals.get(e);
    if (local !== undefined) return resolve(local, ctx, depth + 1);
    return { kind: 'unknown', expr: e };
  }
  let m = e.match(new RegExp(`^${SEL}\\.val\\(\\s*\\)$`));
  if (m) return { kind: 'field', name: m[1] ?? m[2]! };
  m = e.match(/^document\.getElementById\(\s*["']([\w-]+)["']\s*\)\.value$/);
  if (m) return { kind: 'field', name: m[1]! };
  m = e.match(/^(?:document\.)?([\w$]+)\.([\w-]+)\.value$/);
  if (m && (e.startsWith('document.') || ctx.formAliases.has(m[1]!))) return { kind: 'field', name: m[2]! };
  return { kind: 'unknown', expr: e };
}

/** "a=" + x + "&b=" + y (앞에 "주소?" 가 붙어도 됨) → 주소와 칸들 */
function parseQueryConcat(expr: string, ctx: Ctx): { base: string | null; fields: ScriptAction['fields'] } {
  const parts = splitTop(expr, '+');
  const sources: ValueSource[] = [];
  let template = '';
  for (const p of parts) {
    const lit = literalOf(p);
    if (lit !== null) template += lit;
    else {
      sources.push(resolve(p, ctx));
      template += `\u0000${sources.length - 1}\u0000`;
    }
  }
  let base: string | null = null;
  let query = template;
  if (/\.do\b/.test(template.split('?')[0]!) || template.includes('?')) {
    const q = template.indexOf('?');
    base = q < 0 ? template : template.slice(0, q);
    query = q < 0 ? '' : template.slice(q + 1);
  }
  const fields: ScriptAction['fields'] = [];
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = eq < 0 ? pair : pair.slice(0, eq);
    const val = eq < 0 ? '' : pair.slice(eq + 1);
    if (key.includes('\u0000')) {
      fields.push({ name: '(이름 모름)', source: { kind: 'unknown', expr } });
      continue;
    }
    const whole = val.match(/^\u0000(\d+)\u0000$/);
    let source: ValueSource;
    if (whole) source = sources[Number(whole[1])]!;
    else if (!val.includes('\u0000')) source = { kind: 'literal', value: safeDecode(val) };
    else source = { kind: 'unknown', expr: val };
    fields.push({ name: safeDecode(key), source });
  }
  if (base?.includes('\u0000')) base = null;
  return { base, fields };
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};

/** { a: x, "b": $("#c").val() } → 칸들 */
function parseObject(expr: string, ctx: Ctx): ScriptAction['fields'] {
  const inner = expr.trim().slice(1, -1);
  const out: ScriptAction['fields'] = [];
  for (const entry of splitTop(inner, ',')) {
    if (!entry) continue;
    const m = entry.match(/^["']?([\w$-]+)["']?\s*:\s*([\s\S]*)$/);
    if (!m) out.push({ name: '(이름 모름)', source: { kind: 'unknown', expr: entry } });
    else out.push({ name: m[1]!, source: resolve(m[2]!, ctx) });
  }
  return out;
}

/** 본문이 보내는(submit·serialize) 폼 이름/id */
function formRefs(body: string, aliases: Map<string, string>): { serialize: string | null; submit: string | null } {
  const ref = (verb: string): string | null => {
    const res = [
      new RegExp(`\\$\\(\\s*["']#([\\w-]+)["']\\s*\\)\\s*\\.${verb}\\(`),
      new RegExp(`\\$\\(\\s*["']form\\[name\\s*=\\s*['"]?([\\w-]+)['"]?\\]["']\\s*\\)\\s*\\.${verb}\\(`),
      new RegExp(`document\\.getElementById\\(\\s*["']([\\w-]+)["']\\s*\\)\\.${verb}\\(`),
      new RegExp(`document\\.forms\\[\\s*["']([\\w-]+)["']\\s*\\]\\.${verb}\\(`),
      new RegExp(`document\\.(?!getElementById|forms)([\\w$]+)\\.${verb}\\(`),
    ];
    for (const re of res) {
      const m = body.match(re);
      if (m) return m[1]!;
    }
    for (const [alias, form] of aliases) if (new RegExp(`(?<![\\w$.])${alias.replace(/\$/g, '\\$')}\\.${verb}\\(`).test(body)) return form;
    return null;
  };
  return { serialize: ref('serialize'), submit: ref('submit') };
}

/** 본문 속 숨은 칸 채우기: $("#a").val(x) · getElementById("a").value = x · frm.a.value = x → { 칸 id/name: 식 } */
function fills(body: string, ctx: Ctx): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of body.matchAll(new RegExp(`${SEL}\\.val\\(`, 'g'))) {
    const { expr } = readExpr(body, m.index! + m[0].length);
    if (expr) out.set(m[1] ?? m[2]!, expr);
  }
  for (const m of body.matchAll(/document\.getElementById\(\s*["']([\w-]+)["']\s*\)\.value\s*=(?!=)/g)) out.set(m[1]!, readExpr(body, m.index! + m[0].length).expr);
  for (const m of body.matchAll(/(?<![\w$.])(?:document\.)?([\w$]+)\.([\w-]+)\.value\s*=(?!=)/g)) {
    if (m[0].startsWith('document.') || ctx.formAliases.has(m[1]!)) out.set(m[2]!, readExpr(body, m.index! + m[0].length).expr);
  }
  return out;
}

function confirmOf(body: string): string | null {
  const m = body.match(/confirm\(\s*(["'])((?:\\.|(?!\1)[^\\])*)\1/);
  return m ? maskNames(unescapeJs(m[2]!).replace(/\s*\n\s*/g, ' ').trim()) : null;
}

/** 보내는 방법을 앞 글로 판단 */
function contextOf(before: string): { via: ScriptAction['via'] | 'var'; method?: 'POST' | 'GET'; name?: string } | null {
  const b = before.replace(/\s+$/, '');
  if (/\burl\s*:$/.test(b)) return { via: 'ajax' };
  const p = b.match(/\$\.(post|get|getJSON)\(\s*$/);
  if (p) return { via: 'ajax', method: p[1] === 'post' ? 'POST' : 'GET' };
  if (/location(?:\.href)?\s*=$|location\.(?:replace|assign)\($/.test(b)) return { via: 'location', method: 'GET' };
  if (/\.action\s*=$|\.attr\(\s*["']action["']\s*,$|\.prop\(\s*["']action["']\s*,$/.test(b)) return { via: 'form' };
  const v = b.match(/([A-Za-z_$][\w$]*)\s*=$/);
  if (v) return { via: 'var', name: v[1]! };
  return null;
}

function analyze(def: FnDef, kind: ActionKind, html: string, forms: PageForm[], pageUrl: string): ScriptAction | null {
  const body = def.body;
  // 지역 변수 · 폼 별칭
  const locals = new Map<string, string>();
  for (const m of body.matchAll(/(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=(?!=)/g)) locals.set(m[1]!, readExpr(body, m.index! + m[0].length).expr);
  const aliasForms = new Map<string, string>();
  for (const [k, v] of locals) {
    const f = v.match(/^document\.(?:getElementById\(\s*["']([\w-]+)["']\s*\)|forms\[\s*["']([\w-]+)["']\s*\]|(?!getElementById|forms)([\w$]+))$|^\$\(\s*["']#([\w-]+)["']\s*\)(?:\[0\]|\.get\(0\))$/);
    if (f) aliasForms.set(k, f[1] ?? f[2] ?? f[3] ?? f[4]!);
  }
  const ctx: Ctx = { params: def.params, locals, formAliases: new Set(aliasForms.keys()) };
  const findForm = (key: string | null) => (key ? forms.find((f) => f.name === key || f.id === key) ?? null : null);
  const refs = formRefs(body, aliasForms);

  // 주소 글자
  const lit = stringLiterals(body).find((s) => isActionFile(kind, s.value)) ?? null;
  let urlExpr: string | null = null;
  let ctxInfo: ReturnType<typeof contextOf> = null;
  let urlEnd = -1;
  if (lit) {
    ctxInfo = contextOf(body.slice(0, lit.index!));
    ({ expr: urlExpr, end: urlEnd } = readExpr(body, lit.index!));
    if (ctxInfo?.via === 'var') {
      const name = ctxInfo.name!;
      const n = name.replace(/\$/g, '\\$');
      const use = body.match(new RegExp(`(?:\\burl\\s*:|\\$\\.(?:post|get|getJSON)\\(|location(?:\\.href)?\\s*=(?!=)|location\\.(?:replace|assign)\\(|\\.action\\s*=(?!=)|\\.attr\\(\\s*["']action["']\\s*,)\\s*${n}\\b`));
      if (use) {
        const at = use.index! + use[0].length - name.length;
        ctxInfo = contextOf(body.slice(0, at));
        const r = readExpr(body, at);
        urlExpr = urlExpr + r.expr.slice(name.length);
        urlEnd = r.end;
      } else ctxInfo = null;
    }
  } else {
    // 주소가 폼 action 에만 있고 함수는 그 폼을 보낸다
    const f = findForm(refs.submit);
    if (!f || !isActionFile(kind, f.action)) return null;
    urlExpr = JSON.stringify(f.action);
    ctxInfo = { via: 'form' };
  }
  if (!ctxInfo || ctxInfo.via === 'var') ctxInfo = { via: refs.submit ? 'form' : 'ajax' };
  const via = ctxInfo.via as ScriptAction['via'];

  const fields: ScriptAction['fields'] = [];
  const q = parseQueryConcat(urlExpr!, ctx);
  const base = q.base;
  fields.push(...q.fields);

  let method: 'POST' | 'GET';
  const formFields = (key: string | null) => {
    const f = findForm(key);
    if (!f) {
      fields.push({ name: `(폼 ${key ?? '?'})`, source: { kind: 'unknown', expr: key ?? '' } });
      return null;
    }
    const filled = fills(body, ctx);
    for (const inp of f.inputs) {
      const expr = filled.get(inp.name) ?? (inp.id ? filled.get(inp.id) : undefined);
      fields.push({ name: inp.name, source: expr !== undefined ? resolve(expr, ctx) : { kind: 'literal', value: inp.value } });
    }
    return f;
  };

  if (via === 'ajax') {
    const typeM = body.match(/\b(?:type|method)\s*:\s*["'](\w+)["']/);
    // jQuery $.ajax 의 기본은 GET
    method = ctxInfo.method ?? (typeM?.[1]!.toUpperCase() === 'POST' ? 'POST' : 'GET');
    let dataExpr: string | null = null;
    if (ctxInfo.method) {
      // $.post(url, data, …)
      if (body[urlEnd] === ',') dataExpr = readExpr(body, urlEnd + 1).expr;
    } else {
      const d = body.match(/\bdata\s*:\s*/);
      if (d) dataExpr = readExpr(body, d.index! + d[0].length).expr;
    }
    for (let i = 0; dataExpr && /^[A-Za-z_$][\w$]*$/.test(dataExpr) && locals.has(dataExpr) && i < 4; i++) dataExpr = locals.get(dataExpr)!;
    if (dataExpr && !/^function\b/.test(dataExpr)) {
      const ser = dataExpr.match(new RegExp(`^(?:\\$\\(\\s*["'](?:#([\\w-]+)|form\\[name\\s*=\\s*['"]?([\\w-]+)['"]?\\])["']\\s*\\)|([A-Za-z_$][\\w$]*))\\.serialize\\(\\s*\\)$`));
      if (ser) {
        const key = ser[1] ?? ser[2] ?? aliasForms.get(ser[3] ?? '') ?? null;
        formFields(key);
      } else if (dataExpr.startsWith('{')) fields.push(...parseObject(dataExpr, ctx));
      else {
        const parts = splitTop(dataExpr, '+');
        if (parts.length > 1 || literalOf(dataExpr) !== null) fields.push(...parseQueryConcat(dataExpr, ctx).fields);
        else fields.push({ name: '(data)', source: { kind: 'unknown', expr: dataExpr } });
      }
    }
  } else if (via === 'form') {
    const key = refs.submit;
    const f = formFields(key);
    const assigned = body.match(/\.method\s*=\s*["'](\w+)["']|\.attr\(\s*["']method["']\s*,\s*["'](\w+)["']/);
    const m = (assigned?.[1] ?? assigned?.[2] ?? f?.method ?? 'get').toUpperCase();
    method = m === 'POST' ? 'POST' : 'GET';
  } else method = 'GET';

  let url = base ?? '';
  try {
    url = new URL(url, pageUrl).href;
  } catch {
    /* 그대로 둔다 → buildAction 이 거른다 */
  }
  return { kind, fn: def.name, params: def.params, url, method, via, fields, confirmText: confirmOf(body) };
}

/**
 * 화면 스크립트에서 세 가지 동작(반납연기·상호대차 취소·예약 취소)을 보내는 함수들.
 * pageUrl: 상대 주소("returnDelayProc.do")를 풀 기준 (보통 그 화면 주소)
 */
export function scriptActions(html: string, pageUrl = `${ANYANG_HOST}/`): ScriptAction[] {
  const script = inlineScripts(html);
  const forms = pageForms(html);
  const out: ScriptAction[] = [];
  for (const def of functionDefs(script)) {
    for (const kind of Object.keys(ACTION_FILES) as ActionKind[]) {
      const a = analyze(def, kind, html, forms, pageUrl);
      if (a) out.push(a);
    }
  }
  return out;
}

// ---------- 3. 보낼 요청 ----------

export interface ActionRequest {
  kind: ActionKind;
  /** 쿼리 없는 주소. GET 이면 fields 를 쿼리로, POST 면 폼 본문(x-www-form-urlencoded)으로 보낸다 */
  url: string;
  method: 'POST' | 'GET';
  fields: Record<string, string>;
  confirmText: string | null;
  /** 줄 제목과 누른 버튼 글자 (확인 화면용) */
  title: string;
  label: string;
}

export type BuiltAction = { ok: true; request: ActionRequest } | { ok: false; reason: string };

/** 도서관 홈페이지 주소인지 (https, lib.anyang.go.kr) */
export function isAnyangUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.host === 'lib.anyang.go.kr' && url.startsWith(`${ANYANG_HOST}/`);
  } catch {
    return false;
  }
}

/** 제목(또는 parseRows 순서 번호)으로 줄 찾기 */
function findRow(rows: RowActions[], row: string | number): RowActions[] | string {
  if (typeof row === 'number') return rows[row] ? [rows[row]!] : '목록에서 그 줄을 찾지 못했어요';
  // 온 제목이 같은 줄 먼저, 없으면 같은 책 규칙으로. 앞부분만 견주면 시리즈의 다른 권을 취소할 수 있다
  const n = flatTitle(row);
  const exact = rows.filter((r) => n && flatTitle(r.title) === n);
  const list = exact.length ? exact : rows.filter((r) => r.title && sameTitle(r.title, row));
  if (!list.length) return '목록에서 그 책을 찾지 못했어요';
  // 같은 제목이 여러 줄이면 그중 해당 버튼이 있는 줄이 하나뿐일 때만 (buildAction 에서)
  return list;
}

/**
 * 화면 HTML + 책(제목 또는 줄 번호) + 동작 → 보낼 요청.
 * 모든 값을 확실히 채웠을 때만 ok. 아니면 짧은 이유 (→ 앱은 홈페이지 화면을 앱 안 브라우저로 연다).
 */
export function buildAction(html: string, row: string | number, kind: ActionKind, pageUrl = `${ANYANG_HOST}/`, opts: { allowUrl?: (url: string) => boolean } = {}): BuiltAction {
  const name = ACTION_NAMES[kind];
  const allowUrl = opts.allowUrl ?? isAnyangUrl;
  const all = scriptActions(html, pageUrl);
  let defs = all.filter((a) => a.kind === kind);
  // 무인예약 줄에 따로 취소 함수가 없으면 예약 취소 함수를 같이 쓰는 것으로 본다 (그 줄에 그 버튼이 있을 때만)
  if (!defs.length && kind === 'cancelUnmanned') defs = all.filter((a) => a.kind === 'cancelReservation');
  if (!defs.length) return { ok: false, reason: `화면에서 ${name} 기능을 찾지 못했어요` };
  const found = findRow(rowActions(html), row);
  if (typeof found === 'string') return { ok: false, reason: found };
  const candidates = found.filter((r) => r.calls.some((c) => defs.some((d) => d.fn === c.fn)));
  if (!candidates.length) return { ok: false, reason: `이 책에는 ${name} 버튼이 없어요` };
  if (candidates.length > 1) return { ok: false, reason: '같은 제목이 여러 줄이라 고르지 못했어요' };
  const target = candidates[0]!;
  const call = target.calls.find((c) => defs.some((d) => d.fn === c.fn))!;
  const def = defs.find((d) => d.fn === call.fn)!;
  if (!allowUrl(def.url)) return { ok: false, reason: '도서관 홈페이지가 아닌 주소라 보내지 않아요' };
  if (!def.fields.length) return { ok: false, reason: '보낼 값을 스크립트에서 찾지 못했어요' };
  const fields: Record<string, string> = {};
  for (const f of def.fields) {
    const s = f.source;
    if (s.kind === 'literal') fields[f.name] = s.value;
    else if (s.kind === 'arg') {
      if (s.index >= call.args.length || !call.literal[s.index]) return { ok: false, reason: `버튼에서 '${f.name}' 값을 읽지 못했어요` };
      fields[f.name] = call.args[s.index]!;
    } else if (s.kind === 'field') {
      const v = fieldValue(html, s.name);
      if (v === null) return { ok: false, reason: `화면에서 '${s.name}' 칸을 찾지 못했어요` };
      fields[f.name] = v;
    } else return { ok: false, reason: `'${f.name}' 값을 스크립트에서 읽지 못했어요` };
  }
  return { ok: true, request: { kind, url: def.url, method: def.method, fields, confirmText: def.confirmText, title: target.title, label: call.label } };
}

// ---------- 4. 결과 ----------

/** 반납연기·취소 응답 → 성공/실패와 사이트 문구. JSON({msg…}) 또는 HTML(alert) */
export function parseActionResult(body: string): ApplyResult {
  if (isLoginRequired(body)) return { ok: false, message: alerts(body)[0] ?? '로그인이 필요합니다', loginRequired: true };
  let message = '';
  let flag: boolean | null = null;
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    message = String(j.msg ?? j.message ?? j.resultMsg ?? j.errorMsg ?? '');
    const r = j.result ?? j.resultCode ?? j.success ?? j.status;
    if (typeof r === 'boolean') flag = r;
    else if (r != null) flag = /^(y|ok|success|true|0000|00|1|200)$/i.test(String(r));
  } catch {
    message = alerts(body).join(' / ') || text(body).slice(0, 200);
  }
  // 문장마다 본다: '예약이 취소되었습니다. 취소한 예약은 되돌릴 수 없습니다' 는 된 것
  const first = message
    .split(/[.!\n]+|\s\/\s/)
    .map((m) => {
      if (/실패|불가|없습니다|할\s*수\s*없|초과|이미|연체|예약자|오류|에러|않습니다/.test(m)) return 'bad';
      return /(연기|연장|취소)\s*(?:가|이)?\s*(?:정상\s*적?으로\s*)?(되었|됐|완료|처리)|정상\s*(적으로)?\s*처리/.test(m) ? 'good' : '';
    })
    .find(Boolean);
  const ok = first ? first === 'good' : flag ?? false;
  return { ok, message: message || (ok ? '완료' : '응답을 이해하지 못했어요'), loginRequired: false };
}
