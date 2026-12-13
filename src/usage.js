// Turns the router's byte counters into usage history and live speed samples
const { Session, Client, Package, Usage } = require('./models');

const STARTED = Date.now();
const last = new Map();    // router|username -> previous counters
const samples = new Map(); // router|username -> recent speeds, newest last
const watched = new Map(); // router id -> until when someone is looking at a live graph

// the server's local calendar day, as YYYY-MM-DD
const localDay = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const watch = (routerId) => watched.set(String(routerId), Date.now() + 20000);
const isWatched = (routerId) => (watched.get(String(routerId)) || 0) > Date.now();
const live = (routerId, username) => (samples.get(`${routerId}|${username}`) || []).filter((s) => Date.now() - s.t < 900000);

async function record(nas, body) {
  const now = Date.now();
  const day = localDay(now);
  const ppp = [];
  for (const line of String(body || '').split('\n').slice(0, 2000)) {
    const [kind, username, upText, downText] = line.trim().split('|');
    const up = Number(upText);
    const down = Number(downText);
    if (!['H', 'E'].includes(kind) || !username || !Number.isFinite(up) || !Number.isFinite(down)) continue;

    let label;
    let packageName;
    let startedAfterBoot = false;
    if (kind === 'H') {
      const s = await Session.findOne({ router: nas._id, username, status: 'active' });
      if (!s) continue;
      label = s.mac;
      packageName = s.packageName;
      startedAfterBoot = s.startedAt?.getTime() > STARTED;
    } else {
      ppp.push(username);
      const c = await Client.findOne({ router: nas._id, username });
      if (!c) continue;
      label = c.name;
      packageName = (await Package.findById(c.package))?.name;
    }

    const key = `${nas.id}|${username}`;
    const prev = last.get(key);
    last.set(key, { up, down, t: now });
    if (!prev && !startedAfterBoot) continue;
    const delta = (cur, old) => (old === undefined || cur < old ? cur : cur - old); // counters restart at 0
    const dUp = delta(up, prev?.up);
    const dDown = delta(down, prev?.down);
    const elapsed = prev ? Math.max(1, (now - prev.t) / 1000) : 0;
    if (elapsed) {
      const list = samples.get(key) || [];
      list.push({ t: now, down: (dDown * 8) / elapsed / 1e6, up: (dUp * 8) / elapsed / 1e6 });
      samples.set(key, list.slice(-120));
    }

    const where = { isp: nas.isp, router: nas._id, username, packageName, day };
    const row = (await Usage.findOne(where)) || (await Usage.create({ ...where, kind: kind === 'H' ? 'hotspot' : 'pppoe', label }));
    row.down += dDown;
    row.up += dUp;
    row.seconds += Math.min(90, Math.round(elapsed)); // ignore long gaps
    row.label = label;
    await row.save();
  }
  nas.pppOnline = ppp;
  nas.usageAt = now;
}

const lastUsage = new Map();
// Ask often while someone watches, otherwise once a minute
const due = (nas) => isWatched(nas._id) || Date.now() - (lastUsage.get(nas.id) || 0) > 60000;
const received = (nas) => lastUsage.set(nas.id, Date.now());

module.exports = { record, watch, live, due, received, localDay };
