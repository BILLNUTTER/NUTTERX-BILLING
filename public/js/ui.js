// Building blocks shared by the ISP and admin dashboards
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', box: 'M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8', ticket: 'M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 7v10',
  router: 'M3 14h18v6H3zM7 17h.01M11 17h.01M8 9a6 6 0 018 0M5 6a10 10 0 0114 0', wifi: 'M2 9a15 15 0 0120 0M5.5 12.5a10 10 0 0113 0M9 16a5 5 0 016 0M12 19.5h.01',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 15a7 7 0 014 6', screen: 'M7 2h10v20H7zM11 18h2',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9 9a3 3 0 116 0c0 2-3 2-3 4M12 17h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', card: 'M3 5h18v14H3zM3 10h18M7 15h4',
  building: 'M4 21V3h11v18M15 9h5v12M2 21h20M8 7h3M8 11h3M8 15h3',
  star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.1 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
const stat = (label, value, hint = '') => `<div class="card"><span class="muted">${esc(label)}</span><strong>${esc(value)}</strong><span class="muted">${esc(hint)}</span></div>`;
const statusBadge = (s) => badge(s, s === 'active' ? 'on' : s === 'failed' ? 'off' : s === 'pending' ? 'warn' : '');
const actionButton = (label, action, data = {}, danger = false) =>
  `<button class="small ghost ${danger ? 'danger' : ''}" data-do="${action}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`;

// rows are already-escaped HTML cells
const table = (headings, rows, empty) => (rows.length
  ? `<div class="table"><table>${headings.some(Boolean) ? `<thead><tr>${headings.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : ''}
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
  if (type === 'checkbox') return `<label data-field="${name}" class="${wide ? 'wide' : ''}"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}>${esc(label)}</label>`;
  const control = options
    ? `<select name="${name}" ${attrs}>${options.map(([v, text]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`
    : `<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}>`;
  return `<label data-field="${name}" class="${wide ? 'wide' : ''}">${esc(label)}${control}${hintHtml}</label>`;
}

// Our own "are you sure" box; resolves to true or false
const ask = (message, ok = 'Yes, continue', danger = false) => new Promise((resolve) => {
  closeModal();
  const overlay = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'overlay' }));
  overlay.innerHTML = `<div class="card modal confirm" role="alertdialog" aria-modal="true"><p>${esc(message)}</p>
    <div class="foot"><button type="button" class="ghost" data-no>Cancel</button><button type="button" class="${danger ? 'red' : ''}" data-yes>${esc(ok)}</button></div></div>`;
  overlay.addEventListener('click', (e) => {
    const yes = !!e.target.closest('[data-yes]');
    if (!yes && e.target !== overlay && !e.target.closest('[data-no]')) return;
    overlay.remove();
    resolve(yes);
  });
  $('[data-yes]', overlay).focus();
});

// Read a form; checkboxes become true/false
const formData = (form) => {
  const data = Object.fromEntries(new FormData(form));
  form.querySelectorAll('input[type=checkbox]').forEach((c) => { data[c.name] = c.checked; });
  return data;
};

const closeModal = () => document.querySelector('.overlay')?.remove();
function modal(title, fields, submitLabel, onSubmit, onRender) {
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
  onRender?.(overlay.querySelector('form'));
  overlay.querySelector('input,select')?.focus();
}

/* Packages */
const DURATIONS = {
  hotspot: [['30m', '30 minutes'], ['1h', '1 hour'], ['2h', '2 hours'], ['3h', '3 hours'], ['6h', '6 hours'], ['12h', '12 hours'],
    ['1d', '1 day'], ['2d', '2 days'], ['3d', '3 days'], ['1w', '1 week'], ['2w', '2 weeks'], ['1mo', '1 month'], ['custom', 'Custom…']],
  pppoe: [['1w', '1 week'], ['2w', '2 weeks'], ['1mo', '1 month'], ['2mo', '2 months'], ['3mo', '3 months'], ['6mo', '6 months'], ['12mo', '12 months'], ['custom', 'Custom…']],
};
const SHORT = { minutes: 'm', hours: 'h', days: 'd', weeks: 'w', months: 'mo' };
const rateText = (mbps) => (mbps > 0 && mbps < 1 ? `${Math.round(mbps * 1000)}k` : `${mbps || 0}M`);
const speedText = (p) => (p.upMbps || p.downMbps ? `${rateText(p.upMbps)}/${rateText(p.downMbps)}` : '');

