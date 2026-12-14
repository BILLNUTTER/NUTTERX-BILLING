const q = new URLSearchParams(location.search);
const key = encodeURIComponent(q.get('r') || '');
const mac = q.get('mac') || '';
const ip = q.get('ip') || '';
const preview = q.has('preview'); // shown inside the dashboard, nothing is sent to the server
const device = !!(mac && ip);
const box = $('#box');
let info, ticker, leave, theme;
let acted = false; // the customer has already pressed something

// Loading an outside page makes the phone notice it is online and leave the sign-in screen
const onlineUrl = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
  ? 'http://captive.apple.com/hotspot-detect.html'
  : 'http://www.google.com/';

function show(html) { clearInterval(ticker); clearTimeout(leave); closeSheet(); box.innerHTML = html; }
const card = (html) => show(`<div class="pbox center">${html}</div>`);
const post = (path, body) => api(`/portal/${key}/${path}`, { method: 'POST', body: { ...body, mac, ip } });

function paint() {
  const p = info.portal;
  theme = THEMES.find((t) => t.id === p.theme) || THEMES[THEMES.length - 1];
  document.body.className = `pt t-${theme.id}`;
  document.body.style.setProperty('--accent', p.color);
  document.title = `${info.isp} WiFi`;
  $('#name').textContent = p.title || info.isp;
  $('#welcome').textContent = p.welcome;
}

const closeSheet = () => $('.sheet')?.remove();
// Paid packages: enter a voucher for now
function sheet(pkg) {
  closeSheet();
  const price = money(pkg.price, info.currency);
  const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'sheet' }));
  el.innerHTML = info.portal.showVoucher
    ? `<form><h2>${esc(pkg.name)} · ${esc(price)}</h2><p class="muted">Pay ${esc(price)} to get a code, then enter it here.</p>
        <label>Voucher code<input name="code" autocomplete="off" autocapitalize="characters" maxlength="12" required></label>
        <button>Connect</button><button type="button" class="ghost" data-close>Cancel</button></form>`
    : `<div><h2>${esc(pkg.name)} · ${esc(price)}</h2><p>Online payment is coming soon.${info.phone ? ` Call ${esc(info.phone)}.` : ''}</p>
        <button type="button" class="ghost" data-close>Close</button></div>`;
  el.onclick = (e) => { if (e.target === el || e.target.closest('[data-close]')) closeSheet(); };
  const form = $('form', el);
  if (form) form.onsubmit = (e) => { e.preventDefault(); start(e.submitter, 'voucher', { code: form.elements.code.value }); };
  $('input', el)?.focus();
}

// Share the packages over rows that are always full: 5 become 3+2, 10 become 3+3+2+2.
// The page is a grid of 6 columns, so the answer is how many columns each package takes.
function rowsOf(count, perRow) {
  const rows = Math.ceil(count / perRow);
  const spans = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.floor(count / rows) + (r < count % rows ? 1 : 0);
    for (let i = 0; i < inRow; i++) spans.push(6 / inRow);
  }
  return { rows, spans, widest: Math.ceil(count / rows) };
}

function home(message = '') {
  const p = info.portal;
  const steps = p.showSteps ? p.steps.split('\n').filter(Boolean) : [];
  // up to three packages get a full row each, so the screen is not left half empty
  const grid = rowsOf(info.packages.length, info.packages.length <= 3 ? 1 : { circles: 3, tiles: 2, list: 1 }[theme.layout]);
  document.body.classList.toggle('many', info.packages.length > 6); // smaller header so more fits
  const items = info.packages.map((x, i) => `<button class="pkg" data-i="${i}" style="grid-column:span ${grid.spans[i]}">
      <span><b>${esc(x.name)}</b><small>${esc(duration(x.durationValue, x.durationUnit))}${x.downMbps ? ` · ${x.downMbps} Mbps` : ''}${x.devices > 1 ? ` · ${x.devices} devices` : ''}</small></span>
      <span><span class="price">${x.price ? esc(money(x.price, info.currency)) : 'Free'}</span>${x.price ? '' : '<span class="get">Connect free</span>'}</span></button>`).join('');
  show(`${message ? `<div class="pbox center" role="alert"><b>${esc(message)}</b></div>` : ''}
    ${device || preview ? '' : '<div class="pbox center muted">Preview only: join the hotspot WiFi to connect.</div>'}
    ${steps.length ? `<div class="pbox steps"><h2>How to connect</h2><ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      ${info.phone ? `<p class="care">Customer care: ${esc(info.phone)}</p>` : ''}</div>` : ''}
    ${items ? `<div class="packs ${theme.layout}" style="--rows:${grid.rows};--cols:${grid.widest}">${items}</div>` : '<div class="pbox center">No packages are available right now.</div>'}
    ${p.showVoucher || info.packages.some((x) => x.devices > 1) ? `<form class="pbox" id="voucher"><label>Have a voucher or sharing code?
      <span class="code-row"><input name="code" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="Enter code" required>
      <button>Connect</button></span></label></form>` : ''}
    ${!steps.length && info.phone ? `<p class="center muted">Need help? Call ${esc(info.phone)}</p>` : ''}`);

  if (preview) return;
  box.querySelectorAll('.pkg').forEach((b) => {
    b.onclick = () => {
      const x = info.packages[b.dataset.i];
      if (x.price) return sheet(x);
      b.querySelector('.get').textContent = 'Connecting…';
      start(b, 'connect', { package: x.id });
    };
  });
  if ($('#voucher')) $('#voucher').onsubmit = (e) => { e.preventDefault(); start(e.submitter, 'voucher', { code: e.target.elements.code.value }); };
}

