// Building blocks shared by the ISP and admin dashboards
const PATHS = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10', box: 'M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8', ticket: 'M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4zM14 7v10',
  router: 'M3 14h18v6H3zM7 17h.01M11 17h.01M8 9a6 6 0 018 0M5 6a10 10 0 0114 0', wifi: 'M2 9a15 15 0 0120 0M5.5 12.5a10 10 0 0113 0M9 16a5 5 0 016 0M12 19.5h.01',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 4a4 4 0 010 7M18 15a7 7 0 014 6', screen: 'M7 2h10v20H7zM11 18h2',
  gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  menu: 'M4 7h16M4 12h16M4 17h16', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9 9a3 3 0 116 0c0 2-3 2-3 4M12 17h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', card: 'M3 5h18v14H3zM3 10h18M7 15h4',
  building: 'M4 21V3h11v18M15 9h5v12M2 21h20M8 7h3M8 11h3M8 15h3',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  chat: 'M21 12a8 8 0 01-11.6 7.1L4 20l1-4.7A8 8 0 1121 12z',
  star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.1 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

const badge = (text, kind = '') => `<span class="badge ${kind}">${esc(text)}</span>`;
const stat = (label, value, hint = '') => `<div class="card"><span class="muted">${esc(label)}</span><strong>${esc(value)}</strong><span class="muted">${esc(hint)}</span></div>`;
const statusBadge = (s) => badge(s, s === 'active' ? 'on' : s === 'failed' ? 'off' : s === 'pending' ? 'warn' : '');
const actionMenu = (items) => `<span class="amenu"><button class="small ghost atrig" type="button" data-menu aria-haspopup="menu" aria-expanded="false">Actions <span class="caret">▾</span></button><div class="apop" role="menu" hidden>${items.filter(Boolean).map(([label, action, data = {}, danger = false]) =>
  `<button type="button" role="menuitem" class="${danger ? 'danger' : ''}" data-do="${action}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${esc(label)}</button>`).join('')}</div></span>`;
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
// the latest 10 show first; typing in the search box looks through all that were loaded
const logTable = (logs, showIsp) => `<div data-top="10">${logs.length > 10 ? '<p class="muted">Showing the latest 10. Search to find older activity.</p>' : ''}${table(
  ['When', ...(showIsp ? ['ISP'] : []), 'Who', 'What happened'],
  logs.map((l) => [when(l.createdAt), ...(showIsp ? [esc(l.ispName)] : []), esc(l.actor), esc(l.action)]),
  'Nothing has happened yet.',
)}</div>`;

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

