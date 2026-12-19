// 48 단위의 작은 초상화. 이름은 저장된 아이콘 키로도 쓴다.
const ink = '#665a53',
  milk = '#fffefa',
  skin = '#fff0dc',
  honey = '#f8e3a1',
  mint = '#b7e1d2',
  sky = '#bedbec',
  lilac = '#d9d1eb',
  peach = '#f5c7ac',
  taupe = '#ad9180',
  ash = '#d5d2cf';
const oval = (x: number, y: number, r: number, h: number, c: string) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${h}" fill="${c}"/>`;
const path = (d: string, c = 'none') => `<path d="${d}" fill="${c}"/>`;
const spot = (x: number, y: number, r: number, c: string) => oval(x, y, r, r, c);
const light = (s: string) => '<g stroke="none">' + s + '</g>';
const spark = (x: number, y: number) =>
  `<g transform="translate(${x} ${y})" stroke="#bd9f65" stroke-width=".75">${path('M0-4Q0 0 3 0Q0 0 0 4Q0 0-3 0Q0 0 0-4', milk)}</g>`;
const ribbon = (x: number, y: number, c: string) =>
  `<g transform="translate(${x} ${y}) rotate(-12)" stroke-width=".75">${path('M0 0Q-6-6-5 1Q-5 4 0 0Q5 4 5 1Q6-6 0 0M-2 4L0 0L2 4', c) + spot(0, 0, 1, c)}</g>`;
const smile = (y: number, x = 24) =>
  `<g transform="translate(${x} ${y})">` +
  light([-1, 1].map((d) => oval(4.8 * d, 0, 1.03, 1.38, ink) + oval(6.6 * d, 2.45, 2, 1, '#f7c8bc')).join('')) +
  path('M-1.6 3Q0 4.6 1.6 3') +
  '</g>';
const glasses = spot(19, 22, 3.5, 'none') + spot(29, 22, 3.5, 'none') + path('M22.5 22q1.5-1 3 0');
const coat = (c: string) => path('M8 49Q9 37 21 35V30H27V35Q39 37 40 49Z', c) + path('M18 36L24 41L30 36L27 34Q24 37 21 34Z', milk);
const portrait = (c: string, hair: string, detail = '') =>
  coat(c) + oval(24, 21, 11, 13, skin) + path(hair, c === sky ? '#96847a' : taupe) + smile(22) + detail;
