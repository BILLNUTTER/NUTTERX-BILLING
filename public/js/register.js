// Ask for an account: details, then the code from the email, then wait for approval.
// The same page lets an approved person choose a password (/welcome?token=...).
const box = document.getElementById('box');
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const post = async (path, body) => {
  const res = await fetch(`/api/signup${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { data });
  return data;
};
const bar = (n) => `<div class="steps">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
const failure = (m) => `<div class="error" role="alert">${esc(m)}</div>`;
let saved = {};
try { saved = JSON.parse(sessionStorage.getItem('nx-signup') || '{}'); } catch { /* storage off */ }
const keep = (v) => { saved = v; try { sessionStorage.setItem('nx-signup', JSON.stringify(v)); } catch { /* storage off */ } };

function details(message = '') {
  box.innerHTML = `${bar(1)}<h1>Create your ISP account</h1><p class="lead">Tell us about your business. We confirm your email, then approve your account.</p>
    <form id="f" novalidate>
      <label for="company">Company name</label><input id="company" autocomplete="organization" required maxlength="60" value="${esc(saved.company || '')}">
      <label for="name">Your name <span class="muted">(optional)</span></label><input id="name" autocomplete="name" maxlength="60" value="${esc(saved.name || '')}">
      <label for="email">Email address</label><input id="email" type="email" autocomplete="email" required value="${esc(saved.email || '')}">
      <label for="phone">WhatsApp phone number</label><input id="phone" type="tel" autocomplete="tel" placeholder="0712 345 678" required value="${esc(saved.phone || '')}">
      ${message ? failure(message) : ''}<button class="btn" id="go">Send my code</button></form>`;
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(['company', 'name', 'email', 'phone'].map((k) => [k, document.getElementById(k).value.trim()]));
    const go = document.getElementById('go'); go.disabled = true; go.textContent = 'Sending…';
    try { await post('', v); keep(v); code(); } catch (err) {
      keep(v);
      if (err.data?.status === 'pending') return waiting();
      details(err.message);
    }
  };
}

function code(message = '', notice = '') {
  box.innerHTML = `${bar(2)}<h1>Check your email</h1><p class="lead">We sent a 6-digit code to <b>${esc(saved.email)}</b>.</p>
    <form id="f"><label for="code">Code</label><input id="code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required>
    ${notice ? `<div class="ok">${esc(notice)}</div>` : ''}${message ? failure(message) : ''}<button class="btn" id="go">Confirm email</button></form>
    <p class="small">No email? Look in spam, or <button class="linkish" id="again" type="button">send a new code</button> · <button class="linkish" id="back" type="button">change details</button></p>`;
  document.getElementById('code').focus();
  document.getElementById('back').onclick = () => details();
  document.getElementById('again').onclick = async () => {
    try { await post('/resend', { email: saved.email }); code('', 'A new code is on its way.'); } catch (err) { code(err.message); }
  };
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const go = document.getElementById('go'); go.disabled = true;
    try { await post('/verify', { email: saved.email, code: document.getElementById('code').value.trim() }); waiting(); } catch (err) { code(err.message); }
  };
}

function waiting() {
  box.innerHTML = `${bar(3)}<div class="big">&#9203;</div><h1 style="text-align:center">Waiting for approval</h1>
    <p class="lead" style="text-align:center">Your email is confirmed. Our team checks every request. When <b>${esc(saved.company || 'your company')}</b> is approved, we send your sign-in link to <b>${esc(saved.email || 'your email')}</b> and a message to your WhatsApp.</p>
    <a class="btn ghost" href="/">Back to the website</a>`;
  try { sessionStorage.removeItem('nx-signup'); } catch { /* storage off */ }
}

async function welcome(token) {
  box.innerHTML = '<p class="muted">One moment…</p>';
  let info;
  try { info = await (await fetch(`/api/signup/welcome/${encodeURIComponent(token)}`)).json(); } catch { info = { error: 'Could not reach the server. Try again.' }; }
  if (info.error) { box.innerHTML = `<h1>Link not working</h1><p class="lead">${esc(info.error)}</p><a class="btn ghost" href="/register">Back</a>`; return; }
  const form = (message = '') => {
    box.innerHTML = `<h1>Welcome, ${esc(info.company)}</h1><p class="lead">Choose a password. Your username is <b>${esc(info.username)}</b>.</p>
      <form id="f"><label for="pw">Password</label><input id="pw" type="password" autocomplete="new-password" minlength="6" required>
      <label for="pw2">Repeat password</label><input id="pw2" type="password" autocomplete="new-password" required>
      ${message ? failure(message) : ''}<button class="btn">Save and continue</button></form>`;
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      const a = document.getElementById('pw').value;
      if (a !== document.getElementById('pw2').value) return form('The two passwords are not the same');
      try {
        const done = await post(`/welcome/${encodeURIComponent(token)}`, { password: a });
        box.innerHTML = `<div class="big">&#9989;</div><h1 style="text-align:center">You are ready</h1><p class="lead" style="text-align:center">Sign in with the username <b>${esc(done.username)}</b> and your new password.</p><a class="btn" href="${esc(done.link)}">Open my dashboard</a>`;
      } catch (err) { form(err.message); }
    };
  };
  form();
}

const token = new URLSearchParams(location.search).get('token');
if (token) welcome(token); else details();
