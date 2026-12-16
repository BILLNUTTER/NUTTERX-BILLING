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

// Choose columns and sizes so the packages are as large as the screen and their number allow
function fit() {
  const packs = $('.packs');
  if (!packs) return;
  const count = packs.children.length;
  const layout = theme.layout;
  const gap = layout === 'list' ? (count > 6 ? 7 : 11) : 12;
  const outer = (el) => el.offsetHeight + parseFloat(getComputedStyle(el).marginTop) + parseFloat(getComputedStyle(el).marginBottom);
  // height left after everything that is not a package
  const others = [...box.children].filter((el) => el.className !== 'middle').concat([...$('.middle').children].filter((el) => el !== packs));
  const free = innerHeight - $('.p-head').offsetHeight - others.reduce((sum, el) => sum + outer(el), 0)
    - parseFloat(getComputedStyle(packs).marginBottom) - ($('.portal>.foot').offsetHeight + 6) - 22;
  // circles and squares: three to a row, spread from one edge of the screen to the other.
  // Only when the screen is short are they made a little smaller, and the page scrolls if still needed.
  const cols = layout === 'list' ? 1 : 3;
  const rows = Math.ceil(count / cols);
  const rowGap = layout === 'list' ? gap : 10;
  const edge = Math.floor((packs.clientWidth - 2 * 12) / cols); // widest size with a small gap between neighbours
  const tall = Math.floor((free - rowGap * (rows - 1)) / rows);
  let best;
  if (layout === 'list') best = { w: packs.clientWidth, h: Math.max(42, Math.min(92, tall)) };
  else if (layout === 'circles') {
    best = { w: edge, h: edge }; // always the full width; a long list simply scrolls
  } else best = { w: edge, h: Math.max(Math.min(edge, tall), Math.floor(edge * 0.7)) };
  const font = layout === 'list' ? Math.min(16, best.h * 0.3) : Math.min(19, Math.min(best.w, best.h * 1.2) * 0.116);
  // keep the chosen number per row, also when the packages are smaller than the page is wide
  // the space left in each row is shared between the packages, so the row reaches both edges
  const across = layout === 'list' ? gap : Math.max(8, Math.floor((packs.clientWidth - cols * best.w) / (cols - 1)));
  packs.style.cssText = `--w:${best.w}px;--h:${best.h}px;--gap:${across}px;--rgap:${rowGap}px;--f:${Math.max(11, font).toFixed(1)}px`;
  if (count < cols && layout !== 'list') packs.style.setProperty('--gap', `${Math.min(across, 14)}px`); // one or two packages sit together in the middle
}
// the keyboard also changes the height; leave the packages alone while someone is typing
let width = innerWidth;
addEventListener('resize', () => {
  if (width === innerWidth && document.activeElement?.tagName === 'INPUT') return;
  width = innerWidth;
  fit();
});

function home(message = '') {
  const p = info.portal;
  const steps = p.showSteps ? p.steps.split('\n').filter(Boolean) : [];
  document.body.classList.toggle('many', info.packages.length > 6); // smaller header so more fits
  const items = info.packages.map((x, i) => `<button class="pkg" data-i="${i}">
      <span><b>${esc(x.name)}</b><small>${esc(duration(x.durationValue, x.durationUnit))}${x.devices > 1 ? ` · ${x.devices} devices` : ''}</small></span>
      <span><span class="price">${x.price ? esc(money(x.price, info.currency)) : 'Free'}</span>${x.price ? '' : '<span class="get">Connect free</span>'}</span></button>`).join('');
  show(`${steps.length ? `<div class="pbox steps"><h2>How to connect</h2><ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      ${info.phone ? `<p class="care">Customer care: ${esc(info.phone)}</p>` : ''}</div>` : ''}
    <div class="middle">${message ? `<div class="pbox center" role="alert"><b>${esc(message)}</b></div>` : ''}
    ${device || preview ? '' : '<div class="pbox center muted">Preview only: join the hotspot WiFi to connect.</div>'}
    ${items ? `<div class="packs ${theme.layout}">${items}</div>` : '<div class="pbox center">No packages are available right now.</div>'}
    ${p.showVoucher || info.packages.some((x) => x.devices > 1) ? `<form class="pbox" id="voucher"><label>Have a voucher or sharing code?
      <span class="code-row"><input name="code" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="Enter code" required>
      <button>Connect</button></span></label></form>` : ''}
    <form class="pbox" id="signin"><label>Sign in with your username and password
      <span class="code-row"><input name="username" autocomplete="off" autocapitalize="none" maxlength="20" placeholder="Username" required>
      <input name="pin" class="pin" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" placeholder="4 digits" required>
      <button>Sign in</button></span></label></form>
    ${!steps.length && info.phone ? `<p class="center muted">Need help? Call ${esc(info.phone)}</p>` : ''}</div>`);
  fit();

  if (preview) return;
  box.querySelectorAll('.pkg').forEach((b) => {
    b.onclick = () => {
      const x = info.packages[b.dataset.i];
      if (x.price) return sheet(x);
      b.querySelector('.get').textContent = 'Connecting…';
      start(b, 'connect', { package: x.id });
    };
  });
  $('#signin').onsubmit = (e) => { e.preventDefault(); start(e.submitter, 'signin', { username: e.target.elements.username.value, pin: e.target.elements.pin.value }); };
  if ($('#voucher')) $('#voucher').onsubmit = (e) => { e.preventDefault(); start(e.submitter, 'voucher', { code: e.target.elements.code.value }); };
}

