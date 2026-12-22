// Turns the router's byte counters into usage history and live speed samples
const { Session, Client, Package, Usage, Counter } = require('./models');

// the local calendar day, as YYYY-MM-DD
const localDay = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const isWatched = (nas) => !!nas.watchUntil && nas.watchUntil > Date.now();
// someone opened a live graph: ask the router for readings often for a while
async function watch(nas) {
  if (nas.watchUntil && nas.watchUntil - Date.now() > 10000) return;
  nas.watchUntil = new Date(Date.now() + 30000);
  await nas.save();
}
const live = async (routerId, username) => ((await Counter.findOne({ router: routerId, username }))?.samples || [])
  .filter((s) => Date.now() - s.t < 900000);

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
    let justStarted = false;
    if (kind === 'H') {
      const s = await Session.findOne({ router: nas._id, username, status: 'active' });
      if (!s) continue;
      label = s.mac;
      packageName = s.packageName;
      s.seenAt = new Date(now);
      await s.save();
      justStarted = now - s.startedAt?.getTime() < 120000;
    } else {
      ppp.push(username);
      const c = await Client.findOne({ router: nas._id, username });
      if (!c) continue;
      label = c.name;
      packageName = (await Package.findById(c.package))?.name;
    }

    const found = await Counter.findOne({ router: nas._id, username });
    const counter = found || (await Counter.create({ router: nas._id, username }));
    const delta = (cur, old) => (old === undefined || old === null || cur < old ? cur : cur - old); // counters restart at 0
    // the first reading of someone already online is only a starting point
    const known = !!found || justStarted;
    const dUp = known ? delta(up, counter.up) : 0;
    const dDown = known ? delta(down, counter.down) : 0;
    const elapsed = found ? Math.max(1, (now - counter.at) / 1000) : 0;
    Object.assign(counter, { up, down, at: new Date(now) });
    if (elapsed && elapsed < 180) {
      counter.samples = [...counter.samples, { t: now, down: (dDown * 8) / elapsed / 1e6, up: (dUp * 8) / elapsed / 1e6 }].slice(-120);
    }
    await counter.save();
    if (!known) continue;

    const where = { isp: nas.isp, router: nas._id, username, packageName, day };
    const row = (await Usage.findOne(where)) || (await Usage.create({ ...where, kind: kind === 'H' ? 'hotspot' : 'pppoe', label }));
    row.down += dDown;
    row.up += dUp;
    row.seconds += Math.min(90, Math.round(elapsed)); // ignore long gaps
    row.label = label;
    await row.save();
  }
  await markOnline(nas, ppp);
  nas.usageAt = now;
}

// Ask often while someone watches, otherwise once a minute
// Ask every 10 seconds while someone watches, otherwise once a minute (each ask costs the router a web request)
const due = (nas) => Date.now() - (nas.usageAt || 0) > (isWatched(nas) ? 9000 : 60000);

module.exports = { record, watch, live, due, localDay, isWatched };

// Remember when each PPPoE login came online, so the dashboard can show a running uptime
async function markOnline(nas, names) {
  nas.pppOnline = names;
  const on = new Set(names);
  for (const c of await Client.find({ router: nas._id })) {
    if (on.has(c.username) && !c.onlineSince) { c.onlineSince = new Date(); await c.save(); }
    else if (!on.has(c.username) && c.onlineSince) { c.onlineSince = undefined; await c.save(); }
  }
}
module.exports.markOnline = markOnline;

// RouterOS writes uptime as 1w2d03:04:05 or 1w2d3h4m5s
function parseUptime(text) {
  const t = String(text || '');
  const unit = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  const clock = t.match(/(\d+):(\d{2}):(\d{2})\s*$/);
  const head = clock ? t.slice(0, clock.index) : t;
  if (clock) total += Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  for (const m of head.matchAll(/(\d+)([wdhms])/g)) total += Number(m[1]) * unit[m[2]];
  return total;
}
module.exports.parseUptime = parseUptime;
