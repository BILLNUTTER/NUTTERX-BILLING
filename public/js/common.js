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

// NUTTERX support for ISPs
const SUPPORT = '<a href="https://wa.me/254758891491" target="_blank" rel="noopener">WhatsApp</a> · <a href="tel:+254758891491">Call +254758891491</a> · <a href="https://whatsapp.com/channel/0029VbCcIrFEAKWNxpi8qR2V" target="_blank" rel="noopener">WhatsApp channel</a>';
