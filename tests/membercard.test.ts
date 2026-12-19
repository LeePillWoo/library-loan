import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, CODE39_PATTERNS, barWidths, barcodeSvg, canEncode, code128Values } from '../src/core/barcode.ts';
import { groupNumber, memberCardStructure, parseMemberCard, valueShape } from '../src/sources/membercard.ts';

const fx = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe('CODE128', () => {
  it('표: 107개, 모두 다르고 11모듈(정지 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => expect(sum([...p].map(Number))).toBe(i === 106 ? 13 : 11));
  });
  it('숫자만 짝수 자리면 C 로 두 자리씩', () => {
    const v = code128Values('11000123')!;
    expect(v[0]).toBe(105);
    expect(v.slice(1, 5)).toEqual([11, 0, 1, 23]);
    // 검사값: (105 + 11·1 + 0·2 + 1·3 + 23·4) % 103
    expect(v[5]).toBe((105 + 11 + 0 + 3 + 92) % 103);
    expect(v[6]).toBe(106);
  });
  it('영문이 섞이면 B, 긴 숫자는 C 로 바꿈', () => {
    const v = code128Values('UW00001234')!;
    expect(v.slice(0, 3)).toEqual([104, 'U'.charCodeAt(0) - 32, 'W'.charCodeAt(0) - 32]);
    expect(v[3]).toBe(99);
    expect(v.slice(4, 8)).toEqual([0, 0, 12, 34]);
  });
  it('홀수 자리 숫자: 마지막 한 자리는 B 로', () => {
    const v = code128Values('12345')!;
    expect(v.slice(0, 5)).toEqual([105, 12, 34, 100, '5'.charCodeAt(0) - 32]);
  });
  it('짧은 숫자는 B 그대로, 한글은 못 그림', () => {
    expect(code128Values('123')![0]).toBe(104);
    expect(code128Values('홍길동')).toBeNull();
    expect(code128Values('')).toBeNull();
  });
  it('막대 너비 합 = 11×(기호 수-1) + 13', () => {
    const v = code128Values('A1B2')!;
    expect(sum(barWidths('A1B2', 'code128')!)).toBe(11 * (v.length - 1) + 13);
  });
});

describe('CODE39', () => {
  it('표: 넓은 칸 3개, 9칸', () => {
    for (const p of Object.values(CODE39_PATTERNS)) {
      expect(p).toHaveLength(9);
      expect([...p].filter((c) => c === 'w')).toHaveLength(3);
    }
    expect(new Set(Object.values(CODE39_PATTERNS)).size).toBe(Object.keys(CODE39_PATTERNS).length);
  });
  it('앞뒤 * 붙이고 소문자는 대문자로', () => {
    const w = barWidths('ab1', 'code39')!;
    // 글자 5개(* a b 1 *) × 9칸 + 사이 4칸
    expect(w).toHaveLength(5 * 9 + 4);
    expect(barWidths('AB1', 'code39')).toEqual(w);
    expect(canEncode('A_1', 'code39')).toBe(false);
  });
});

describe('바코드 SVG', () => {
  it('흰 바탕 + 검은 막대, 라벨 따옴표 제거', () => {
    const s = barcodeSvg('1234', 'code128', { label: '엄마 "회원증"' })!;
    expect(s).toContain('<svg class="barcode"');
    expect(s).toContain('fill="#fff"');
    expect(s).toContain('aria-label="엄마 회원증"');
    expect(barcodeSvg('홍', 'code128')).toBeNull();
  });
});

describe('나의정보 → 회원증 번호', () => {
  it('안양(표): 회원번호 칸, 띄어쓰기 빼고', () => {
    expect(parseMemberCard(fx('membercard-anyang.html'))).toEqual({ number: '110001234 5'.replace(/\s/g, ''), source: "'회원번호' 칸" });
  });
  it('의왕(dt/dd): 대출증번호 칸, 연락처는 건너뜀', () => {
    expect(parseMemberCard(fx('membercard-uiwang.html')).number).toBe('UW00001234');
  });
  it('회원번호 칸이 없으면 null (휴대폰 번호를 잡지 않음)', () => {
    expect(parseMemberCard(fx('membercard-none.html'))).toEqual({ number: null, source: null });
  });
  it('바코드 스크립트가 있으면 그 값을 먼저', () => {
    expect(parseMemberCard(`<th>회원번호</th><td>1111</td><script>JsBarcode("#bc", "AY2222");</script>`).number).toBe('AY2222');
    expect(parseMemberCard('<img src="/barcode.do?data=3333&amp;type=128">').number).toBe('3333');
  });
  it('글줄 "회원번호 : 1234"', () => {
    expect(parseMemberCard('<p>회원번호 : 98765</p>').number).toBe('98765');
  });
});

describe('디버그 구조 (값 없음)', () => {
  it('칸 이름과 모양만 남기고 이름·번호·전화는 안 남긴다', () => {
    const s = memberCardStructure(fx('membercard-anyang.html'), '안양');
    expect(s).toContain('회원번호=12자 9999 9999 99');
    expect(s).toContain("고른 값: '회원번호' 칸, 10자 9999999999");
    expect(s).toContain('비밀번호변경(회원증)(/intro/program/cardPwdModify.do)');
    for (const secret of ['홍길동', 'hong1234', '1100', '0123', '010-0000']) expect(s).not.toContain(secret);
  });
  it('못 찾으면 그렇게 적는다', () => {
    expect(memberCardStructure(fx('membercard-none.html'), '안양')).toContain('고른 값: 없음');
  });
  it('값 모양', () => {
    expect(valueShape('Ab1-가')).toBe('5자 Aa9-가');
    expect(groupNumber('1100012345')).toBe('1100 0123 45');
    expect(groupNumber('12345')).toBe('12345');
  });
});
