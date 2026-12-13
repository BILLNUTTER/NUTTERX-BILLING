// Staff portal when the address has ?billing=<key>, otherwise the ISP portal
const billingKey = new URLSearchParams(location.search).get('billing');
const role = billingKey === null ? 'isp' : 'staff';
const store = `nx-${role}-token`;
const app = $('#app');
let token = sessionStorage.getItem(store);
let timer;

const call = async (path, opts = {}) => {
  try {
    return await api(`/${role}${path}`, { ...opts, token });
  } catch (err) {
    if (err.status === 401 && token) logout();
    throw err;
  }
};

function logout() {
  clearInterval(timer);
  sessionStorage.removeItem(store);
  token = null;
  showLogin();
}

// Run a button or form action and report problems
async function act(fn) {
  const box = $('#msg');
  if (box) box.textContent = '';
  try { await fn(); } catch (err) { if ($('#msg')) $('#msg').textContent = err.message; else alert(err.message); }
}

const onSubmit = (id, fn) => $(id).addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  act(() => fn(Object.fromEntries(new FormData(form)), form));
});

const header = (sub) => `<header><div><b>NUTTERX BILLING SYSTEM</b> <span>${esc(sub)}</span></div>
  <button class="ghost" id="out">Sign out</button></header>`;
const stat = (label, value) => `<div class="card"><span class="muted">${label}</span><strong>${esc(value)}</strong></div>`;
const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;

function showLogin() {
  app.innerHTML = `<main class="narrow"><form class="card" id="login">
    <h1>NUTTERX BILLING SYSTEM</h1>
    <p class="muted">${role === 'staff' ? 'Staff portal' : 'ISP portal'}</p>
    <label>Username<input name="username" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <div class="error" id="msg"></div>
    <button>Sign in</button></form></main>`;
  onSubmit('#login', async (data) => {
    const body = role === 'staff' ? { ...data, key: billingKey } : data;
    ({ token } = await api(`/${role}/login`, { method: 'POST', body }));
    sessionStorage.setItem(store, token);
    start();
  });
}

/* ---------- Staff portal ---------- */
function staffShell() {
  app.innerHTML = `${header('Staff portal')}<main>
    <div class="stats" id="stats"></div>
    <form class="card" id="add"><h2>Add an ISP</h2><div class="row">
      <label>ISP name<input name="name" required></label>
      <label>Username<input name="username" required autocomplete="off"></label>
      <label>Password<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
      <button>Create ISP</button></div></form>
    <div class="error" id="msg"></div>
    <div class="card"><h2>ISPs</h2><div class="table" id="list"></div></div></main>`;
  onSubmit('#add', async (body, form) => {
    await call('/isps', { method: 'POST', body });
    form.reset();
    await staffRefresh();
  });
}

