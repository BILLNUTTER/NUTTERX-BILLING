const crypto = require('crypto');
const { Isp, Package, Log, Session, Router } = require('./models');

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440, weeks: 10080, months: 43200 };

const PRESETS = {
  '30m': [30, 'minutes'], '1h': [1, 'hours'], '2h': [2, 'hours'], '3h': [3, 'hours'], '6h': [6, 'hours'], '12h': [12, 'hours'],
  '1d': [1, 'days'], '2d': [2, 'days'], '3d': [3, 'days'], '1w': [1, 'weeks'], '2w': [2, 'weeks'],
  '1mo': [1, 'months'], '2mo': [2, 'months'], '3mo': [3, 'months'], '6mo': [6, 'months'], '12mo': [12, 'months'],
};

// "45m", "5 hours", "10d", "2 weeks", "1 month"
function parseDuration(text) {
  const found = String(text || '').trim().toLowerCase().match(/^(\d+)\s*(mo|months?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)$/);
  if (!found) return null;
  const u = found[2];
  const unit = u.startsWith('mo') ? 'months' : u[0] === 'm' ? 'minutes' : u[0] === 'h' ? 'hours' : u[0] === 'd' ? 'days' : 'weeks';
  return [Number(found[1]), unit];
}

// "upload/download" such as "3M/3M" or "512k/2M"; empty means no limit
function parseSpeed(text) {
  const value = String(text || '').trim();
  if (!value) return [0, 0];
  const found = value.match(/^(\d+(?:\.\d+)?)\s*([km])\s*\/\s*(\d+(?:\.\d+)?)\s*([km])$/i);
  if (!found) return null;
  const mbps = (n, unit) => (unit.toLowerCase() === 'k' ? Number(n) / 1000 : Number(n));
  return [mbps(found[1], found[2]), mbps(found[3], found[4])];
}

// Every value that reaches a router script or the database is checked here
function readPackage(body) {
  const name = String(body.name || '').trim().slice(0, 40);
  const price = Number(body.price || 0);
  const type = body.type === 'pppoe' ? 'pppoe' : 'hotspot';
  const duration = body.duration === 'custom' ? parseDuration(body.customDuration) : PRESETS[body.duration];
  const [durationValue, durationUnit] = duration || [];
  const speeds = parseSpeed(body.speed);
  const [upMbps, downMbps] = speeds || [];
  // only free hotspot packages have a waiting time; only hotspot packages count devices
  const cooldownMinutes = type === 'hotspot' && price === 0 ? Number(body.cooldownMinutes || 0) : 0;
  const devices = type === 'hotspot' ? Number(body.devices || 1) : 1;
  const minutes = durationValue * UNIT_MINUTES[durationUnit];
  const speedOk = (v) => Number.isFinite(v) && v >= 0 && v <= 10000;
  const bad = (error) => ({ error });

  if (!name) return bad('Give the package a name');
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return bad('Price must be 0 or more');
  if (!duration || durationValue < 1 || !(minutes <= 525600)) return bad('Choose a duration, or type one such as 45m, 5h or 10d (up to one year)');
  if (!speeds || !speedOk(downMbps) || !speedOk(upMbps)) return bad('Speed is upload/download, for example 3M/3M');
  if (!Number.isInteger(devices) || devices < 1 || devices > 50) return bad('Devices must be 1 to 50');
  if (!Number.isInteger(cooldownMinutes) || cooldownMinutes < 0 || cooldownMinutes > 525600) return bad('Wait time must be 0 or more minutes');
  return {
    data: { devices, type, name, price, durationValue, durationUnit, minutes, downMbps, upMbps, cooldownMinutes, active: body.active !== false && body.active !== 'false' },
  };
}

const log = (isp, actor, action) => Log.create({ isp, actor, action }).catch((e) => console.error(e.message));

// Every ISP starts with one free package; version 0.1 test plan settings are carried over
async function seedIsp(isp, minutes) {
  if (isp.seeded) return;
  const old = isp.testPlan || {};
  const mins = old.minutes || minutes;
  await Package.create({
    isp: isp._id, name: old.name || 'Free Test', price: 0, durationValue: mins, durationUnit: 'minutes', minutes: mins,
    cooldownMinutes: old.cooldownMinutes || 0, active: old.enabled !== false,
  });
  isp.seeded = true;
  await isp.save();
}

const seedAll = async (minutes) => {
  for (const isp of await Isp.find({ seeded: { $ne: true } })) await seedIsp(isp, minutes);
};

const voucherCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
  return Array.from({ length: 8 }, () => chars[crypto.randomInt(chars.length)]).join('');
};

// Routers linked with version 0.1/0.2 are already set up
async function migrateRouters() {
  for (const r of await Router.find({ configStatus: null })) {
    r.configStatus = r.lastSeen ? 'done' : 'new';
    if (r.lastSeen && r.hotspotPort) r.ports = [{ name: r.hotspotPort, hotspot: true, pppoe: false }];
    await r.save();
  }
}

// A date moved forward by one package period (months follow the calendar)
function addPeriod(from, pkg) {
  const date = new Date(from);
  if (pkg.durationUnit !== 'months') return new Date(date.getTime() + pkg.minutes * 60000);
  const day = date.getDate();
  date.setMonth(date.getMonth() + pkg.durationValue);
  if (date.getDate() !== day) date.setDate(0); // 31 Jan + 1 month = end of February
  return date;
}

// Records with the same device (MAC), or the same IP on a router within a day, are one client.
// Returns a function giving the client id for a MAC address.
function clientIds(sessions) {
  const parent = new Map();
  const find = (x) => {
    while (parent.has(x) && parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); }
    return x;
  };
  const since = Date.now() - 86400000; // addresses get handed to other devices over time
  for (const s of sessions) {
    if (!parent.has(s.mac)) parent.set(s.mac, s.mac);
    if (!s.ip || new Date(s.createdAt).getTime() < since) continue;
    const ip = `${s.router}|${s.ip}`;
    if (!parent.has(ip)) parent.set(ip, ip);
    const [a, b] = [find(s.mac), find(ip)];
    if (a !== b) parent.set(a, b);
  }
  return find;
}
// newest first in, one row per client out
const onePerClient = (sessions) => {
  const id = clientIds(sessions);
  const rows = new Map();
  for (const s of sessions) {
    const key = id(s.mac);
    const kept = rows.get(key);
    if (!kept || (kept.status !== 'active' && s.status === 'active')) rows.set(key, s);
  }
  return [...rows.values()];
};

// Connections per day for the last 7 days (server local time)
async function weekChart(filter) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const rows = await Session.find({ ...filter, createdAt: { $gte: start }, status: { $ne: 'failed' } }).select('createdAt').lean();
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(start);
    day.setDate(day.getDate() + i);
    return {
      label: day.toLocaleDateString('en', { weekday: 'short' }),
      count: rows.filter((r) => r.createdAt.toDateString() === day.toDateString()).length,
    };
  });
}

module.exports = { readPackage, log, seedIsp, seedAll, voucherCode, weekChart, migrateRouters, addPeriod, clientIds, onePerClient };
