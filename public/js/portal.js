const q = new URLSearchParams(location.search);
const key = encodeURIComponent(q.get('r') || '');
const mac = q.get('mac') || '';
const ip = q.get('ip') || '';
const device = !!(mac && ip);
const box = $('#box');
let info, ticker, leave;

// Loading an outside page makes the phone notice it is online and leave the sign-in screen
const onlineUrl = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
  ? 'http://captive.apple.com/hotspot-detect.html'
  : 'http://www.google.com/';

function show(html) { clearInterval(ticker); clearTimeout(leave); box.innerHTML = html; }
const card = (html) => show(`<div class="card center">${html}</div>`);
const post = (path, body) => api(`/portal/${key}/${path}`, { method: 'POST', body: { ...body, mac, ip } });

function home(message = '') {
  const items = info.packages.map((p) => `<div class="card pkg"><div><b>${esc(p.name)}</b>
      <span class="muted">${esc(duration(p.durationValue, p.durationUnit))} · ${esc(speed(p.downMbps, p.upMbps))}</span></div>
      <div><span class="price">${p.price ? esc(money(p.price, info.currency)) : 'Free'}</span>
      ${p.price
    ? (info.portal.showVoucher ? '<button class="small ghost" data-voucher>Use voucher</button>' : '<span class="badge warn">Payment coming soon</span>')
    : `<button class="small" data-package="${esc(p.id)}">Connect free</button>`}</div></div>`).join('');
  show(`${message ? `<div class="card center error" role="alert">${esc(message)}</div>` : ''}
    ${device ? '' : '<div class="card center muted">Preview only: join the hotspot WiFi to connect.</div>'}
    ${items || '<div class="card center">No packages are available right now.</div>'}
    ${info.portal.showVoucher ? `<form class="card" id="voucher"><label>Have a voucher code?
      <input name="code" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="Enter code" required></label>
      <button style="width:100%">Connect with voucher</button></form>` : ''}`);

  box.querySelectorAll('[data-package]').forEach((b) => { b.onclick = () => start(b, 'connect', { package: b.dataset.package }); });
  box.querySelectorAll('[data-voucher]').forEach((b) => { b.onclick = () => { $('#voucher input').focus(); $('#voucher').scrollIntoView(); }; });
  if ($('#voucher')) $('#voucher').onsubmit = (e) => { e.preventDefault(); start(e.submitter, 'voucher', { code: e.target.elements.code.value }); };
}

async function start(button, path, body) {
  button.disabled = true;
  try {
    const session = await post(path, body);
    // the router needs a few seconds to pick up a reconnect
    follow(session, path === 'reconnect' && session.status === 'active' ? 8000 : 0);
  }
  catch (err) { home(err.message); }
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
    }, 2000);
  } else if (s.status === 'active') {
    // use the server's clock so a wrong phone clock does not matter
    const end = Date.now() + (new Date(s.expiresAt) - new Date(s.now));
    card(`<div class="tick">✓</div><h2>Connected successfully</h2><p class="muted">${esc(s.packageName)}</p>
      <div class="timer" id="left"></div><p class="muted">Time remaining</p>
      <a class="btn" href="${onlineUrl}">Start browsing</a>
      ${device ? '<button class="ghost" id="again">No internet? Reconnect</button>' : ''}`);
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

(async () => {
  try {
    info = await api(`/portal/${key}?mac=${encodeURIComponent(mac)}`);
    document.documentElement.style.setProperty('--accent', info.portal.color);
    document.documentElement.style.setProperty('--accent-dark', info.portal.color);
    document.title = `${info.isp} WiFi`;
    $('#name').textContent = info.isp;
    $('#welcome').textContent = info.portal.welcome;
    $('#support').textContent = info.phone ? `Need help? Call ${info.phone}` : '';
    info.session ? follow(info.session) : home();
  } catch (err) { card(`<p class="error">${esc(err.message)}</p>`); }
})();