async function start(button, path, body) {
  acted = true;
  button.disabled = true;
  button.classList.add('busy');
  try {
    const session = await post(path, body);
    // the router needs a few seconds to pick up a reconnect
    follow(session, path === 'reconnect' && session.status === 'active' ? 8000 : 0);
  } catch (err) { home(err.message); }
}

const clock = (secs) => {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, '0');
  if (d) return `${d}d ${h}h ${m}m`;
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

// leaveAfter (ms) is set only right after connecting, so reopening this page just shows the time left
function follow(s, leaveAfter = 0) {
  if (s.status === 'pending') {
    card('<div class="spin"></div><h2>Connecting you…</h2><p class="muted">This takes a few seconds.</p>');
    leave = setTimeout(async () => {
      try { follow(await api(`/portal/${key}/session/${s.id}`), 3000); } catch { follow(s); }
    }, 1500);
  } else if (s.status === 'active') {
    // use the server's clock so a wrong phone clock does not matter
    const end = Date.now() + (new Date(s.expiresAt) - new Date(s.now));
    card(`<div class="tick">✓</div><h2>Connected successfully</h2><p class="muted">${esc(s.packageName)}</p>
      <div class="timer" id="left"></div><p class="muted">Time remaining</p>
      <a class="btn" href="${onlineUrl}">Start browsing</a>
      ${s.joinCode ? `<p class="muted">To add another device, join this WiFi on it and enter</p><p class="code">${esc(s.joinCode)}</p><p class="muted">${s.used} of ${s.devices} devices connected</p>` : ''}
      ${device ? '<button class="ghost" id="change">Choose another package</button><button class="ghost" id="again">No internet? Reconnect</button>' : ''}`);
    if ($('#change')) $('#change').onclick = () => home('A new package replaces the one you have now.');
    if ($('#again')) $('#again').onclick = (e) => start(e.target, 'reconnect', {});
    const tick = () => {
      const secs = Math.max(0, Math.round((end - Date.now()) / 1000));
      $('#left').textContent = clock(secs);
      if (!secs) home('Your time is over. Choose a package to continue.');
    };
    tick();
    if (end > Date.now()) {
      ticker = setInterval(tick, 1000);
      if (leaveAfter) leave = setTimeout(() => location.assign(onlineUrl), leaveAfter);
    }
  } else {
    home(s.status === 'failed' ? 'Could not connect. Please try again.' : 'Your session has ended.');
  }
}

if (preview) {
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data?.portal) return;
    info = e.data;
    paint();
    home();
  });
  parent.postMessage('portal-ready', location.origin);
} else {
  (async () => {
    // show the packages seen last time at once, then update them
    const stored = `nx-portal-${key}`;
    let before = '';
    try {
      before = localStorage.getItem(stored) || '';
      if (before) { info = JSON.parse(before); paint(); home(); }
    } catch { before = ''; }
    try {
      const fresh = await api(`/portal/${key}?mac=${encodeURIComponent(mac)}`);
      const { session, ...offer } = fresh;
      info = fresh;
      try { localStorage.setItem(stored, JSON.stringify(offer)); } catch { /* storage off */ }
      if (acted) return;
      if (session) { paint(); follow(session); }
      else if (JSON.stringify(offer) !== before && !$('#voucher input')?.value && !$('.sheet')) { paint(); home(); }
    } catch (err) { if (!before) card(`<p>${esc(err.message)}</p>`); }
  })();
}