function liveGraph(points, empty = 'Waiting for traffic readings. They arrive every few seconds while this page is open and the user is online.') {
  if (points.length < 2) return `<div class="empty">${esc(empty)}</div>`;
  const max = niceMax(Math.max(0.1, ...points.flatMap((p) => [p.down, p.up])));
  const W = 600; const H = 200; const n = points.length;
  const X = (i) => (i / (n - 1)) * W; const Y = (v) => H - Math.min(1, v / max) * (H - 6) - 3;
  const smooth = (key) => {
    const pts = points.map((p, i) => [X(i), Y(p[key])]);
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
      const c1y = Math.min(H, Math.max(0, p1[1] + (p2[1] - p0[1]) / 6)); const c2y = Math.min(H, Math.max(0, p2[1] - (p3[1] - p1[1]) / 6));
      d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${c1y.toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  };
  const clock = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
  const tips = points.map((p, i) => ({ x: (i / (n - 1)) * 100, label: clock(p.t) || `Reading ${i + 1}`, y: [100 - (Math.min(1, p.down / max) * (H - 6) + 3) / H * 100, 100 - (Math.min(1, p.up / max) * (H - 6) + 3) / H * 100],
    rows: [['Download', 'var(--accent)', `${p.down.toFixed(2)} Mbps`], ['Upload', '#d9822b', `${p.up.toFixed(2)} Mbps`]] }));
  const now = points[n - 1];
  const grid = [1, 0.75, 0.5, 0.25, 0].map((f) => `<span style="bottom:${f * 100}%">${+(max * f).toFixed(2)}</span>`).join('');
  return `<p><span class="key down"></span> Download <b>${now.down.toFixed(2)} Mbps</b> &nbsp; <span class="key up"></span> Upload <b>${now.up.toFixed(2)} Mbps</b></p>
    <div class="chart line"><div class="axis">${grid}</div>
    <div class="cols plot" data-tips="${esc(JSON.stringify(tips))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Live speed graph">
      <defs><linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f9f6e" stop-opacity=".28"/><stop offset="1" stop-color="#0f9f6e" stop-opacity="0"/></linearGradient>
      <linearGradient id="gu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9822b" stop-opacity=".22"/><stop offset="1" stop-color="#d9822b" stop-opacity="0"/></linearGradient></defs>
      <path d="${smooth('down')} L${W},${H} L0,${H} Z" fill="url(#gd)"/><path d="${smooth('up')} L${W},${H} L0,${H} Z" fill="url(#gu)"/>
      <path class="ln down" d="${smooth('down')}"/><path class="ln up" d="${smooth('up')}"/></svg>
      <small class="xl l">${esc(clock(points[0].t))}</small><small class="xl r">${esc(clock(now.t))}</small>
      <i class="dot d0"></i><i class="dot d1"></i><i class="spike v"></i><i class="spike h"></i><div class="tip"></div></div></div>`;
}

/* Running time: text that keeps counting by itself (the page updates it every second) */
const fmtDuration = (secs) => {
  const s = Math.max(0, Math.floor(secs));
  const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  if (d) return `${d}d ${h}h ${two(m)}m ${two(r)}s`;
  if (h) return `${h}h ${two(m)}m ${two(r)}s`;
  if (m) return `${m}m ${two(r)}s`;
  return `${r}s`;
};
const uptime = (since) => {
  const t = since ? +new Date(since) : 0;
  return t ? `<span class="live-time" data-since="${t}">${fmtDuration((Date.now() - t) / 1000)}</span>` : '<span class="muted">-</span>';
};
const statLive = (label, since, hint = '') => `<div class="card"><span class="muted">${esc(label)}</span><strong>${uptime(since)}</strong><span class="muted">${esc(hint)}</span></div>`;
setInterval(() => {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = fmtDuration((now - Number(el.dataset.since)) / 1000); });
}, 1000);

