// 콩이와 같은 자두색 눈, 흰 눈빛과 분홍 볼. 48 단위로 그린다.
const ink = '#5b3a4a',
  cream = '#fffaf0',
  peach = '#ffdfbf',
  gold = '#ffcf57',
  mint = '#83dbbb';
const oval = (x: number, y: number, r: number, h: number, c: string) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${h}" fill="${c}"/>`;
const path = (d: string, c = 'none') => `<path d="${d}" fill="${c}"/>`;
const head = (c = cream) => oval(24, 27, 16, 14, c);
const ears = (c: string) => oval(12, 15, 6, 6, c) + oval(36, 15, 6, 6, c);
const hair = (c: string) => path('M8 24Q7 7 24 7T40 24Q31 23 27 15Q21 23 8 24Z', c);
const glasses = path('M22 27a4 4 0 1 1-8 0a4 4 0 1 1 8 0h4a4 4 0 1 1 8 0a4 4 0 1 1-8 0');
const grey = '#ded8e0',
  brown = '#af7055';
const petals = (c: string) =>
  Array.from({ length: 6 }, (_, i) => `<g transform="rotate(${60 * i} 24 24)">${oval(24, 13, 7, 8, c)}</g>`).join('');
const cat = (c: string) => path('M8 25L10 9Q12 6 19 14Q24 12 29 14Q36 6 38 9L40 25C44 46 4 46 8 25Z', c);
export const art: Record<string, string> = {
  엄마: oval(24, 24, 18, 18, brown) + head(peach) + hair(brown) + oval(35, 15, 3, 3, gold),
  아빠: head(peach) + hair(ink) + glasses,
  할머니: oval(24, 9, 8, 6, grey) + head(peach) + hair(grey) + glasses,
  할아버지: ears(grey) + head(peach) + path('M14 20l6-1M28 19l6 1M19 35q5-7 10 0Z', grey),
  아들: head(peach) + path('M8 24Q6 12 17 11L15 6L24 10L30 6L30 10Q41 11 40 24L30 17L29 21L21 17Z', brown),
  딸: ears(brown) + head(peach) + hair(brown) + path('M21 12L15 7V17L27 7V17Z', '#ff96a5'),
  토끼: oval(16, 15, 5, 12, cream) + oval(32, 15, 5, 12, cream) + oval(16, 13, 2, 7, '#ffbdc4') + oval(32, 13, 2, 7, '#ffbdc4') + head(),
  강아지: head() + oval(9, 21, 5, 11, brown) + oval(39, 21, 5, 11, brown) + oval(24, 30, 2, 1, ink),
  고양이: cat(cream) + path('M5 29l7 1M5 34l7-2M43 29l-7 1M43 34l-7-2'),
  곰: ears(brown) + head('#dc9969') + oval(24, 33, 6, 5, cream),
  호랑이: ears(gold) + head('#ffb452') + path('M20 14l4 8 4-8M8 26l6 3-5 2M40 26l-6 3 5 2', ink),
  거북이: oval(24, 22, 19, 15, '#57ae87') + path('M12 10l5 8M36 10l-5 8M24 7v10') + head('#bce895'),
  꽃: petals('#ffadc6') + oval(24, 25, 12, 12, '#ffe78b'),
  하트: path('M24 42C-14 19 13 0 24 16C35 0 62 19 24 42Z', '#ff8f9c'),
  별: path('M24 5L31 17L44 20L35 30L37 42L24 37L11 42L13 30L4 20L17 17Z', gold),
  외계인: path('M17 18L12 8M31 18L36 8') + oval(12, 8, 3, 3, mint) + oval(36, 8, 3, 3, mint) + head(mint) + oval(24, 19, 3, 3, cream),
  로봇:
    path('M24 15V8') + oval(24, 8, 3, 3, gold) + oval(24, 26, 20, 7, mint) + '<rect x="8" y="14" width="32" height="25" rx="7" fill="#bfe3fa"/>',
  번개볼: head(gold) + path('M25 3L15 16H23L20 23L33 10H25L30 3Z', cream),
  반짝요정:
    oval(11, 24, 8, 12, cream) +
    oval(37, 24, 8, 12, cream) +
    oval(24, 26, 13, 14, '#d7bafd') +
    path('M24 3Q25 12 34 13Q25 14 24 22Q23 14 14 13Q23 12 24 3Z', gold),
  판다: ears(ink) + head() + oval(18, 26, 5, 6, '#bdadb8') + oval(30, 26, 5, 6, '#bdadb8'),
  병아리: path('M24 17Q12 4 24 10Q33 3 27 17', gold) + head('#ffeb85') + oval(24, 32, 4, 2, '#ffa452'),
  사과: path('M24 16Q22 4 35 6Q35 14 24 16Z', mint) + path('M24 15C0 5 6 47 24 40C42 47 48 5 24 15Z', '#ff9989'),
  새싹: oval(17, 11, 8, 5, mint) + oval(31, 11, 8, 5, mint) + head(),
  달: path('M34 10Q14 9 14 19Q34 15 38 34C21 53 0 29 11 13Q21 3 34 10Z', '#ffe698'),
};
export const face =
  '<g stroke="none">' +
  [18, 30].map((x) => oval(x, 27, 2, 2.5, ink) + oval(x + 0.6, 26, 0.7, 0.7, 'white')).join('') +
  oval(14, 31, 3, 1.7, '#ff9da9') +
  oval(34, 31, 3, 1.7, '#ff9da9') +
  '</g>' +
  path('M22 32q2 3 4 0');
