// 회원증 바코드를 앱이 직접 그린다 (순수 함수, 이미지 저장 없음). CODE128(기본)·CODE39.
// 결과는 막대·빈칸 너비(모듈 수) 목록 → SVG 문자열. 앞뒤 조용한 여백(10모듈)을 넣는다.

export type Symbology = 'code128' | 'code39';

// CODE128 값 0~106 의 막대·빈칸 너비 (막대부터 시작, 6칸 = 11모듈, 106 정지는 7칸 = 13모듈)
const C128 = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 ' +
  '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
  '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
  '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
  '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
  '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
  '114131 311141 411131 211412 211214 211232 2331112'
).split(' ');
export const CODE128_PATTERNS = C128;

const START_B = 104;
const START_C = 105;
const TO_B = 100; // C 에서 B 로
const TO_C = 99; // B 에서 C 로
const STOP = 106;

const isDigit = (c: string | undefined) => !!c && c >= '0' && c <= '9';

/** CODE128 기호 값 (시작·검사·정지 포함). 숫자가 길게 이어지면 C(두 자리씩)로 줄인다. 못 쓰는 글자면 null */
export function code128Values(s: string): number[] | null {
  if (!s || [...s].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) > 126)) return null;
  const out: number[] = [];
  let set: 'B' | 'C' | null = null;
  let i = 0;
  while (i < s.length) {
    let run = 0;
    while (isDigit(s[i + run])) run++;
    // 처음·끝 숫자 묶음은 4자리, 가운데는 바꾸는 값이 두 번 드니 6자리부터 C
    const edge = i === 0 || i + run === s.length;
    if (run >= (edge ? 4 : 6) || (set === 'C' && run >= 2)) {
      if (set !== 'C') out.push(set === null ? START_C : TO_C);
      set = 'C';
      const pairs = Math.floor(run / 2);
      for (let k = 0; k < pairs; k++, i += 2) out.push(Number(s.slice(i, i + 2)));
      continue;
    }
    if (set !== 'B') out.push(set === null ? START_B : TO_B);
    set = 'B';
    out.push(s.charCodeAt(i) - 32);
    i++;
  }
  let sum = out[0]!;
  for (let k = 1; k < out.length; k++) sum += out[k]! * k;
  out.push(sum % 103, STOP);
  return out;
}

// CODE39: 9칸(막대5·빈칸4) 중 넓은 칸 3개. n=좁음 w=넓음
const C39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
  $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn',
};
export const CODE39_PATTERNS = C39;

/** 막대·빈칸 너비 목록 (막대부터). 그 방식으로 못 그리는 값이면 null */
export function barWidths(value: string, kind: Symbology): number[] | null {
  if (kind === 'code39') {
    const s = value.toUpperCase();
    if (!s || [...s].some((c) => c === '*' || !C39[c])) return null;
    const out: number[] = [];
    [...`*${s}*`].forEach((c, idx) => {
      if (idx) out.push(1); // 글자 사이 좁은 빈칸
      for (const e of C39[c]!) out.push(e === 'w' ? 3 : 1);
    });
    return out;
  }
  const vals = code128Values(value);
  if (!vals) return null;
  return vals.flatMap((v) => [...C128[v]!].map(Number));
}

/** 이 값을 이 방식으로 그릴 수 있는지 */
export const canEncode = (value: string, kind: Symbology) => barWidths(value, kind) !== null;

/** 바코드 SVG (흰 바탕, 앞뒤 여백 10모듈). 너비는 CSS 로 늘리고 막대 비율은 유지한다 */
export function barcodeSvg(value: string, kind: Symbology, opts: { height?: number; label?: string } = {}): string | null {
  const widths = barWidths(value, kind);
  if (!widths) return null;
  const quiet = 10;
  const h = opts.height ?? 60;
  let x = quiet;
  let d = '';
  widths.forEach((w, idx) => {
    if (idx % 2 === 0) d += `M${x} 0h${w}v${h}h-${w}z`;
    x += w;
  });
  const total = x + quiet;
  const label = (opts.label ?? '바코드').replace(/[&<>"']/g, '');
  return `<svg class="barcode" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${h}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${label}"><rect width="${total}" height="${h}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