const fringe = 'M13 23Q9 6 24 6Q38 6 35 23Q33 16 25 13Q21 18 14 18Z';
const bun = oval(24, 8, 7, 5, ash);
const head = (c = milk) => oval(24, 26, 12.8, 12, c);
const ears = (c: string) => spot(14, 16, 4.8, c) + spot(34, 16, 4.8, c);
const cat = (c: string) => path('M11 24L13 8L20 15Q24 14 28 15L35 8L37 24C40 43 8 43 11 24Z', c);
const petals = Array.from({ length: 7 }, (_, i) => `<g transform="rotate(${(360 * i) / 7} 24 24)">${oval(24, 13, 5.4, 8, milk)}</g>`).join('');
export const art: Record<string, string> = {
  엄마: path('M10 36Q13 32 11 22Q10 6 24 6Q37 6 37 22Q35 32 39 35Q25 42 10 36Z', taupe) + portrait(mint, fringe, ribbon(34, 15, mint)),
  아빠: portrait(sky, 'M13 23Q8 8 18 9Q29 2 35 12L35 23Q31 13 28 13Q23 17 16 16Z', glasses),
  할머니:
    bun + coat(lilac) + oval(24, 21, 11, 13, skin) + path(fringe, ash) + smile(22) + glasses + spot(13, 27, 1.5, milk) + spot(35, 27, 1.5, milk),
  할아버지:
    coat(mint) +
    oval(24, 21, 11, 13, skin) +
    path('M13 24Q8 11 19 9Q15 14 13 24M35 24Q40 11 29 9Q33 14 35 24', ash) +
    smile(22) +
    path('M17 18L21 17M27 17L31 18M18 28Q22 23 24 26Q26 23 30 28Q25 29 24 28Q23 29 18 28Z', ash),
  아들: portrait(honey, 'M13 22Q8 14 16 10L15 6L22 8Q26 5 31 6L29 9Q39 10 35 22L31 15L28 18L25 14Q23 18 16 18Z', spark(39, 13)),
  딸:
    oval(12, 27, 4, 10, taupe) +
    oval(36, 27, 4, 10, taupe) +
    portrait(peach, 'M13 23Q9 6 24 6Q38 6 35 23L31 17H23L21 13L20 17H15Z', ribbon(14, 12, lilac)),
  토끼:
    oval(18, 14, 3.8, 10, milk) +
    oval(30, 14, 3.8, 10, milk) +
    light(oval(18, 13, 1.4, 6, '#f8d8cb') + oval(30, 13, 1.4, 6, '#f8d8cb')) +
    head() +
    smile(26) +
    ribbon(31, 37, mint),
  강아지:
    head(skin) +
    path('M16 17Q11 9 7 26Q7 33 13 29Z M32 17Q37 9 41 26Q41 33 35 29Z', taupe) +
    smile(25) +
    light(oval(24, 27, 1.4, 0.9, ink)) +
    ribbon(24, 38, sky),
  고양이: cat(milk) + smile(25) + path('M7 27l7 1M8 31l6-1M41 27l-7 1M40 31l-6-1') + ribbon(24, 37, lilac),
  곰: ears('#d1ad8b') + head('#e7c5a5') + light(oval(24, 30, 5, 4, skin)) + smile(25) + ribbon(24, 38, mint),
  호랑이: ears(honey) + head('#f6d29b') + path('M21 15l3 5 3-5M11 24l5 2-4 1M37 24l-5 2 4 1', taupe) + smile(26) + spark(39, 33),
  거북이: oval(24, 24, 17, 14, mint) + path('M14 13L19 21M34 13L29 21M24 10v9') + oval(24, 28, 11, 11, '#dbebc3') + smile(27) + spark(36, 10),
  꽃: petals + spot(24, 24, 9.6, honey) + smile(23) + spark(38, 12),
  하트: path('M24 40C-8 18 15 3 24 17C33 3 56 18 24 40Z', '#f6c4bd') + smile(24) + spark(35, 11),
  별: path('M24 6L29 18L42 20L32 28L35 40L24 34L13 40L16 28L6 20L19 18Z', honey) + smile(24) + spark(36, 12),
  외계인: path('M18 18L14 9M30 18L34 9') + spot(14, 9, 2.5, mint) + spot(34, 9, 2.5, mint) + head(mint) + smile(26) + spark(24, 19),
  로봇:
    path('M24 16V9') +
    spot(24, 9, 2.6, honey) +
    oval(24, 26, 17, 6, mint) +
    '<rect x="11" y="15" width="26" height="22" rx="6" fill="#cae4ef"/><rect x="14" y="19" width="20" height="13" rx="5" fill="#fffefa"/>' +
    smile(24),
  번개볼: head(honey) + smile(27) + path('M25 5L18 16H24L22 22L31 12H26L30 5Z', milk) + spark(39, 20),
  반짝요정:
    oval(11, 23, 5, 11, milk) +
    oval(37, 23, 5, 11, milk) +
    oval(24, 26, 11, 13, lilac) +
    smile(26) +
    spark(24, 13) +
    spark(36, 9) +
    ribbon(24, 39, mint),
  판다: ears('#958a84') + head() + oval(19, 25, 3.6, 4, '#c2b8b2') + oval(29, 25, 3.6, 4, '#c2b8b2') + smile(25) + ribbon(24, 38, peach),
  병아리: path('M24 17Q14 5 24 11Q31 5 26 17', honey) + head('#ffedb7') + smile(25) + oval(24, 28, 2.5, 1.4, peach) + spark(38, 16),
  사과: path('M24 17Q22 5 34 7Q34 13 24 17Z', mint) + path('M24 17C4 7 10 44 24 38C38 44 44 7 24 17Z', '#f5bba7') + smile(26) + spark(13, 15),
  새싹: path('M24 19Q8 19 11 7Q24 7 24 19Q24 7 37 7Q37 19 24 19Z', mint) + oval(24, 28, 11.5, 11, milk) + smile(27) + spark(37, 22),
  달: path('M32 8C13 10 20 33 40 28C32 47 6 40 9 22Q12 5 32 8Z', honey) + smile(29, 21) + spark(32, 18) + spark(39, 12),
};