function packageForm(p, type, onSubmit) {
  const kind = p?.type || type;
  const code = p ? `${p.durationValue}${SHORT[p.durationUnit]}` : kind === 'pppoe' ? '1mo' : '1h';
  const preset = DURATIONS[kind].some(([v]) => v === code);
  modal(`${p ? 'Edit' : 'New'} ${kind === 'pppoe' ? 'PPPoE' : 'hotspot'} package`, [
    { name: 'name', label: 'Package name', value: p?.name, maxlength: 40, required: true },
    { name: 'price', label: 'Price (0 = free)', type: 'number', value: p?.price ?? (kind === 'pppoe' ? '' : 0), min: 0, step: 'any', required: true },
    { name: 'duration', label: 'Duration', value: preset ? code : 'custom', options: DURATIONS[kind] },
    { name: 'speed', label: 'Upload / Download', value: p ? speedText(p) : '', placeholder: '3M/3M', autocomplete: 'off', hint: 'Type 3M and the / appears. Blank = no limit.' },
    { name: 'customDuration', label: 'Custom duration', value: p && !preset ? `${p.durationValue} ${p.durationUnit}` : '', placeholder: '45m, 5h, 10d, 3 weeks', wide: true },
    ...(kind === 'hotspot' ? [
      { name: 'devices', label: 'Number of devices', type: 'number', value: p?.devices ?? 1, min: 1, max: 50, required: true },
      { name: 'cooldownMinutes', label: 'Free package: wait before reuse (minutes)', type: 'number', value: p?.cooldownMinutes ?? 0, min: 0, hint: '0 = can be used again at once' },
    ] : []),
    { name: 'active', label: kind === 'pppoe' ? 'Active' : 'Show on the captive portal', type: 'checkbox', value: p?.active ?? true, wide: true },
  ], 'Save package', (body) => onSubmit({ ...body, type: kind }), (form) => {
    const show = (name, on) => { const el = form.querySelector(`[data-field=${name}]`); if (el) el.hidden = !on; };
    const update = () => {
      show('customDuration', form.elements.duration.value === 'custom');
      show('cooldownMinutes', form.elements.price.value !== '' && Number(form.elements.price.value) === 0);
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.elements.speed.addEventListener('input', (e) => {
      if (e.inputType?.startsWith('delete')) return;
      const v = e.target.value.replace(/m/g, 'M').replace(/K/g, 'k');
      e.target.value = /^\d+(\.\d+)?[Mk]$/.test(v) ? `${v}/` : v;
    });
    update();
  });
}

const packageHead = (type) => ['Name', 'Price', 'Duration', 'Upload/Download', ...(type === 'hotspot' ? ['Devices'] : []), 'Status'];
const packageCells = (p, currency) => [
  `<b>${esc(p.name)}</b>`, p.price ? esc(money(p.price, currency)) : badge('Free', 'on'),
  esc(duration(p.durationValue, p.durationUnit)), esc(speedText(p) || 'No limit'), ...(p.type === 'pppoe' ? [] : [p.devices || 1]),
  p.active ? badge('active', 'on') : badge('hidden'),
];

/* Data, time and live speed */
const bytes = (n) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = n > 0 ? Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024))) : 0;
  return `${(n / 1024 ** i || 0).toFixed(i ? 1 : 0)} ${units[i]}`;
};
const hours = (secs) => (secs < 3600 ? `${Math.round(secs / 60)} min` : `${(secs / 3600).toFixed(1)} h`);

function liveGraph(points) {
  if (points.length < 2) return '<div class="empty">Waiting for traffic readings. They arrive every few seconds while this page is open and the user is online.</div>';
  const max = Math.max(0.1, ...points.flatMap((p) => [p.down, p.up]));
  const line = (key) => points.map((p, i) => `${(i / (points.length - 1)) * 600},${170 - (p[key] / max) * 160}`).join(' ');
  const now = points[points.length - 1];
  return `<p><span class="key down"></span> Download <b>${now.down.toFixed(2)} Mbps</b> &nbsp; <span class="key up"></span> Upload <b>${now.up.toFixed(2)} Mbps</b></p>
    <svg class="graph" viewBox="0 0 600 175" preserveAspectRatio="none" role="img" aria-label="Live speed graph">
      <line x1="0" y1="10" x2="600" y2="10"/><line x1="0" y1="90" x2="600" y2="90"/><line x1="0" y1="170" x2="600" y2="170"/>
      <polyline class="down" points="${line('down')}"/><polyline class="up" points="${line('up')}"/></svg>
    <p class="muted">Top line = ${max.toFixed(2)} Mbps</p>`;
}
