// Sign-in, sidebar and page switching. "/?billing=<key>" is the admin portal, "/isp" the ISP portal.
const billingKey = new URLSearchParams(location.search).get('billing');
const role = billingKey === null ? 'isp' : 'staff';
const store = `nx-${role}-token`;
const app = $('#app');
let token = sessionStorage.getItem(store);
let views, current, me, timer;
let drawing = 0;
const cache = new Map(); // last copy of each page, shown at once while fresh data loads
let painted = '';

const call = async (path, opts = {}) => {
  try {
    return await api(`/${role}${path}`, { ...opts, token });
  } catch (err) {
    if (err.status === 401 && token) logout();
    throw err;
  }
};

async function copy(text) {
  // navigator.clipboard only works on https or localhost, so keep a fallback
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text }));
  area.select();
  document.execCommand('copy');
  area.remove();
}

function logout() {
  clearInterval(timer);
  cache.clear();
  closeModal();
  sessionStorage.removeItem(store);
  token = null;
  showLogin();
}

function showLogin() {
  const admin = role === 'staff';
  app.innerHTML = `<div class="auth"><aside><a class="logo" href="/"><i>N</i>NUTTERX BILLING SYSTEM</a>
      <div><h1>${admin ? 'Administration console' : 'Your hotspot business, in one place'}</h1>
      <ul>${(admin ? ['Manage every ISP account', 'Monitor routers and users', 'Add packages for any ISP']
    : ['Packages with speed limits', 'Voucher codes you can print', 'Live view of who is online']).map((t) => `<li>${t}</li>`).join('')}</ul></div>
      <span class="muted">${admin ? 'Authorised NUTTERX staff only.' : 'Need an account? Contact NUTTERX.'}</span></aside>
    <section><form id="login"><h1>${admin ? 'Admin sign in' : 'ISP sign in'}</h1><p class="muted">Enter your username and password.</p>
      <label>Username<input name="username" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <label><input type="checkbox" id="peek">Show password</label>
      <div class="error" role="alert"></div><button>Sign in</button>
      <p class="muted" style="margin-top:14px"><a href="/">← Back to the website</a></p></form></section></div>`;
  $('#peek').onchange = (e) => { $('[name=password]').type = e.target.checked ? 'text' : 'password'; };
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const { username, password } = formData(e.target);
    try {
      ({ token } = await api(`/${role}/login`, { method: 'POST', body: { username, password, ...(admin && { key: billingKey }) } }));
      sessionStorage.setItem(store, token);
      if (admin) sessionStorage.setItem('nx-billing-key', billingKey);
      start();
    } catch (err) { $('#login .error').textContent = err.message; }
  };
}

function shell() {
  let group = '';
  const links = Object.entries(views).filter(([, v]) => !v.hidden).map(([id, v]) => {
    const head = v.group !== group ? `<h4>${(group = v.group)}</h4>` : '';
    return `${head}<a class="nav" href="#/${id}" data-view="${id}">${icon(v.icon)}${v.title}</a>`;
  }).join('');
  app.innerHTML = `<div class="shell"><nav class="side"><a class="logo" href="/"><i>N</i>NUTTERX BILLING</a>${links}
      <div class="who"><div id="who"></div><button id="out">Sign out</button></div></nav>
    <div class="main">${me?.asAdmin ? `<div class="banner">You are viewing this ISP account as admin. <button class="small" id="back">Return to admin</button></div>` : ''}
      <header class="top"><button class="ghost small menu" id="menu" aria-label="Menu">☰</button><h1 id="title"></h1><span class="muted" id="sub"></span></header>
      <div class="content" id="view"></div></div><div class="shade"></div></div>`;
  whoami();
}

function whoami() {
  const name = role === 'staff' ? 'Administrator' : me.name;
  $('#who').textContent = name;
  $('#sub').textContent = role === 'staff' ? 'NUTTERX admin' : name;
}

const route = () => {
  const [name, ...params] = location.hash.slice(2).split('/'); // for example #/user/hotspot/<id>
  const id = name in views ? name : 'overview';
  return { id, params, view: views[id], at: `${id}/${params.join('/')}` };
};

// Change the page only when something is different, keeping the search text
function paint(html) {
  const box = $('#view');
  if (!box || html === painted) return;
  const search = $('#view .search')?.value || '';
  box.innerHTML = painted = html;
  if (search && $('#view .search')) { $('#view .search').value = search; filter($('#view .search')); }
}