async function staffRefresh() {
  const { stats, isps } = await call('/overview');
  $('#stats').innerHTML = stat('ISPs', stats.isps) + stat('Routers online', `${stats.online} / ${stats.routers}`)
    + stat('Users connected', stats.activeUsers) + stat('All connections', stats.totalSessions);
  $('#list').innerHTML = isps.length ? `<table><tr><th>Name</th><th>Username</th><th>Routers</th><th>Status</th><th></th></tr>
    ${isps.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.username)}</td><td>${i.routers}</td>
      <td>${i.active ? badge('active', 'on') : badge('suspended', 'off')}</td>
      <td><button class="ghost" data-do="toggle" data-id="${i._id}" data-active="${i.active}">${i.active ? 'Suspend' : 'Activate'}</button>
      <button class="ghost" data-do="password" data-id="${i._id}">Reset password</button>
      <button class="ghost danger" data-do="delete" data-id="${i._id}">Delete</button></td></tr>`).join('')}</table>`
    : '<p class="muted">No ISPs yet. Create the first one above.</p>';
}

async function staffClick({ do: action, id, active }) {
  if (action === 'toggle') await call(`/isps/${id}`, { method: 'PATCH', body: { active: active !== 'true' } });
  if (action === 'password') {
    const password = prompt('New password (6+ characters)');
    if (!password) return;
    await call(`/isps/${id}`, { method: 'PATCH', body: { password } });
    alert('Password changed');
  }
  if (action === 'delete') {
    if (!confirm('Delete this ISP with all its routers and records?')) return;
    await call(`/isps/${id}`, { method: 'DELETE' });
  }
  await staffRefresh();
}

/* ---------- ISP portal ---------- */
let planLoaded = false;

function ispShell() {
  planLoaded = false;
  app.innerHTML = `${header('ISP portal')}<main>
    <div class="stats" id="stats"></div>
    <div class="error" id="msg"></div>
    <form class="card" id="plan"><h2>Captive portal test plan</h2><div class="row">
      <label>Plan name<input name="name" maxlength="40" required></label>
      <label>Free time (minutes)<input name="minutes" type="number" min="1" max="1440" required></label>
      <label>Wait before reuse (minutes, 0 = none)<input name="cooldownMinutes" type="number" min="0" max="43200" required></label>
    </div><label><input type="checkbox" name="enabled">Show on the captive portal</label>
    <button>Save plan</button> <span class="muted" id="saved"></span></form>
    <div class="card"><h2>MikroTik routers</h2>
      <form id="add"><div class="row">
        <label>Router name<input name="name" required></label>
        <label>Hotspot port (blank if hotspot already set up)<input name="hotspotPort" value="wlan1"></label>
        <button>Add router</button></div></form>
      <p class="muted">Do not choose the port or Wi-Fi you are using to manage the router: it moves to the hotspot network.</p>
      <div id="routers"></div></div>
    <div class="card"><h2>Users</h2><div class="table" id="sessions"></div></div></main>`;

  onSubmit('#plan', async (data) => {
    await call('/plan', { method: 'PUT', body: { ...data, minutes: Number(data.minutes), cooldownMinutes: Number(data.cooldownMinutes), enabled: data.enabled === 'on' } });
    $('#saved').textContent = 'Saved';
    setTimeout(() => { if ($('#saved')) $('#saved').textContent = ''; }, 2000);
  });
  onSubmit('#add', async (body, form) => {
    await call('/routers', { method: 'POST', body });
    form.reset();
    await ispRefresh();
  });
}

async function ispRefresh() {
  const { name, testPlan, routers, sessions } = await call('/overview');
  $('header span').textContent = name;
  if (!planLoaded) { // fill once so auto-refresh never overwrites what is being typed
    const f = $('#plan');
    ['name', 'minutes', 'cooldownMinutes'].forEach((k) => { f.elements[k].value = testPlan[k]; });
    f.elements.enabled.checked = testPlan.enabled;
    planLoaded = true;
  }
  $('#stats').innerHTML = stat('Routers online', `${routers.filter((r) => r.online).length} / ${routers.length}`)
    + stat('Users connected', sessions.filter((s) => s.status === 'active').length);

  $('#routers').innerHTML = routers.map((r) => `<div class="router">
    <b>${esc(r.name)}</b> ${r.online ? badge('online', 'on') : badge('offline', 'off')}
    <div class="muted">${r.hotspotPort ? `Hotspot port: ${esc(r.hotspotPort)}` : 'Uses existing hotspot'} · Last seen: ${when(r.lastSeen)}</div>
    <p class="muted">Paste this into the MikroTik terminal (Winbox → New Terminal). Keep it private.</p>
    <pre>${esc(r.command)}</pre>
    <button class="ghost" data-do="copy" data-text="${esc(r.command)}">Copy script</button>
    <a class="muted" href="${esc(r.portalPath)}" target="_blank">Preview captive portal</a>
    <button class="ghost danger" data-do="delrouter" data-id="${r.id}">Delete</button></div>`).join('')
    || '<p class="muted">No routers yet.</p>';

  $('#sessions').innerHTML = sessions.length ? `<table><tr><th>Device MAC</th><th>IP</th><th>Router</th><th>Status</th><th>Started</th><th>Ends</th><th></th></tr>
    ${sessions.map((s) => `<tr><td>${esc(s.mac)}</td><td>${esc(s.ip)}</td><td>${esc(s.router?.name)}</td>
      <td>${badge(s.status, s.status === 'active' ? 'on' : s.status === 'failed' ? 'off' : '')}</td>
      <td>${when(s.startedAt)}</td><td>${when(s.expiresAt)}</td>
      <td>${['active', 'pending'].includes(s.status) ? `<button class="ghost danger" data-do="kick" data-id="${s._id}">Disconnect</button>` : ''}</td></tr>`).join('')}</table>`
    : '<p class="muted">Nobody has connected yet.</p>';
}

async function copy(text) {
  // navigator.clipboard only works on https or localhost, so keep a fallback
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text }));
  area.select();
  document.execCommand('copy');
  area.remove();
}

async function ispClick({ do: action, id, text }, button) {
  if (action === 'copy') { await copy(text); button.textContent = 'Copied'; return; }
  if (action === 'delrouter') {
    if (!confirm('Delete this router?')) return;
    await call(`/routers/${id}`, { method: 'DELETE' });
  }
  if (action === 'kick') await call(`/sessions/${id}/disconnect`, { method: 'POST' });
  await ispRefresh();
}

/* ---------- Start ---------- */
app.addEventListener('click', (e) => {
  if (e.target.id === 'out') return logout();
  const button = e.target.closest('[data-do]');
  if (button) act(() => (role === 'staff' ? staffClick : ispClick)(button.dataset, button));
});

function start() {
  const [shell, refresh] = role === 'staff' ? [staffShell, staffRefresh] : [ispShell, ispRefresh];
  shell();
  act(refresh);
  clearInterval(timer);
  timer = setInterval(() => refresh().catch(() => {}), 5000);
}

token ? start() : showLogin();
