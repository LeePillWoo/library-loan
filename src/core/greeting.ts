// 첫 화면 콩이 인사 (순수 함수). 시간은 한국 시간(Asia/Seoul) 기준으로 센다:
// 폰이 다른 시간대로 잡혀 있거나 UTC 로 돌아도 한국 시간으로 인사한다.
// 05~11 아침 · 11~17 낮 · 17~21 저녁 · 21~05 늦은 밤
export type GreetSlot = 'morning' | 'day' | 'evening' | 'night';

/** 한국 시간의 시(0~23) */
export function seoulHour(d: Date = new Date()): number {
  const h = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hourCycle: 'h23' }).format(d);
  const n = Number(h);
  return Number.isFinite(n) ? n % 24 : d.getHours();
}

export function greetSlot(hour: number): GreetSlot {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

const LINE: Record<GreetSlot, string> = {
  morning: '좋은 아침이에요',
  day: '오늘은 어떤 책을 빌려 볼까요',
  evening: '오늘 저녁엔 무슨 책을 읽을까요',
  night: '아직 안 잤어요? 푹 자요',
};

/** 인사 한 줄. who 는 계정 별명(없으면 빈 값) */
export function greetingText(who: string | null | undefined, d: Date = new Date()): string {
  return `${who ? `${who}, ` : ''}${LINE[greetSlot(seoulHour(d))]}`;
}
