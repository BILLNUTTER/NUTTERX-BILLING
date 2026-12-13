const q = new URLSearchParams(location.search);
const key = encodeURIComponent(q.get('r') || '');
const mac = q.get('mac') || '';
const ip = q.get('ip') || '';
const box = $('#box');
let info, ticker, leave;

function show(html) { clearInterval(ticker); clearTimeout(leave); box.innerHTML = `<h1>${esc(info?.isp || 'NUTTERX WiFi')}</h1>${html}`; }

function home(message = '') {
  if (!info.plan) return show('<p>No free plan is available right now.</p>');
  show(`<h2>${esc(info.plan.name)}</h2><div class="timer">${info.plan.minutes} min</div>
    <p class="muted">Free internet access</p><div class="error">${esc(message)}</div>
    <button id="go">Connect free</button>
    ${mac && ip ? '' : '<p class="muted">Preview only: join the hotspot WiFi to connect.</p>'}`);
  $('#go').onclick = async () => {
    $('#go').disabled = true;
    try { follow(await api(`/portal/${key}/connect`, { method: 'POST', body: { mac, ip } })); }
    catch (err) { home(err.message); }
  };
}

// Loading an outside page makes the phone notice it is online and leave the sign-in screen
const onlineUrl = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
  ? 'http://captive.apple.com/hotspot-detect.html'
  : 'http://www.google.com/';

// justConnected is true only right after connecting, so reopening this page just shows the time left
function follow(s, justConnected = false) {
  if (s.status === 'pending') {
    show('<p>Connecting you…</p><p class="muted">This takes a few seconds.</p>');
    setTimeout(async () => {
      try { follow(await api(`/portal/${key}/session/${s.id}`), true); } catch { follow(s); }
    }, 2000);
  } else if (s.status === 'active') {
    // use the server's clock so a wrong phone clock does not matter
    const end = Date.now() + (new Date(s.expiresAt) - new Date(s.now));
    show(`<p class="badge on">✓ Connected successfully</p><div class="timer" id="left"></div>
      <p class="muted">Time remaining</p><p><a href="${onlineUrl}">Start browsing</a></p>`);
    if (justConnected) leave = setTimeout(() => location.assign(onlineUrl), 3000);
    const tick = () => {
      const secs = Math.max(0, Math.round((end - Date.now()) / 1000));
      $('#left').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      if (!secs) home('Your free time is over.');
    };
    tick();
    if (end > Date.now()) ticker = setInterval(tick, 1000);
  } else {
    home(s.status === 'failed' ? 'Could not connect. Please try again.' : 'Your session has ended.');
  }
}

(async () => {
  try {
    info = await api(`/portal/${key}?mac=${encodeURIComponent(mac)}`);
    info.session ? follow(info.session) : home();
  } catch (err) { show(`<p class="error">${esc(err.message)}</p>`); }
})();