async function start(button, path, body) {
  acted = true;
  button.disabled = true;
  button.classList.add('busy');
  try {
    const session = await post(path, body);
    // the router needs a few seconds to pick up a reconnect
    follow(session);
    if (path === 'reconnect' && session.status === 'active') settle(session, 0);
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
let waitingSince = 0;
function follow(s, leaveAfter = 0) {
  if (s.status === 'pending') {
    waitingSince ||= Date.now();
    if (Date.now() - waitingSince > 40000) { waitingSince = 0; return home('The router did not answer. Please try again.'); }
    card('<div class="spin"></div><h2>Connecting you…</h2><p class="muted">This takes a few seconds.</p>');
    leave = setTimeout(async () => {
      try { follow(await api(`/portal/${key}/session/${s.id}`), 3000); } catch { follow(s); }
    }, 1500);
  } else if (s.status === 'active') {
    waitingSince = 0;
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
      if (!$('#left')) return clearInterval(ticker); // the screen has changed
      $('#left').textContent = clock(secs);
      if (!secs) home('Your time is over. Choose a package to continue.');
    };
    tick();
    if (end > Date.now()) {
      ticker = setInterval(tick, 1000);
      if (leaveAfter) leave = setTimeout(() => location.assign(onlineUrl), leaveAfter);
    }
  } else {
    waitingSince = 0;
    home(s.status === 'failed' ? 'Could not connect. Please try again.' : 'Your session has ended.');
  }
}

// The data comes inside the page. If it did not (slow database), ask for it, again and again if needed.
function begin() {
  paint();
  const { session } = info;
  // a connection whose time is over is not a connection: show the packages
  const over = session && session.status === 'active' && new Date(session.expiresAt) <= new Date(session.now);
  if (!session || over) home();
  else if (session.status === 'active' && device) resume(session);
  else follow(session);
}

async function fetchOffer(tries = 0) {
  card('<div class="spin"></div><h2>Opening the WiFi page…</h2>');
  try {
    info = await api(`/portal/${key}${mac ? `?mac=${encodeURIComponent(mac)}` : ''}`);
    begin();
  } catch (err) {
    if (err.status === 404) return card(`<p>${esc(err.message)}</p>`);
    if (tries < 2) return setTimeout(() => fetchOffer(tries + 1), 1500);
    card(`<h2>Could not open the WiFi page</h2><p class="muted">Check that you are connected to the WiFi network.</p><button id="retry">Try again</button>`);
    $('#retry').onclick = () => fetchOffer();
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
} else if (window.OFFER?.error) {
  card(`<p>${esc(window.OFFER.error)}</p>`);
} else if (window.OFFER) {
  info = window.OFFER;
  begin();
} else if (q.get('r')) {
  fetchOffer();
} else {
  card('<p>Join the WiFi network, then open any website to reach this page.</p>');
}

// Someone with time left is put back online by itself
function resume(session) {
  const stamp = `nx-resumed-${session.id}`;
  let recently = false; // the sign-in page came back at once: show the time left, do not loop
  try {
    recently = Date.now() - Number(sessionStorage.getItem(stamp)) < 40000;
    sessionStorage.setItem(stamp, Date.now());
  } catch { /* storage off */ }
  if (recently) return follow(session);
  follow(session);
  post('reconnect', {}).then((fresh) => settle(fresh, 0)).catch((err) => home(err.message));
}

// Wait until the router has taken the instruction, then let the phone move on. Never longer than 25 seconds.
function settle(s, waited) {
  if (!$('#left')) return; // the customer chose something else
  if (!s.queued) { leave = setTimeout(() => location.assign(onlineUrl), 1500); return; }
  if (waited > 25000) return; // stay here: the time left and a Reconnect button are shown
  leave = setTimeout(async () => {
    try { settle(await api(`/portal/${key}/session/${s.id}`), waited + 1500); } catch { settle(s, waited + 1500); }
  }, 1500);
}

// Whatever goes wrong, the screen is never left empty
setTimeout(() => { if (!preview && info && !box.children.length) home(); }, 4000);
addEventListener('error', () => { if (!preview && info && !box.children.length) home(); });
