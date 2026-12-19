import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { curriculumBooks, parseCurriculum, type OcrBox } from '../src/core/curriculum.ts';
import { applyDateFor, needPlan } from '../src/core/needby.ts';

const fx = JSON.parse(readFileSync(new URL('./fixtures/curriculum-msc-ocr.json', import.meta.url), 'utf8')) as { width: number; height: number; boxes: OcrBox[] };
const TODAY = '2026-12-19';

// 주인이 사진을 보고 읽어 준 표 (기대값)
const EXPECTED = [
  ['2027-01-02', '톰 소여의 모험', '마크 트웨인', '시공주니어', '전체(375쪽)'],
  ['2027-01-09', '생각학교 초등 경제 교과서 1 : 시장경제', '김상규', '사랑in', '전체(120쪽)'],
  ['2027-01-16', '빈센트 반 고흐, 세상을 노랗게 물들이다', '문희영', '사계절', '전체(160쪽)'],
  ['2027-01-23', '이주, 왜 고국을 떠날까?', '루스 윌슨', '내인생의책', '전체(136쪽)'],
  ['2027-01-30', '핵 폭발 뒤 최후의 아이들', '구드룬 파우제방', '보물창고', '전체(240쪽)'],
  ['2027-02-06', '재미있는 법 이야기', '한국법교육센터', '가나출판사', '전체(196쪽)'],
  ['2027-02-13', '세계 역사 이야기 2 중세편', '수잔 와이즈 바우어', '꼬마이실', 'pp.1~207'],
  ['2027-02-27', '사기열전', '사마천(김흥식)', '파란자전거', '전체(189쪽)'],
  ['2027-03-06', '한국사 편지 1', '박은봉', '책과함께어린이', 'pp.1~101'],
  ['2027-03-13', '생각이 크는 인문학 10 생명', '장성익', '을파소', '전체(172쪽)'],
  ['2027-03-20', '생각이 크는 인문학 10 생명', '장성익', '을파소', '전체(172쪽)'],
  ['2027-03-27', '궁금했어, 에너지', '정창훈', '나무생각', '전체(164쪽)'],
];

describe('커리큘럼 사진 (MSC 양식)', () => {
  const rows = parseCurriculum(fx.boxes, TODAY, fx)!;
  it('주마다 수업일·제목·저자·출판사·범위 (테스트 주는 건너뜀, 잘린 첫 날짜도 토요일로)', () => {
    expect(rows.map((r) => [r.classDate, r.title, r.author, r.publisher, r.range])).toEqual(EXPECTED);
  });
  it('나눠 읽기 표시와 비고', () => {
    expect(rows[6]!.part).toEqual({ i: 1, n: 3 });
    expect(rows[8]!.part).toEqual({ i: 1, n: 2 });
    expect(rows[0]!.note).toMatch(/다른 출판사/);
  });
  it('같은 책 여러 주는 하나로, 다른 출판사 허용·대체 출판사', () => {
    const books = curriculumBooks(rows);
    expect(books).toHaveLength(11);
    expect(books[0]).toMatchObject({ title: '톰 소여의 모험', anyEdition: true });
    expect(books.find((b) => b.title === '한국사 편지 1')!.altPublishers).toEqual(['웅진주니어']);
    expect(books.find((b) => b.title === '생각이 크는 인문학 10 생명')!.classDates).toEqual(['2027-03-13', '2027-03-20']);
  });
  it('표가 아니면 null (줄 목록으로 대신)', () => {
    expect(parseCurriculum([{ t: '소년이 온다', x: 10, y: 10, w: 100, h: 20 }], TODAY)).toBeNull();
  });
});

describe('수업일 → 신청일 (화요일, 2주 전)', () => {
  it('수업 1/23(토) → 1/5(화) 신청', () => {
    expect(applyDateFor('2027-01-23', 2, 2)).toBe('2027-01-05');
  });
  it('1/2 수업은 신청일(12/15)이 지남, 1/9 수업은 12/22 신청', () => {
    expect(needPlan('2027-01-02', TODAY, { applyWeekday: 2 })).toMatchObject({ applyDate: '2026-12-15', late: true });
    expect(needPlan('2027-01-09', TODAY, { applyWeekday: 2 })).toMatchObject({ applyDate: '2026-12-22', late: false });
  });
  it('도착 예상·반납기한 예상', () => {
    const p = needPlan('2027-01-23', TODAY, { applyWeekday: 2 });
    expect(p.arrivalFrom >= '2027-01-08' && p.arrivalTo <= '2027-01-13').toBe(true);
    expect(p.arrivesLate).toBe(false);
    // 1/8 도착해 바로 빌리면 반납기한 1/22 < 수업 1/23 → 경고 (늦게 빌리거나 연장)
    expect(p.dueBeforeClass).toBe(true);
  });
});