/* Soft bar charts, a ring and ranked bars, drawn with plain HTML and SVG */
const SERIES = { hotspot: { name: 'Hotspot', color: 'var(--accent)' }, pppoe: { name: 'PPPoE', color: '#4f7cf0' } };
const niceMax = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const compact = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
// data: [{label, hotspot, pppoe}], keys: which series to stack
const barChart = (data, keys, fmt = compact) => {
  if (!data.length || data.every((d) => keys.every((k) => !d[k]))) return '<p class="empty">Nothing recorded in this period yet.</p>';
  const max = niceMax(Math.max(...data.map((d) => keys.reduce((n, k) => n + (d[k] || 0), 0))));
  const every = Math.ceil(data.length / 7);
  const grid = [1, 0.75, 0.5, 0.25, 0].map((f) => `<span style="bottom:${f * 100}%">${fmt(max * f)}</span>`).join('');
  const cols = data.map((d, i) => {
    const total = keys.reduce((n, k) => n + (d[k] || 0), 0);
    const tip = { label: d.label, total: keys.length > 1 ? fmt(total) : '', rows: keys.map((k) => [SERIES[k].name, SERIES[k].color, fmt(d[k] || 0)]) };
    return `<div class="col" data-tip="${esc(JSON.stringify(tip))}"><div class="stack" style="height:${(total / max) * 100}%">${keys.map((k) => (d[k] ? `<i style="flex:${d[k]};background:${SERIES[k].color}"></i>` : '')).join('')}</div>
      <small>${i % every === 0 ? esc(d.label) : ''}</small></div>`;
  }).join('');
  const legend = keys.length > 1 ? `<div class="legend">${keys.map((k) => `<span><b style="background:${SERIES[k].color}"></b>${SERIES[k].name}</span>`).join('')}</div>` : '';
  return `<div class="chart"><div class="axis">${grid}</div><div class="cols" style="--n:${data.length}">${cols}<i class="spike v"></i><i class="spike h"></i><div class="tip"></div></div></div>${legend}`;
};
// parts: [{name, value, color}]
const ring = (parts, centre, sub) => {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const r = 52; const c = 2 * Math.PI * r;
  let off = 0;
  const arcs = total ? parts.filter((p) => p.value).map((p) => {
    const len = (p.value / total) * c;
    const seg = `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${p.color}" stroke-width="18" stroke-linecap="butt" stroke-dasharray="${Math.max(0, len - 2)} ${c - Math.max(0, len - 2)}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(p.name)}: ${Math.round((p.value / total) * 100)}%</title></circle>`;
    off += len; return seg;
  }).join('') : '';
  const pj = esc(JSON.stringify(parts.filter((p) => p.value).map((p) => ({ label: p.name, rows: [[p.name, p.color, `${Math.round((p.value / total) * 100)}%`]], frac: p.value / total }))));
  return `<div class="ring"><svg data-parts="${pj}" viewBox="0 0 140 140" role="img" aria-label="${esc(centre)}"><circle cx="70" cy="70" r="${r}" fill="none" stroke="#e8efec" stroke-width="18"/>${arcs}
    <text x="70" y="68" text-anchor="middle" class="rv">${esc(centre)}</text><text x="70" y="86" text-anchor="middle" class="rs">${esc(sub || '')}</text></svg>
    <ul>${parts.map((p) => `<li><b style="background:${p.color}"></b>${esc(p.name)}<span>${total ? Math.round((p.value / total) * 100) : 0}%</span></li>`).join('')}</ul></div>`;
};
// rows: [{name, value, text}]
const rankBars = (rows, color = 'var(--accent)') => {
  if (!rows.length) return '<p class="empty">Nothing recorded in this period yet.</p>';
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return `<ol class="rank">${rows.map((r, i) => `<li data-tip="${esc(JSON.stringify({ label: r.name, rows: [[r.text, color, '']] }))}"><span class="n">${i + 1}</span><div><div class="line"><b>${esc(r.name)}</b><span>${esc(r.text)}</span></div><div class="track"><i style="width:${Math.max(3, (r.value / max) * 100)}%;background:${color}"></i></div></div></li>`).join('')}</ol>`;
};

