// "같은 책인가"를 정하는 규칙은 여기 한 곳 (순수 함수). 퍼플·MSC·읽을 목록·책 정보·표지·대출 이력·자동 신청·서버 소장 조회가 모두 이걸 쓴다.
// - ISBN 이 같으면 같은 책 (10자리는 13자리로 바꿔 비교)
// - ISBN 이 다르거나 없으면: 제목이 사실상 같고(전체, 또는 시리즈·권차를 뗀 권 제목) 저자도 맞아야 같은 책(다른 판)
// - 앞부분만 겹치는 제목('Rocky' ↔ 'Rocky Zang in the …')과 권차가 다른 책은 다른 책
// - 짧거나 흔한 제목('Rocky', 'Cuddles')은 저자나 시리즈까지 확인돼야 한다
// 확실하지 않으면 'maybe': 자동으로 붙이지 않고 사람에게 후보로 보여 준다.
import { toIsbn13 } from './urls.ts';

export interface BookLike {
  title: string;
  authors?: string[] | null;
  isbn13?: string | null;
  /** 시리즈 이름을 따로 알 때 (퍼플 배지) */
  series?: string[] | null;
}

export type TitleMatch = 'exact' | 'near' | 'loose' | 'weak' | 'no';
export interface BookMatch {
  level: 'same' | 'maybe' | 'no';
  title: TitleMatch;
  /** 저자 확인: 맞음 / 다름 / 모름(없거나 한글·영문이라 못 견줌) */
  author: boolean | null;
  /** 같은 책이지만 ISBN 이 다름 */
  edition: boolean;
}

// ---------- 제목 ----------

const ARTICLES = new Set(['the', 'a', 'an']);
const STOP = new Set([...ARTICLES, 'and', 'of', 'for', 'to', 'in', 'on', 'is', 'at', 'by', 'with', 'from', 'it', 'its']);
const EDITION = /(?:전면\s*)?개정\s*(?:증보)?\s*\d*\s*판?|증보\s*판|리커버(?:\s*에디션)?|리마스터|특별\s*판|한정\s*판|기념\s*판|양장\s*본?|반양장|무선\s*본?|보급\s*판|제?\s*\d+\s*판(?![가-힣])|\b(?:\d+(?:st|nd|rd|th)\s+|revised\s+|special\s+|anniversary\s+)?edition\b/gi;
/** 내용이 다른 책(만화·활동지·축약·큰글자 등). 한쪽에만 있으면 자동으로 붙이지 않는다 */
const VARIANT = /graphic\s*novel|large\s*print|movie\s*storybook|workbook|activity\s*book|study\s*guide|\baudio|\be-?book\b|큰\s*글|점자|음성\s*도서|만화|그림책|축약|요약|워크북|생각책|영어|리딩|스터디북|논술|읽기\s*노트|활동지|컬러링|스티커|오디오|전자책/i;

const HANGUL = /[가-힣]/;

