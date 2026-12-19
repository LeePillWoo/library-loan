// 마스코트: 책을 펼쳐 든 작은 토끼 "콩이". 직접 그린 SVG (외부 이미지 없음).
// mood: read(책 읽기) / happy(찾았어요) / sleepy(없어요·기다려요)
export function mascot(mood: 'read' | 'happy' | 'sleepy' = 'read', size = 120): string {
  const eyes =
    mood === 'sleepy'
      ? '<path d="M47 63q4 3 8 0M73 63q4 3 8 0" stroke="#5b3a4a" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
      : mood === 'happy'
        ? '<path d="M47 64q4-5 8 0M73 64q4-5 8 0" stroke="#5b3a4a" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
        : '<circle cx="51" cy="63" r="3.6" fill="#5b3a4a"/><circle cx="77" cy="63" r="3.6" fill="#5b3a4a"/><circle cx="52.2" cy="61.8" r="1.1" fill="#fff"/><circle cx="78.2" cy="61.8" r="1.1" fill="#fff"/>';
  return `<svg class="mascot" width="${size}" height="${size}" viewBox="0 0 128 128" role="img" aria-label="책 읽는 토끼">
  <ellipse cx="64" cy="120" rx="36" ry="5" fill="#000" opacity=".08"/>
  <g transform="rotate(-8 44 30)"><rect x="34" y="4" width="18" height="44" rx="9" fill="#fff"/><rect x="39" y="10" width="8" height="32" rx="4" fill="#ffc8d4"/></g>
  <g transform="rotate(8 84 30)"><rect x="76" y="4" width="18" height="44" rx="9" fill="#fff"/><rect x="81" y="10" width="8" height="32" rx="4" fill="#ffc8d4"/></g>
  <ellipse cx="64" cy="92" rx="34" ry="28" fill="#fff"/>
  <circle cx="64" cy="62" r="30" fill="#fff"/>
  ${eyes}
  <ellipse cx="44" cy="72" rx="5.5" ry="3.5" fill="#ffb3c3" opacity=".9"/>
  <ellipse cx="84" cy="72" rx="5.5" ry="3.5" fill="#ffb3c3" opacity=".9"/>
  <path d="M60 70q4 4 8 0" stroke="#5b3a4a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <path d="M30 88l34 6 34-6v26l-34 6-34-6z" fill="#b9a7f0"/>
  <path d="M34 90l30 5v22l-30-5z" fill="#fffaf5"/>
  <path d="M94 90l-30 5v22l30-5z" fill="#fff3ec"/>
  <path d="M40 97l18 3M40 103l18 3M70 100l18-3M70 106l18-3" stroke="#e9c9d3" stroke-width="2" stroke-linecap="round"/>
  <circle cx="34" cy="100" r="7" fill="#fff"/><circle cx="94" cy="100" r="7" fill="#fff"/>
</svg>`;
}