// Redraw from data already on screen, for buttons that need no server
const repaint = () => { painted = ''; paint(current.local()); };

// Draw the current page. Background refreshes are silent and never interrupt typing.
async function draw(silent = false) {
  const { params, view, at } = route();
  const mine = ++drawing;
  try {
    const html = await view.render(...params);
    cache.set(at, html);
    if (mine !== drawing || !$('#view')) return;
    current = view;
    if (!silent) painted = '';
    paint(html);
  } catch (err) {
    if (!silent && token) toast(err.message, true);
  }
}

// Switching pages reacts immediately, then fills in fresh data
function go() {
  const { id, view, at } = route();
  closeModal();
  $('.shell').classList.remove('open');
  $('#title').textContent = view.title;
  document.querySelectorAll('.side a.nav').forEach((a) => a.classList.toggle('active', a.dataset.view === (view.parent || id)));
  current = view;
  painted = '';
  paint(cache.get(at) || '<div class="skeleton"></div><div class="skeleton tall"></div>');
  scrollTo(0, 0);
  return draw(true);
}

// Load the main lists in the background so the first visit is instant too
async function warm() {
  for (const id of role === 'staff' ? ['isps', 'packages', 'routers', 'sessions'] : ['active', 'routers', 'packages', 'clients', 'vouchers', 'customers']) {
    if (!token || cache.has(`${id}/`)) continue;
    try { cache.set(`${id}/`, await views[id].render()); } catch { return; }
  }
}

function filter(input) {
  const q = input.value.toLowerCase();
  input.closest('.card').querySelectorAll('tbody tr').forEach((row) => { row.hidden = !row.textContent.toLowerCase().includes(q); });
}

// After a change: redraw, and refresh the ISP's own details if asked
async function reload(refreshMe = false) {
  cache.clear();
  if (refreshMe && role === 'isp') { me = await call('/me'); whoami(); }
  await draw();
}

// Show that a button was pressed until its work is done
async function busy(button, work) {
  button?.classList.add('busy');
  try { await work(); } catch (err) { toast(err.message, true); } finally { button?.classList.remove('busy'); }
}

app.addEventListener('click', async (e) => {
  if (e.target.closest('#out')) return logout();
  if (e.target.closest('#menu')) return $('.shell').classList.toggle('open');
  if (e.target.closest('#back')) {
    sessionStorage.removeItem(store);
    const key = sessionStorage.getItem('nx-billing-key');
    return location.assign(key ? `/?billing=${encodeURIComponent(key)}#/isps` : '/');
  }
  if ($('.shell.open') && !e.target.closest('.side')) $('.shell').classList.remove('open');
  const button = e.target.closest('[data-do]');
  if (!button || button.classList.contains('busy')) return;
  await busy(button, () => current.actions[button.dataset.do]({ ...button.dataset }));
});
app.addEventListener('change', async (e) => {
  e.target.closest('[data-form]')?.setAttribute('data-dirty', '1'); // unsaved changes stop auto-refresh
  const name = e.target.dataset.change;
  if (!name) return;
  try { await current.changes[name]({ ...e.target.dataset }, e.target); } catch (err) { toast(err.message, true); }
});
app.addEventListener('input', (e) => {
  if (e.target.classList.contains('search')) return filter(e.target);
  const form = e.target.closest('[data-input]');
  if (form) { form.dataset.dirty = '1'; current.inputs[form.dataset.input](); }
});
app.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  await busy(e.submitter, () => current.forms[form.dataset.form](formData(form), form));
});
window.addEventListener('hashchange', () => { if (token && $('#view')) go(); });

async function start() {
  try {
    me = role === 'isp' ? await call('/me') : null;
  } catch (err) {
    return token ? logout() : undefined;
  }
  views = role === 'staff' ? staffViews(call, reload) : ispViews(call, () => me, reload, repaint);
  shell();
  await go();
  warm();
  clearInterval(timer);
  timer = setInterval(() => {
    const typing = document.activeElement?.matches('input:not([type=checkbox]),select,textarea');
    if (current?.live && !typing && !$('.overlay') && !$('#view [data-dirty]') && !document.hidden) draw(true);
  }, 5000);
}

token ? start() : showLogin();
