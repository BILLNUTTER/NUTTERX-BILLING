// Sign-in, sidebar and page switching.
// Admin: "/?billing=<key>". Each ISP: "/<username>" (or its subdomain). "/isp" finds an ISP's page.
const billingKey = new URLSearchParams(location.search).get('billing');
const role = billingKey === null ? 'isp' : 'staff';
const pathName = decodeURIComponent(location.pathname.split('/')[1] || '').toLowerCase();
const slug = role === 'staff' ? '' : $('meta[name=isp]').content || (['isp', 'app.html'].includes(pathName) ? '' : pathName);
// ISPs get clean addresses such as /nutterx/portal; the admin portal keeps its key in the address, so it keeps #/pages
const first = decodeURIComponent(location.pathname.split('/')[1] || '').toLowerCase();
const BASE = role === 'staff' ? null : (first && ['isp', slug].includes(first) ? `/${location.pathname.split('/')[1]}` : '');
const where = () => (BASE === null ? location.hash.slice(1) : location.pathname.slice(BASE.length)) || '/';
const hrefOf = (path) => (BASE === null ? `#${path}` : `${BASE}${path}`);
const fixLinks = (root) => {
  if (BASE === null) return;
  root.querySelectorAll('a[href^="#/"]').forEach((a) => { a.dataset.nav = a.getAttribute('href').slice(1); a.setAttribute('href', hrefOf(a.dataset.nav)); });
};
function nav(path, replace = false) {
  if (BASE === null) { location.hash = path; return; }
  history[replace ? 'replaceState' : 'pushState']({}, '', hrefOf(path));
  if (token && $('#view')) go();
}
window.nav = nav; window.where = where;
// addresses from before, such as /nutterx#/portal, become /nutterx/portal
if (BASE !== null && location.hash.startsWith('#/')) history.replaceState({}, '', hrefOf(location.hash.slice(1)));
// the newest version that has something to tell this kind of account
const newest = () => RELEASES.find((r) => notesFor(r, role === 'staff' ? 'admin' : 'isp').length) || RELEASES[0];
const store = role === 'staff' ? 'nx-staff-token' : `nx-isp-${slug}-token`;
const app = $('#app');
let token = sessionStorage.getItem(store);
let views, current, me, timer;
let drawing = 0;
let painted = '';

/* The last answer for each page is kept, so a section can be shown before the server replies */
let answers = new Map();
let peeking = false; // true while drawing from kept answers only
const cacheKey = () => `nx-cache-${(token || '').slice(-16)}`;
function loadAnswers() {
  try { answers = new Map(Object.entries(JSON.parse(sessionStorage.getItem(cacheKey())) || {})); } catch { answers = new Map(); }
}
function keep() {
  // PPPoE passwords and large history pages stay out of storage
  const stored = [...answers].filter(([path]) => !/clients|profile-of|statement/.test(path));
  try { sessionStorage.setItem(cacheKey(), JSON.stringify(Object.fromEntries(stored))); } catch { /* storage full or off */ }
}