/* Hover: crosshair lines and one tooltip that follows the nearest column, point, slice or row along the whole slice */
(() => {
  const hide = (cols) => { cols.classList.remove('hot'); cols.querySelectorAll('.col.on').forEach((c) => c.classList.remove('on')); };
  const tipHtml = (t) => `<b>${esc(t.label)}</b>${t.rows.map((q) => `<span><i style="background:${q[1]}"></i>${esc(q[0])}${q[2] ? `<em>${esc(q[2])}</em>` : ''}</span>`).join('')}${t.total ? `<span class="tot">Total<em>${esc(t.total)}</em></span>` : ''}`;
  const place = (tip, box, cx, y) => {
    const w = tip.offsetWidth;
    tip.style.left = `${cx + 14 + w > box.width ? Math.max(0, cx - w - 14) : cx + 14}px`;
    tip.style.top = `${Math.max(0, Math.min(y - 10, box.height - tip.offsetHeight))}px`;
  };
  const show = (chart, ev) => {
    const cols = chart.querySelector('.cols'); if (!cols) return;
    const r = cols.getBoundingClientRect();
    const x = Math.min(Math.max(ev.clientX - r.left, 0), r.width);
    const y = Math.min(Math.max(ev.clientY - r.top, 0), r.height);
    const tip = cols.querySelector('.tip');
    let t; let cx;
    if (cols.classList.contains('plot')) {
      let list; try { list = JSON.parse(cols.dataset.tips); } catch { return; }
      const k = Math.round((x / r.width) * (list.length - 1)); t = list[k]; cx = (t.x / 100) * r.width;
      cols.querySelectorAll('.dot').forEach((d, j) => { d.style.left = `${t.x}%`; d.style.top = `${t.y[j]}%`; });
    } else {
      const items = cols.querySelectorAll('.col'); if (!items.length) return;
      const col = items[Math.min(items.length - 1, Math.floor((x / r.width) * items.length))];
      items.forEach((c) => c.classList.toggle('on', c === col));
      try { t = JSON.parse(col.dataset.tip); } catch { return; }
      const cr = col.getBoundingClientRect(); cx = cr.left - r.left + cr.width / 2;
    }
    cols.classList.add('hot');
    cols.style.setProperty('--sx', `${cx}px`); cols.style.setProperty('--sy', `${y}px`);
    tip.innerHTML = tipHtml(t); place(tip, r, cx, y);
  };
  // rings, segmented bars and ranked rows share one floating tooltip
  let ft = null;
  const floating = () => { if (!ft) { ft = document.createElement('div'); ft.className = 'ftip'; document.body.appendChild(ft); } return ft; };
  const clearFloat = () => {
    if (ft) ft.classList.remove('show');
    document.querySelectorAll('.seg i.on,.rank li.on').forEach((e) => e.classList.remove('on'));
    document.querySelectorAll('.ring circle[stroke-dasharray]').forEach((c) => c.removeAttribute('data-on'));
  };
  const float = (ev) => {
    const hit = ev.target.closest && ev.target.closest('.ring svg,.seg,.rank li');
    clearFloat(); if (!hit) return;
    let t;
    if (hit.matches('.ring svg')) {
      let parts; try { parts = JSON.parse(hit.dataset.parts); } catch { return; }
      const b = hit.getBoundingClientRect();
      let a = Math.atan2(ev.clientY - (b.top + b.height / 2), ev.clientX - (b.left + b.width / 2)) + Math.PI / 2; if (a < 0) a += 2 * Math.PI;
      let acc = 0; let k = parts.length - 1;
      for (let i = 0; i < parts.length; i++) { acc += parts[i].frac; if (a / (2 * Math.PI) <= acc) { k = i; break; } }
      t = parts[k]; const circles = hit.querySelectorAll('circle[stroke-dasharray]'); if (circles[k]) circles[k].setAttribute('data-on', '1');
    } else if (hit.matches('.seg')) {
      const items = [...hit.querySelectorAll('i')]; if (!items.length) return;
      let best = items[0]; let bd = 1e9;
      items.forEach((e) => { const b = e.getBoundingClientRect(); const d = Math.abs(b.left + b.width / 2 - ev.clientX); if (d < bd) { bd = d; best = e; } });
      best.classList.add('on'); try { t = JSON.parse(best.dataset.tip); } catch { return; }
    } else { hit.classList.add('on'); try { t = JSON.parse(hit.dataset.tip); } catch { return; } }
    const f = floating(); f.innerHTML = tipHtml(t); f.classList.add('show');
    const w = f.offsetWidth; const h = f.offsetHeight;
    f.style.left = `${ev.clientX + 16 + w > innerWidth ? ev.clientX - w - 16 : ev.clientX + 16}px`;
    f.style.top = `${Math.max(4, Math.min(ev.clientY - 12, innerHeight - h - 4))}px`;
  };
  document.addEventListener('pointermove', (ev) => {
    const chart = ev.target.closest && ev.target.closest('.chart');
    document.querySelectorAll('.cols.hot').forEach((c) => { if (!chart || !chart.contains(c)) hide(c); });
    if (chart) show(chart, ev);
    float(ev);
  });
  document.addEventListener('pointerleave', () => { document.querySelectorAll('.cols.hot').forEach(hide); clearFloat(); }, true);
  document.addEventListener('pointercancel', () => { document.querySelectorAll('.cols.hot').forEach(hide); clearFloat(); });
})();