/** 낱말들 (소문자, 글자·숫자만, 악센트 뗌) */
export function words(t: string): string[] {
  return t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/([a-z])\s?['’‘`]\s?(?=[a-z]\b|re\b|ve\b|ll\b)/g, '$1')
    .replace(/([a-z]) s\b/g, '$1s')
    .replace(/['’‘`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** 비교용: 앞 관사를 빼고 붙인 글 ('( THE ) PANDA PUZZLE' → 'pandapuzzle') */
export function pnorm(t: string): string {
  const w = words(t);
  while (w.length > 1 && ARTICLES.has(w[0]!)) w.shift();
  return w.join('');
}

interface Parts {
  text: string;
  full: string;
  /** ' : ' 앞·뒤 */
  main: string;
  sub: string | null;
  /** 권차 (숫자는 앞 0 뗌, 상·중·하) */
  vol: string | null;
  /** 권차 앞 = 시리즈(또는 권차만 붙은 책 제목) */
  series: string | null;
  /** 권차 뒤 = 그 권의 제목, 부제 뗀 것 */
  name: string | null;
  nameMain: string | null;
  /** '시리즈 번호 권제목' 을 문장부호 없이 이어 쓴 영어 제목 (아래 looseSeries) */
  loose: { series: string; num: string; name: string } | null;
  /** 괄호를 떼어 낸 모양 */
  cut?: boolean;
}

const VOL = /^(.+?)(?:[\s.,#(:]+|(?<=[가-힣]))(?:제\s*|vol(?:ume)?\.?\s*|book\s+|no\.?\s*|#\s*)?(?<!\d)(\d{1,3}|[상중하](?![가-힣]))\s*(?:권|부|편)?\s*\)?\s*(?:[,:.]\s*(.+)|\s(?=[가-힣])(.+))?$/i;

function split(t: string): [string, string | null] {
  const m = t.match(/^(.*?[\p{L}\p{N}].*?)\s*(?:[:：]|\s-\s)\s*(.*[\p{L}\p{N}].*)$/u);
  return m ? [m[1]!, m[2]!] : [t, null];
}

/**
 * 'Magic Tree House 1 Dinosaurs Before Dark' → 시리즈 'Magic Tree House' + 권제목 'Dinosaurs Before Dark'.
 * 숫자가 권수나 제목의 일부일 수 있어('Big Book of 100 First Words', 'Apollo 13 …', 'Grade 3 …') 시리즈는 뜻 있는 두 낱말 이상,
 * 번호는 두 자리까지, 권제목은 뜻 있는 세 낱말 이상일 때만 ('5 Bedtime Stories' 같은 '몇 개의 무엇'은 두 낱말이 보통).
 * 이걸로만 맞으면 loose: 저자까지 맞아야 같은 책이고, 저자를 모르는 sameTitle 에서는 같다고 하지 않는다.
 */
function looseSeries(text: string): Parts['loose'] {
  if (HANGUL.test(text)) return null;
  const m = text.match(/^([^\d,:.]+?)\s+(?:book\s+|vol(?:ume)?\s+|no\s+|#\s*)?(\d{1,2})\s+([^\d\s].*)$/i);
  if (!m || /\b(?:grades?|levels?|ages?|steps?|stages?|parts?|units?|top|over|the|first|last|of|in|with|and|for|to|from|war|my|our|best)$/i.test(m[1]!)) return null;
  const first = words(m[3]!)[0] ?? '';
  if (significant(m[1]!).length < 2 || significant(m[3]!).length < 3 || (STOP.has(first) && !ARTICLES.has(first))) return null;
  return { series: pnorm(m[1]!), num: String(Number(m[2])), name: pnorm(m[3]!) };
}

function partsOf(t: string): Parts {
  const text = t.replace(/\s{2,}/g, ' ').trim();
  const [main, sub] = split(text);
  const v = text.match(VOL);
  const name = v ? (v[3] ?? v[4] ?? null) : null;
  return {
    text,
    full: pnorm(text),
    main: pnorm(main),
    sub: sub ? pnorm(sub) : null,
    vol: v ? (/\d/.test(v[2]!) ? String(Number(v[2])) : v[2]!) : null,
    series: v ? pnorm(v[1]!) : null,
    name: name ? pnorm(name) : null,
    nameMain: name ? pnorm(split(name)[0]) : null,
    loose: v ? null : looseSeries(text),
  };
}

const cache = new Map<string, Parts[]>();
/** 제목의 여러 모양: 그대로 · 괄호 뺀 것 · '한글 = English' 의 양쪽. 판 표시(개정판)와 [level 4] 는 뺀다 */
function shapes(title: string): Parts[] {
  const hit = cache.get(title);
  if (hit) return hit;
  const clean = title
    .normalize('NFC')
    .replace(/\s\/\s.*$/, '')
    .replace(/\[\s*(\d{1,3})\s*\]/g, ' $1 ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(([^()]*)\)/g, (m, x: string) => (x.replace(EDITION, '').trim() ? m : ' '))
    .replace(EDITION, ' ');
  const sides = [clean, ...clean.split(/\s=\s?|=\s/).filter((x) => /[\p{L}\p{N}]/u.test(x))];
  const noParens = sides.map((x) => x.replace(/\([^()]*\)/g, ' ')).filter((x) => /[\p{L}\p{N}]/u.test(x));
  const whole = new Set(sides);
  const out = [...new Set([...sides, ...noParens])].map((x) => ({ ...partsOf(x), cut: !whole.has(x) })).filter((p) => p.full);
  if (cache.size > 3000) cache.clear();
  cache.set(title, out);
  return out;
}

const significant = (t: string) => words(t).filter((w) => !STOP.has(w));

/** 저자·시리즈 확인 없이는 못 믿는 짧거나 흔한 제목: 영어는 뜻 있는 낱말 하나·8자 이하, 한글은 4자 이하 */
export function isShortTitle(title: string): boolean {
  const n = pnorm(title);
  if (HANGUL.test(n)) return n.length <= 4;
  return significant(title).length <= 1 || n.length <= 8;
}

/** 긴 제목이 'X and the …' 꼴이고 뒤쪽이 짧은 제목과 같음 ('Cam Jansen and the mystery of …' ↔ '(The) mystery of …') */
function tailOf(long: string, short: string): boolean {
  const a = words(long);
  const b = words(short);
  while (b.length > 1 && ARTICLES.has(b[0]!)) b.shift();
  if (significant(short).length < 3 || a.length <= b.length || a.slice(-b.length).join(' ') !== b.join(' ')) return false;
  const head = a.slice(0, a.length - b.length);
  while (head.length && ARTICLES.has(head[head.length - 1]!)) head.pop();
  return head[head.length - 1] === 'and';
}

function compareParts(a: Parts, b: Parts): TitleMatch {
  if (a.full === b.full) return 'exact';
  if (a.vol && b.vol) {
    if (a.vol !== b.vol) return 'no';
    const names = !a.name || !b.name || a.name === b.name || a.nameMain === b.nameMain;
    if (a.name && b.name && names) return 'exact';
    return a.series === b.series && names ? 'exact' : 'no';
  }
  if (a.vol || b.vol) {
    const [v, o] = a.vol ? [a, b] : [b, a];
    if (v.name) {
      if (o.full === v.name || o.main === v.name || (o.full === v.nameMain && !!v.nameMain)) return 'exact';
      if (o.main === v.series && (o.sub === v.name || o.sub === v.nameMain)) return 'exact';
      if (o.full === `${v.series}${v.name}`) return 'exact';
    } else if (o.full === v.series) {
      // 'Junie B. Jones and the stupid smelly bus. 1' 처럼 긴 책 제목 뒤의 권호만. 짧으면 시리즈 이름일 수 있다
      return !HANGUL.test(v.full) && significant(o.text).length >= 4 ? 'near' : 'weak';
    }
    return o.full === v.series || o.main === v.series ? 'weak' : 'no';
  }
  if (a.sub && b.sub) return a.main === b.main && Math.min(a.sub.length, b.sub.length) >= 6 && (a.sub.startsWith(b.sub) || b.sub.startsWith(a.sub)) ? 'near' : 'no';
  if (a.sub || b.sub) {
    const [s, o] = a.sub ? [a, b] : [b, a];
    // '시리즈 : 책 제목' 의 책 제목과 똑같음. 짧으면 부제일 수도 있어 저자까지 본다
    if (o.full === s.sub) return (HANGUL.test(o.full) ? o.full.length >= 6 : significant(o.text).length >= 3) ? 'exact' : 'near';
    if (o.full === s.main) return 'near';
  }
  if (tailOf(a.text, b.text) || tailOf(b.text, a.text)) return 'near';
  // 'Magic Tree House 1 …' ↔ 'Magic Tree House Book 1 …'
  if (a.loose && b.loose) return a.loose.num === b.loose.num && a.loose.series === b.loose.series && a.loose.name === b.loose.name ? 'loose' : 'no';
  const [x, o] = a.loose ? [a.loose, b] : [b.loose, a];
  return x && (o.full === x.name || (o.main === x.series && o.sub === x.name)) ? 'loose' : 'no';
}

const RANK: Record<TitleMatch, number> = { exact: 4, near: 3, loose: 2, weak: 1, no: 0 };

/** 제목만 견준다. exact 사실상 같음 · near 부제나 시리즈가 한쪽에만 · loose 시리즈·번호를 이어 쓴 제목(저자 확인 필요) · weak 권차가 한쪽에만 · no 다름 */
export function compareTitles(a: string, b: string): TitleMatch {
  let best: TitleMatch = 'no';
  for (const x of shapes(a)) for (const y of shapes(b)) {
    let m = compareParts(x, y);
    // 양쪽 다 괄호를 떼야 같으면 괄호 안이 다른 것 ('Why? (우주)' ↔ 'Why? (바다)'): 다른 권일 수 있다
    if (x.cut && y.cut && RANK[m] > RANK.weak) m = 'weak';
    if (RANK[m] > RANK[best]) best = m;
  }
  return best;
}

/** 도서관 기록끼리처럼 저자를 모를 때: 같은 책 제목인지 (다른 권은 아님) */
export const sameTitle = (a: string, b: string): boolean => RANK[compareTitles(a, b)] >= RANK.near;

/** 앞부분은 같은데 부제나 권차가 달라 분명히 다른 권인지 ('Why? : 우주' ↔ 'Why? : 바다', '떡집 1' ↔ '떡집 2') */
export function otherVolume(a: string, b: string): boolean {
  if (RANK[compareTitles(a, b)] >= RANK.near) return false;
  return shapes(a).some((x) =>
    shapes(b).some((y) => (x.vol && y.vol && x.series === y.series && x.vol !== y.vol) || (x.sub && y.sub && x.main === y.main) || (x.cut && y.cut && x.full === y.full)),
  );
}

/** 찾아보기 열쇠: compareTitles 가 exact 인 두 제목은 적어도 하나를 같이 갖는다 (책이 많을 때 모두 견주지 않게) */
export function titleIndexKeys(title: string): string[] {
  const out = new Set<string>([title.trim()]);
  for (const p of shapes(title)) {
    for (const k of [p.full, p.main, p.sub, p.name, p.nameMain, p.vol && `${p.series}#${p.vol}`, p.name && `${p.series}${p.name}`]) if (k) out.add(k);
  }
  return [...out];
}

/** near 까지 찾을 때 더 볼 열쇠 (긴 제목 뒤 권호 앞부분, 'X and the …' 의 뒤쪽) */
function nearIndexKeys(title: string): string[] {
  const out = new Set(titleIndexKeys(title));
  for (const p of shapes(title)) {
    if (p.vol && !p.name && p.series) out.add(p.series);
    const w = words(p.text);
    w.forEach((x, i) => x === 'and' && i < w.length - 1 && out.add(pnorm(w.slice(i + 1).join(' '))));
  }
  return [...out];
}
/** 여러 제목 중에 같은 책이 있는지 빠르게 (sameTitle 과 같은 답. 목록이 길 때 모두 견주지 않게) */
export function titleFinder(titles: Iterable<string>): (title: string) => boolean {
  const near = new Map<string, string[]>();
  for (const t of new Set(titles)) for (const k of nearIndexKeys(t)) near.set(k, [...(near.get(k) ?? []), t]);
  return (title) => nearIndexKeys(title).some((k) => near.get(k)?.some((t) => t.trim() === title.trim() || sameTitle(t, title)));
}

/** 띄어쓰기·문장부호만 뺀 온 제목. titleKey 와 달리 부제·괄호 안을 자르지 않는다 (줄 찾기·검색용) */
export const flatTitle = (t: string): string => t.normalize('NFC').replace(/[\s·.,:;=/!?'"()[\]\-]/g, '').toLowerCase();

// ---------- 저자 ----------

const ROLE_WORDS = new Set(['by', 'written', 'author', 'authors', 'illustrated', 'illustrator', 'illustration', 'illustrations', 'illus', 'ill', 'pictures', 'picture', 'drawings', 'story', 'text', 'words', 'and', 'the', 'art', 'retold', 'adapted', 'edited', 'editor', 'with', 'jr', 'sr', 'dr', 'mr', 'mrs', 'ms', 'phd', 'et', 'al']);
const NOT_AUTHOR = /based\s+on|characters?\s+created|translat|retold\s+from|(?:^|\s)(?:옮김|옮긴이|번역|역)\s*$/i;
const KO_ROLE = /\s*(?:지음|지은이|글\s*[·.,]?\s*그림|글쓴이|그린이|엮음|엮은이|원작|각색|감수|기획|공저|공|(?<=\s)(?:글|그림|저|외|편))\s*$/;

interface Person {
  hangul: boolean;
  joined: string;
  tokens: string[];
}

function person(raw: string): Person | null {
  let t = raw.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim();
  if (HANGUL.test(t)) {
    for (let i = 0; i < 3; i++) t = t.replace(KO_ROLE, '').trim();
    const tokens = t.split(/[^가-힣A-Za-z]+/).filter(Boolean);
    const joined = tokens.join('');
    return joined.length >= 2 ? { hangul: true, joined, tokens } : null;
  }
  const tokens = words(t).filter((w) => !ROLE_WORDS.has(w) && !/\d/.test(w));
  const joined = tokens.join('');
  return joined.length >= 2 ? { hangul: false, joined, tokens } : null;
}

function people(list: string[] | null | undefined): Person[] {
  const out: Person[] = [];
  for (const raw of list ?? []) {
    for (const chunk of raw.normalize('NFKC').split(/[;/|]|&|\band\b/i)) {
      if (NOT_AUTHOR.test(chunk.trim())) continue;
      const bits = chunk.split(',').map((x) => x.trim()).filter(Boolean);
      // 'Osborne, Mary Pope' 는 한 사람, 'by Mary Pope Osborne , illustrated by Sal Murdocca' 는 두 사람
      const one = bits.length === 2 && !HANGUL.test(chunk) && !/illus|pictures|drawings|by\s/i.test(bits[1]!) && bits.some((x) => words(x).filter((w) => !ROLE_WORDS.has(w)).length <= 1);
      for (const x of one ? [`${bits[1]} ${bits[0]!.replace(/^\s*by\s+/i, '')}`] : bits) {
        if (NOT_AUTHOR.test(x)) continue;
        const p = person(x);
        if (p) out.push(p);
      }
    }
  }
  return out;
}

/** 글자 하나 차이까지 */
function oneOff(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  const cut = (s: string, n: number) => s.slice(i + n);
  return a.length === b.length ? cut(a, 1) === cut(b, 1) : a.length > b.length ? cut(a, 1) === cut(b, 0) : cut(a, 0) === cut(b, 1);
}

function samePerson(a: Person, b: Person): boolean {
  if (a.joined === b.joined) return true;
  const [s, l] = a.joined.length <= b.joined.length ? [a, b] : [b, a];
  if (a.hangul) return (s.joined.length >= 3 && l.joined.includes(s.joined)) || (s.tokens.length === 1 && s.joined.length >= 2 && l.tokens.length > 1 && l.tokens.includes(s.joined)) || (s.joined.length >= 5 && oneOff(a.joined, b.joined));
  if (s.joined.length >= 8 && oneOff(a.joined, b.joined)) return true;
  if (s.tokens.length === 1) return l.tokens.includes(s.joined) || (s.joined.length >= 5 && l.joined.endsWith(s.joined));
  // 성·이름 순서는 상관없이: 두 낱말이 같거나, 하나(성)가 같고 나머지가 머리글자·줄인 이름
  const common = s.tokens.filter((t) => t.length >= 2 && l.tokens.includes(t));
  if (common.length >= 2) return true;
  if (!common.length) return false;
  const rest = (p: Person) => p.tokens.filter((t) => t !== common[0]);
  const [x, y] = [rest(s), rest(l)];
  return x.some((p) => y.some((q) => p.startsWith(q) || q.startsWith(p) || (Math.min(p.length, q.length) >= 4 && oneOff(p, q))));
}

/** 저자가 맞는지. 성·이름 순서, 여러 저자, 그림 작가를 다 본다(옮긴이·원작 캐릭터는 빼고). 견줄 수 없으면 null */
export function compareAuthors(want: string[] | null | undefined, got: string[] | null | undefined): boolean | null {
  const a = people(want);
  const b = people(got);
  let comparable = false;
  for (const x of a) for (const y of b) {
    if (x.hangul !== y.hangul) continue;
    comparable = true;
    if (samePerson(x, y)) return true;
  }
  return comparable ? false : null;
}

// ---------- 판정 ----------

const parens = (t: string) => (t.match(/\[[^\]]*\]|\([^)]*\)/g) ?? []).map((x) => pnorm(x.replace(EDITION, ' '))).filter(Boolean).join('|');
/** 제목이 괄호 안까지 사실상 똑같은지. 'Why?' ↔ 'Why? (우주)' 는 아님 (한쪽 괄호가 권 이름일 수 있음) */
export const identicalTitle = (a: string, b: string): boolean => a.trim() === b.trim() || (compareTitles(a, b) === 'exact' && parens(a) === parens(b));

/**
 * 하나를 버려도 될 만큼 확실히 같은 책인지 (백업 합치기). 조금이라도 모르면 false → 둘 다 남긴다.
 * ISBN 이 서로 다르면 제목·저자가 같아도 권차가 빠진 시리즈일 수 있어 같다고 하지 않는다.
 */
export function surelySame(a: BookId, b: BookId): boolean {
  const [x, y] = [a.isbn13 || null, b.isbn13 || null];
  if (x && x === y) return !otherVolume(a.title, b.title);
  if ((x && y) || !identicalTitle(a.title, b.title)) return false;
  const author = compareAuthors(a.authors, b.authors);
  if (author !== null) return author;
  if (x !== y) return false;
  return !isShortTitle(a.title) || JSON.stringify(a.authors ?? []) === JSON.stringify(b.authors ?? []);
}
interface BookId {
  title: string;
  isbn13?: string | null;
  authors?: string[] | null;
}

const isbnOf = (s: string | null | undefined) => (s ? toIsbn13(s) : null);

/** ISBN 은 빼고 제목·저자만으로 (저장된 ISBN 연결이 맞는지 다시 볼 때도 쓴다) */
export function compareWorks(want: BookLike, got: BookLike): BookMatch {
  const title = compareTitles(want.title, got.title);
  const author = compareAuthors(want.authors, got.authors);
  const [a, b] = [isbnOf(want.isbn13), isbnOf(got.isbn13)];
  const edition = !!a && !!b && a !== b;
  const done = (level: BookMatch['level']): BookMatch => ({ level, title, author, edition });
  if (title === 'no') return done('no');
  if (title === 'weak' || author === false) return done('maybe');
  if (VARIANT.test(want.title) !== VARIANT.test(got.title)) return done('maybe');
  if (!HANGUL.test(want.title) && HANGUL.test(got.title)) return done('maybe'); // 번역서
  if (author) return done('same');
  // 저자를 모를 때: 시리즈가 맞거나, 제목이 길고 사실상 똑같을 때만. ISBN 이 다르면 저자까지 맞아야 한다
  const series = (want.series ?? []).map(pnorm).filter((x) => x.length >= 4);
  if (title === 'exact' && series.some((s) => shapes(got.title).some((p) => p.series === s || p.main === s))) return done('same');
  return done(title === 'exact' && !edition && !isShortTitle(want.title) ? 'same' : 'maybe');
}

/** 같은 책인지. ISBN 이 같으면 그대로 인정 */
export function compareBooks(want: BookLike, got: BookLike): BookMatch {
  const [a, b] = [isbnOf(want.isbn13), isbnOf(got.isbn13)];
  const m = compareWorks(want, got);
  return a && a === b ? { ...m, level: 'same', edition: false } : m;
}

export const isSameBook = (want: BookLike, got: BookLike): boolean => compareBooks(want, got).level === 'same';

/** 확실한 후보만 (앞에서부터 순서 그대로) */
export const sureBooks = <T extends BookLike>(want: BookLike, list: T[]): T[] => list.filter((c) => isSameBook(want, c));

/**
 * 저장해 둔 ISBN 연결이 이 책의 것인지. 제목이 다르거나 저자가 다르면 잘못 붙은 것.
 * (짧은 제목이라도 저자를 모르는 것만으로 끊지는 않는다. 자동 신청은 아래 applyIssue 로 더 엄하게)
 */
export function linkBroken(want: BookLike, got: BookLike | null | undefined): boolean {
  if (!got?.title || !want.title.trim()) return false;
  const m = compareWorks(want, got);
  return m.title === 'no' || m.author === false;
}

export const SIMILAR_TEXT = '비슷한 책이 있어요, 맞는지 확인해 주세요';

/** 자동으로 신청해도 되는 책인지. 안 되면 이유 한 줄. confirmed: 사람이 '이 책이 맞아요'라고 한 ISBN */
export function applyIssue(want: BookLike & { confirmedIsbn?: string | null }, got: BookLike | null | undefined): string | null {
  if (!got) return '도서관 책 정보를 확인하지 못했어요';
  if (want.confirmedIsbn && want.confirmedIsbn === (got.isbn13 ?? want.isbn13)) return null;
  if (compareWorks(want, got).level === 'same') return null;
  const by = got.authors?.[0]?.split(/[;,]/)[0]?.trim();
  return `${SIMILAR_TEXT} (도서관 책: ${got.title}${by ? `, ${by}` : ''})`;
}

// ---------- 검색어 ----------

/** 저자 검색어: 영어는 성, 한글은 이름 그대로 (표기가 달라도 걸리게) */
function authorWord(authors: string[] | null | undefined): string | null {
  const p = people(authors)[0];
  if (!p) return null;
  return p.hangul ? p.joined : (p.tokens[p.tokens.length - 1] ?? null);
}

/** 짧은 제목은 제목만으로 찾으면 엉뚱한 책에 묻힌다 → 제목+저자, 시리즈+제목을 먼저 (안양 검색은 저자·시리즈도 같이 찾는다) */
export function focusedQueries(book: BookLike): string[] {
  if (!isShortTitle(book.title)) return [];
  const t = words(book.title).filter((w) => !ARTICLES.has(w)).join(' ') || book.title.trim();
  const author = authorWord(book.authors);
  const series = book.series?.[0] ? words(book.series[0]).filter((w) => !ARTICLES.has(w)).join(' ') : null;
  return [author ? `${t} ${author}` : null, series ? `${series} ${t}` : null].filter((x): x is string => !!x);
}