const call = async (path, opts = {}) => {
  const read = !opts.method;
  if (peeking) {
    if (read && answers.has(path)) return answers.get(path);
    throw new Error('not loaded yet');
  }
  const used = token;
  try {
    const result = await api(`/${role}${path}`, { ...opts, token });
    if (read && used === token) { answers.set(path, result); keep(); }
    return result;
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
  closeModal();
  sessionStorage.removeItem(cacheKey());
  sessionStorage.removeItem(store);
  answers.clear();
  token = null;
  me = null;
  showLogin();
}

/* Sign in */
const logo = '<a class="logo" href="/"><i>N</i>NUTTERX BILLING SYSTEM</a>';
function authPage(title, about, form) {
  app.innerHTML = `<div class="auth"><div class="auth-card">
    <aside>${logo}<div><h1>${title.side}</h1><ul>${title.points.map((t) => `<li>${t}</li>`).join('')}</ul></div><span>${about}</span></aside>
    <section><div class="auth-form"><div class="auth-logo">${logo}</div>${form}
      ${role === 'isp' ? `<div class="support-box">${SUPPORT_BUTTON}</div>` : ''}
      <p class="center muted"><a href="/">← Back to the website</a></p></div></section></div></div>`;
}
const ISP_SIDE = { side: 'Your hotspot business, in one place', points: ['Packages with speed limits', 'Voucher codes you can print', 'Live view of who is online'] };
const STAFF_SIDE = { side: 'Administration console', points: ['Manage every ISP account', 'Monitor routers and users', 'Set billing packages'] };

// "/isp": ask for the username, then go to that ISP's own page
function showFinder() {
  authPage(ISP_SIDE, 'Need an account? Contact NUTTERX.', `<form id="find"><h1>ISP sign in</h1><p class="muted">Each ISP has its own sign-in page. Enter your username to open yours.</p>
    <label>Username<input name="username" autocomplete="username" autocapitalize="none" required></label>
    <div class="error" role="alert"></div><button>Continue</button></form>`);
  $('#find').onsubmit = (e) => {
    e.preventDefault();
    const username = e.target.elements.username.value.trim().toLowerCase();
    busy(e.submitter, async () => {
      try {
        const link = new URL((await api(`/public/isp/${encodeURIComponent(username)}`)).link);
        // stay on the site that is open, unless the ISP has a subdomain of their own
        location.assign(link.pathname === '/' ? link.href : `/${encodeURIComponent(username.trim().toLowerCase())}`);
      }
      catch (err) { $('#find .error').textContent = err.message; }
    });
  };
}

async function showLogin() {
  const admin = role === 'staff';
  if (!admin && !slug) return showFinder();
  document.title = admin ? 'Admin · NUTTERX' : 'Sign in';
  // the form is shown at once; the business name is filled in when the server answers
  authPage(admin ? STAFF_SIDE : ISP_SIDE, admin ? 'Authorised NUTTERX staff only.' : 'Powered by NUTTERX.',
    `<form id="login"><h1 id="isp-name">${admin ? 'Admin sign in' : 'ISP sign in'}</h1><p class="muted">${admin ? 'Enter your username and password.' : `Sign in as <b>${esc(slug)}</b>`}</p>
      ${admin ? '<label>Username<input name="username" autocomplete="username" required></label>' : `<input name="username" autocomplete="username" value="${esc(slug)}" hidden>`}
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <label><input type="checkbox" id="peek">Show password</label>
      <div class="error" role="alert"></div><button>Sign in</button>
      ${admin ? '' : '<p class="center muted"><a href="/isp">Not your account?</a></p>'}</form>`);
  if (!admin) {
    api(`/public/isp/${encodeURIComponent(slug)}`).then(({ name }) => {
      if (!$('#isp-name')) return;
      $('#isp-name').textContent = name;
      document.title = `${name} · Sign in`;
    }).catch((err) => {
      if (!$('#isp-name')) return;
      if (err.status !== 404) return;
      showFinder();
      $('#find .error').textContent = `There is no ISP account called “${slug}”.`;
    });
  }
  $('#peek').onchange = (e) => { $('[name=password]').type = e.target.checked ? 'text' : 'password'; };
  $('#login').onsubmit = (e) => {
    e.preventDefault();
    const { username, password } = formData(e.target);
    busy(e.submitter, async () => {
      try {
        const signed = await api(`/${role}/login`, { method: 'POST', body: { username, password, ...(admin && { key: billingKey }) } });
        token = signed.token;
        sessionStorage.setItem(store, token);
        if (signed.me) sessionStorage.setItem(cacheKey(), JSON.stringify({ '/me': signed.me }));
        if (admin) sessionStorage.setItem('nx-billing-key', billingKey);
        await start();
      } catch (err) { $('#login .error').textContent = err.message; }
    });
  };
}

/* Dashboard frame */
// shortcuts in the bar at the bottom of phone screens
const TABS = { isp: ['overview', 'active', 'clients', 'routers'], staff: ['overview', 'isps', 'packages', 'routers'] };
const seenRelease = () => { try { return localStorage.getItem('nx-release'); } catch { return null; } };

function shell() {
  let group = '';
  const links = Object.entries(views).filter(([, v]) => !v.hidden).map(([id, v]) => {
    const head = v.group !== group ? `<h4>${(group = v.group)}</h4>` : '';
    const fresh = id === 'news' && seenRelease() !== newest().version ? '<em>new</em>' : '';
    return `${head}<a class="nav" href="#/${id}" data-view="${id}">${icon(v.icon)}${v.title}${fresh}</a>`;
  }).join('');
  const tabs = TABS[role].map((id) => `<a href="#/${id}" data-view="${id}">${icon(views[id].icon)}<span>${views[id].title}</span></a>`).join('');
  app.innerHTML = `<div class="shell"><nav class="side"><a class="logo ${Season.occasion().hat ? `hat-${Season.occasion().hat}` : ''}" href="/"><i>N</i>NUTTERX BILLING</a>${links}
      <div class="who">${role === 'isp' ? `<div class="support">${SUPPORT_BUTTON}</div>` : ''}<div id="who"></div><button id="out">Sign out</button></div></nav>
    <div class="main">${me?.asAdmin ? `<div class="banner">You are viewing this ISP account as admin. <button class="small" id="back">Return to admin</button></div>` : ''}
      <header class="top"><button type="button" id="menu" class="burger" aria-label="Open menu">${icon('menu')}</button><h1 id="title"></h1><span class="chip ${Season.occasion().hat ? `hat-${Season.occasion().hat}` : ''}" id="sub"></span></header>
      <div class="content" id="view"></div></div><div class="shade"></div>
    <nav class="tabbar">${tabs}</nav></div>`;
  whoami();
}

function whoami() {
  const name = role === 'staff' ? 'Administrator' : me.name;
  $('#who').textContent = name;
  $('#sub').innerHTML = `<i>${esc(name.trim().charAt(0).toUpperCase() || 'N')}</i>${esc(role === 'staff' ? 'NUTTERX admin' : name)}`;
}

const route = () => {
  const [name, ...params] = where().replace(/^\//, '').split('/'); // for example /user/hotspot/<id>
  const id = name in views ? name : 'overview';
  return { id, params, view: views[id] };
};

// Change the page only when something is different, keeping the search text
function paint(html) {
  const box = $('#view');
  if (!box || html === painted) return;
  const search = $('#view .search')?.value || '';
  box.innerHTML = painted = html;
  fixLinks(box);
  if (search && $('#view .search')) $('#view .search').value = search;
  document.querySelectorAll('#view .search').forEach(filter);
}

// Redraw from data already on screen, for buttons that need no server
const repaint = () => { painted = ''; paint(current.local()); };

// is the person in the middle of filling something in?
const editing = () => !!$('#view [data-dirty], .apop:not([hidden])') || document.activeElement?.matches('#view input:not([type=checkbox]):not(.search),#view select,#view textarea');

// Draw the current page. Background refreshes are silent and never interrupt typing.
async function draw(silent = false) {
  const { params, view } = route();
  const turn = ++drawing;
  try {
    const html = await view.render(...params);
    if (turn !== drawing || !$('#view') || (silent && editing())) return;
    current = view;
    if (!silent) painted = '';
    paint(html);
  } catch (err) {
    if (token && (!silent || $('#view .skeleton'))) toast(err.message, true);
  }
}

// Switching pages shows the kept copy immediately, then fills in fresh data
async function go() {
  const { id, params, view } = route();
  const turn = ++drawing;
  closeModal();
  fixLinks(app);
  $('.shell').classList.remove('open');
  $('#title').textContent = view.title;
  const section = view.parent || id;
  document.querySelectorAll('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === section));
  if (id === 'news') {
    try { localStorage.setItem('nx-release', newest().version); } catch { /* storage off */ }
    $('.side a[data-view=news] em')?.remove();
  }
  current = view;
  Season.fx(role === 'isp' && id === 'overview' ? Season.occasion().fx : '');
  painted = '';
  peeking = true;
  const kept = view.render(...params);
  peeking = false;
  let html;
  try { html = await kept; } catch { html = '<div class="skeleton"></div><div class="skeleton tall"></div>'; }
  if (turn !== drawing) return;
  paint(html);
  window.scrollTo(0, 0);
  await draw(true);
}

// Fetch the main lists together in the background, so the first visit is instant too
function warm() {
  const paths = role === 'staff' ? ['/overview', '/isps', '/plans', '/routers', '/sessions']
    : [`/overview?since=${new Date().setHours(0, 0, 0, 0)}`, `/analytics?range=today&kind=all&bucket=auto&router=&since=${new Date().setHours(0, 0, 0, 0)}`, '/sessions', '/routers', '/packages', '/clients', '/vouchers', '/customers'];
  for (const path of paths) if (!answers.has(path)) call(path).catch(() => {});
}

function filter(input) {
  const q = input.value.toLowerCase();
  const card = input.closest('.card');
  const top = Number(card.querySelector('[data-top]')?.dataset.top) || 0; // lists such as Activity show only the newest rows until someone searches
  card.querySelectorAll('tbody tr').forEach((row, i) => { row.hidden = q ? !row.textContent.toLowerCase().includes(q) : !!top && i >= top; });
}

// After a change: redraw, and refresh the ISP's own details if asked
async function reload(refreshMe = false) {
  if (refreshMe && role === 'isp') { me = await call('/me'); whoami(); }
  await draw();
}

// Show that a button was pressed until its work is done
async function busy(button, work) {
  button?.classList.add('busy');
  try { await work(); } catch (err) { toast(err.message, true); } finally { button?.classList.remove('busy'); }
}

// tapping anywhere on a user's row opens their profile
app.addEventListener('click', (e) => {
  const row = e.target.closest('#view tbody tr');
  if (!row || e.target.closest('a,button,input,select,label,textarea')) return;
  const link = row.querySelector('a[data-nav^="/user/"], a[href^="#/user/"]');
  if (link) nav(link.dataset.nav || link.getAttribute('href').slice(1));
});
// links inside the dashboard change the page without reloading it
app.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  nav(a.dataset.nav);
});
let menuAt = 0;
function closeMenus(except) {
  document.querySelectorAll('.apop:not([hidden])').forEach((p) => {
    const t = p.previousElementSibling;
    if (except && t === except && !except.dataset.closing) { except.dataset.closing = '1'; return; }
    p.hidden = true; t.setAttribute('aria-expanded', 'false'); delete t.dataset.closing;
  });
}
function openMenu(t) {
  const pop = t.nextElementSibling;
  if (t.dataset.closing) { delete t.dataset.closing; pop.hidden = true; t.setAttribute('aria-expanded', 'false'); return; }
  pop.hidden = false; t.setAttribute('aria-expanded', 'true'); menuAt = Date.now();
  const r = t.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`;
  pop.style.top = `${r.bottom + h + 12 > innerHeight && r.top > h + 12 ? r.top - h - 6 : r.bottom + 6}px`;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
window.addEventListener('scroll', (e) => { if (Date.now() - menuAt > 400 && !e.target.closest?.('.apop')) closeMenus(); }, true);
window.addEventListener('resize', () => closeMenus());
app.addEventListener('click', async (e) => {
  if (e.target.closest('#out')) return logout();
  if (e.target.closest('#menu')) return $('.shell').classList.toggle('open');
  if (e.target.closest('#back')) {
    sessionStorage.removeItem(store);
    const key = sessionStorage.getItem('nx-billing-key');
    return location.assign(key ? `/?billing=${encodeURIComponent(key)}#/isps` : '/');
  }
  if ($('.shell.open') && !e.target.closest('.side')) $('.shell').classList.remove('open');
  const trig = e.target.closest('[data-menu]');
  closeMenus(trig);
  if (trig) return openMenu(trig);
  const button = e.target.closest('[data-do]');
  if (button) closeMenus();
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
  const form = e.target.closest('#view [data-form]');
  if (!form) return;
  form.dataset.dirty = '1';
  if (form.dataset.input) current.inputs[form.dataset.input]();
});
app.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  await busy(e.submitter, () => current.forms[form.dataset.form](formData(form), form));
});
window.addEventListener('hashchange', () => { if (BASE === null && token && $('#view')) go(); });
window.addEventListener('popstate', () => { if (BASE !== null && token && $('#view')) go(); });

async function start() {
  loadAnswers();
  if (role === 'isp') {
    // the kept details let the dashboard appear before the server answers
    me = answers.get('/me');
    const fresh = call('/me').then((m) => { me = m; if ($('#who')) whoami(); });
    if (me) fresh.catch(() => {});
    else {
      try { await fresh; } catch (err) { return token ? logout() : undefined; }
    }
  }
  document.title = role === 'staff' ? 'Admin · NUTTERX' : `${me.name} · Dashboard`;
  views = role === 'staff' ? staffViews(call, reload) : ispViews(call, () => me, reload, repaint);
  shell();
  const first = go();
  warm();
  await first;
  clearInterval(timer);
  // pages refresh at their own pace: the overview is faster because it holds the live traffic graph
  let last = Date.now();
  timer = setInterval(() => {
    if (!current?.live || editing() || $('.overlay') || document.hidden || Date.now() - last < (current.every || 8000) - 200) return;
    last = Date.now();
    draw(true);
  }, 1000);
}

token ? start() : showLogin();
