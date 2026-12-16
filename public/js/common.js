const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (d) => (d ? new Date(d).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');

async function api(path, { method = 'GET', body, token } = {}) {
  const stop = new AbortController(); // a request that gets no answer fails instead of waiting forever
  const timer = setTimeout(() => stop.abort(), 20000);
  const res = await fetch(`/api${path}`, {
    signal: stop.signal,
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  clearTimeout(timer);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

const money = (amount, currency = 'KES') => `${currency} ${Number(amount || 0).toLocaleString()}`;
const duration = (value, unit) => `${value} ${value === 1 ? unit.replace(/s$/, '') : unit}`;
const speed = (down, up) => (down || up ? `${down || '∞'} down / ${up || '∞'} up Mbps` : 'Full speed');

// NUTTERX support: one button that opens a WhatsApp chat
const WA_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 01-13.4 7.8L3 21l1.3-4.4A9 9 0 1121 12z"/></svg>';
const SUPPORT_BUTTON = `<a class="btn wa" href="https://wa.me/254758891491?text=Hello%20NUTTERX%20support" target="_blank" rel="noopener">${WA_ICON}Chat with NUTTERX support</a>`;
const SUPPORT = SUPPORT_BUTTON;
