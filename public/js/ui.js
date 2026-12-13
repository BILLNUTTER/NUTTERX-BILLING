// Building blocks shared by the ISP and admin dashboards
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', box: 'M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8', ticket: 'M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 7v10',
  router: 'M3 14h18v6H3zM7 17h.01M11 17h.01M8 9a6 6 0 018 0M5 6a10 10 0 0114 0', wifi: 'M2 9a15 15 0 0120 0M5.5 12.5a10 10 0 0113 0M9 16a5 5 0 016 0M12 19.5h.01',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 15a7 7 0 014 6', screen: 'M7 2h10v20H7zM11 18h2',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9 9a3 3 0 116 0c0 2-3 2-3 4M12 17h.01',
  building: 'M4 21V3h11v18M15 9h5v12M2 21h20M8 7h3M8 11h3M8 15h3',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
const stat = (label, value, hint = '') => `<div class="card"><span class="muted">${esc(label)}</span><strong>${esc(value)}</strong><span class="muted">${esc(hint)}</span></div>`;
const statusBadge = (s) => badge(s, s === 'active' ? 'on' : s === 'failed' ? 'off' : s === 'pending' ? 'warn' : '');
const actionButton = (label, action, data = {}, danger = false) =>
  `<button class="small ghost ${danger ? 'danger' : ''}" data-do="${action}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`;

// rows are already-escaped HTML cells
const table = (headings, rows, empty) => (rows.length
  ? `<div class="table"><table><thead><tr>${headings.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
     <tbody>${rows.map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<div class="empty">${esc(empty)}</div>`);

const panel = (title, body, extra = '') => `<div class="card"><div class="head"><h2>${esc(title)}</h2>${extra}</div>${body}</div>`;
const searchBox = '<input class="search" type="search" placeholder="Search…" aria-label="Search">';
const chart = (days) => {
  const max = Math.max(1, ...days.map((d) => d.count));
  return `<div class="bars">${days.map((d) => `<div><span>${d.count}</span><i style="height:${(d.count / max) * 75}%"></i>${esc(d.label)}</div>`).join('')}</div>`;
};
const logTable = (logs, showIsp) => table(
  ['When', ...(showIsp ? ['ISP'] : []), 'Who', 'What happened'],
  logs.map((l) => [when(l.createdAt), ...(showIsp ? [esc(l.ispName)] : []), esc(l.actor), esc(l.action)]),
  'Nothing has happened yet.',
);

function toast(message, bad = false) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.body.appendChild(Object.assign(document.createElement('div'), { className: `toast ${bad ? 'bad' : ''}`, textContent: message }));
  t.setAttribute('role', 'status');
  setTimeout(() => t.remove(), bad ? 6000 : 2500);
}

function field({ name, label, type = 'text', value = '', options, hint, wide, ...rest }) {
  const attrs = Object.entries(rest).map(([k, v]) => (v === true ? k : v === false ? '' : `${k}="${esc(v)}"`)).join(' ');
  const hintHtml = hint ? `<span class="muted">${esc(hint)}</span>` : '';
  if (type === 'checkbox') return `<label class="${wide ? 'wide' : ''}"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}>${esc(label)}</label>`;
  const control = options
    ? `<select name="${name}" ${attrs}>${options.map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`
    : `<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`;
  return `<label class="${wide ? 'wide' : ''}">${esc(label)}${control}${hintHtml}</label>`;
}

// Read a form; checkboxes become true/false
const formData = (form) => {
  const data = Object.fromEntries(new FormData(form));
  form.querySelectorAll('input[type=checkbox]').forEach((c) => { data[c.name] = c.checked; });
  return data;
};

const closeModal = () => document.querySelector('.overlay')?.remove();
function modal(title, fields, submitLabel, onSubmit) {
  closeModal();
  const overlay = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'overlay' }));
  overlay.innerHTML = `<form class="card modal" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>
    <div class="fields">${fields.map(field).join('')}</div><div class="error"></div>
    <div class="foot"><button type="button" class="ghost" data-close>Cancel</button><button>${esc(submitLabel)}</button></div></form>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('[data-close]')) closeModal(); });
  overlay.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    try { await onSubmit(formData(e.target)); closeModal(); }
    catch (err) { overlay.querySelector('.error').textContent = err.message; button.disabled = false; }
  });
  overlay.querySelector('input,select')?.focus();
}

// The package form is the same for ISPs and the admin
function packageFields(p = {}, extra = []) {
  return [
    ...extra,
    ...(p._id ? [] : [{ name: 'type', label: 'Package for', value: p.type || 'hotspot', wide: true, options: [['hotspot', 'Hotspot (WiFi captive portal)'], ['pppoe', 'PPPoE (home, fixed wire)']] }]),
    { name: 'name', label: 'Package name', value: p.name, maxlength: 40, required: true },
    { name: 'price', label: 'Price (0 = free)', type: 'number', value: p.price ?? 0, min: 0, step: 'any', required: true },
    { name: 'durationValue', label: 'Duration', type: 'number', value: p.durationValue ?? 1, min: 1, required: true },
    { name: 'durationUnit', label: 'Unit', value: p.durationUnit || (p.type === 'pppoe' ? 'months' : 'hours'), options: ['minutes', 'hours', 'days', 'weeks', 'months'].map((u) => [u, u]) },
    { name: 'downMbps', label: 'Download limit (Mbps)', type: 'number', value: p.downMbps ?? 0, min: 0, step: 'any', hint: '0 = no limit' },
    { name: 'upMbps', label: 'Upload limit (Mbps)', type: 'number', value: p.upMbps ?? 0, min: 0, step: 'any', hint: '0 = no limit' },
    { name: 'cooldownMinutes', label: 'Free packages: wait before reuse (minutes)', type: 'number', value: p.cooldownMinutes ?? 0, min: 0, wide: true, hint: '0 = a device can use it again straight away' },
    { name: 'active', label: 'Active (hotspot packages are shown on the captive portal)', type: 'checkbox', value: p.active ?? true, wide: true },
  ];
}
const packageCells = (p, currency) => [
  `<b>${esc(p.name)}</b>`, badge(p.type === 'pppoe' ? 'PPPoE' : 'Hotspot'), p.price ? esc(money(p.price, currency)) : badge('Free', 'on'),
  esc(duration(p.durationValue, p.durationUnit)), esc(speed(p.downMbps, p.upMbps)), p.active ? badge('active', 'on') : badge('hidden'),
];
