/* Greetings, holidays and seasonal decorations for the dashboard */
const Season = (() => {
  // Easter Sunday (Western), so Good Friday to Easter Monday can be marked
  const easter = (y) => {
    const a = y % 19; const b = Math.floor(y / 100); const c = y % 100; const d = Math.floor(b / 4); const e = b % 4;
    const f = Math.floor((b + 8) / 25); const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7; const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  };
  const SEASONS = [
    [[11, 12, 1], 'Short rains season. Keep an eye on power and your routers.'],
    [[0, 1], 'Dry, warm weeks. Busy evenings for hotspot clients.'],
    [[2, 3, 4], 'Long rains season. Check your outdoor routers and antennas.'],
    [[5, 6, 7, 8], 'Cool, dry months. Steady usage across the day.'],
    [[9, 10], 'Short rains are starting. Keep an eye on power and your routers.'],
  ];
  const seasonLine = (month) => (SEASONS.find(([m]) => m.includes(month)) || SEASONS[0])[1];

  function occasion(now = new Date()) {
    const m = now.getMonth() + 1; const d = now.getDate(); const y = now.getFullYear();
    const day = Math.floor((new Date(y, m - 1, d) - new Date(y, 0, 1)) / 86400000);
    const out = { key: '', name: '', wish: '', sub: seasonLine(m - 1), hat: '', fx: '', lights: false, icons: '' };
    // the festive season, 1 December to 5 January
    if (m === 12 && d <= 26) Object.assign(out, { key: 'festive', name: 'Festive season', wish: 'Happy festive season', sub: 'Busy weeks ahead: families are home and streaming. Check that your packages are ready.', hat: 'santa', fx: 'snow', lights: true, icons: '🎄 🎁 ⭐' });
    if (m === 12 && d >= 24 && d <= 26) Object.assign(out, { key: 'christmas', name: 'Christmas', wish: d === 26 ? 'Happy Boxing Day' : 'Merry Christmas', sub: 'Thank you for keeping your community connected this Christmas.', icons: '🎅 🎄 🎁 🔔' });
    if ((m === 12 && d >= 27) || (m === 1 && d <= 5)) Object.assign(out, { key: 'newyear', name: 'New Year', wish: 'Happy New Year', sub: 'A fresh start. Review last year in Analytics and set this year\u2019s targets.', hat: 'party', fx: 'confetti', lights: true, icons: '🎆 🥂 ✨' });
    if (m === 12 && d === 31) Object.assign(out, { key: 'nye', wish: 'Happy New Year\u2019s Eve', icons: '🎆 🥂 🕛' });
    if (m === 12 && d === 12) Object.assign(out, { key: 'jamhuri', name: 'Jamhuri Day', wish: 'Happy Jamhuri Day', sub: 'Celebrating Kenya\u2019s independence and republic.', fx: 'flag', icons: '🇰🇪' });
    if (m === 6 && d === 1) Object.assign(out, { key: 'madaraka', name: 'Madaraka Day', wish: 'Happy Madaraka Day', sub: 'Celebrating Kenya\u2019s self-rule.', fx: 'flag', icons: '🇰🇪' });
    if (m === 10 && d === 20) Object.assign(out, { key: 'mashujaa', name: 'Mashujaa Day', wish: 'Happy Mashujaa Day', sub: 'Honouring Kenya\u2019s heroes.', fx: 'flag', icons: '🇰🇪' });
    if (m === 5 && d === 1) Object.assign(out, { key: 'labour', name: 'Labour Day', wish: 'Happy Labour Day', sub: 'Thank you to everyone who keeps your network running.', fx: 'confetti', icons: '🛠️' });
    if (m === 3 && d === 8) Object.assign(out, { key: 'women', name: 'Women\u2019s Day', wish: 'Happy International Women\u2019s Day', sub: 'Celebrating the women who build and connect communities.', fx: 'confetti', icons: '💜 🌸' });
    if (m === 2 && d === 14) Object.assign(out, { key: 'valentine', name: 'Valentine\u2019s Day', wish: 'Happy Valentine\u2019s Day', sub: 'Plenty of video calls tonight. Your clients will want a fast connection.', fx: 'hearts', icons: '❤️ 💐' });
    const ez = easter(y); const off = Math.round((new Date(y, m - 1, d) - ez) / 86400000);
    if (off >= -2 && off <= 1) Object.assign(out, { key: 'easter', name: 'Easter', wish: off === -2 ? 'Blessed Good Friday' : off === 1 ? 'Happy Easter Monday' : 'Happy Easter', sub: 'A long weekend: expect more evening and streaming traffic.', fx: 'confetti', icons: '🐣 🌷 🥚' });
    out.day = day;
    return out;
  }

  const part = (h) => (h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');
  // "Good morning, Kasarani Net" plus the holiday wish when there is one
  function greeting(name, now = new Date()) {
    const o = occasion(now);
    return { ...o, hello: `${part(now.getHours())}, ${name}`, headline: o.wish ? `${o.wish}!` : '' };
  }

  // falling or floating pieces behind the page
  const KINDS = {
    snow: { chars: ['❄', '❅', '❆'], cls: 'fall', n: 42 },
    confetti: { colors: ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'], cls: 'fall', n: 40 },
    flag: { colors: ['#111827', '#bb0000', '#006600', '#ffffff'], cls: 'fall', n: 40 },
    hearts: { chars: ['❤', '♥', '💗'], cls: 'rise', n: 26 },
  };
  let layer = null; let kind = '';
  function fx(next) {
    if (next === kind) return;
    kind = next;
    layer?.remove(); layer = null;
    const k = KINDS[next]; if (!k || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    layer = document.createElement('div'); layer.id = 'fx'; layer.className = `fx ${k.cls} ${next}`; layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < k.n; i++) {
      const p = document.createElement('i');
      const s = 11 + Math.random() * 16;
      p.style.cssText = `left:${Math.random() * 100}%;font-size:${s}px;width:${k.colors ? s * 0.55 : 'auto'};height:${k.colors ? s : 'auto'};animation-duration:${7 + Math.random() * 9}s;animation-delay:${-Math.random() * 14}s;--dx:${(Math.random() * 80 - 40).toFixed(0)}px;opacity:${0.55 + Math.random() * 0.4}`;
      if (k.chars) p.textContent = k.chars[i % k.chars.length];
      else { const c = k.colors[i % k.colors.length]; p.style.background = c; if (c === '#ffffff') p.style.boxShadow = '0 0 0 1px #cbd5d1'; }
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
  }
  return { occasion, greeting, fx };
})();
