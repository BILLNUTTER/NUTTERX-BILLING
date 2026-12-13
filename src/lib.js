const crypto = require('crypto');
const { Isp, Package, Log, Session, Router } = require('./models');

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440, weeks: 10080, months: 43200 };

// Every value that reaches a router script or the database is checked here
function readPackage(body) {
  const name = String(body.name || '').trim().slice(0, 40);
  const price = Number(body.price || 0);
  const durationValue = Number(body.durationValue);
  const durationUnit = String(body.durationUnit);
  const downMbps = Number(body.downMbps || 0);
  const upMbps = Number(body.upMbps || 0);
  const cooldownMinutes = Number(body.cooldownMinutes || 0);
  const minutes = durationValue * UNIT_MINUTES[durationUnit];
  const speedOk = (v) => Number.isFinite(v) && v >= 0 && v <= 10000;
  const bad = (error) => ({ error });

  if (!name) return bad('Give the package a name');
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return bad('Price must be 0 or more');
  if (!Number.isInteger(durationValue) || durationValue < 1 || !(minutes <= 525600)) return bad('Duration must be a whole number, up to one year');
  if (!speedOk(downMbps) || !speedOk(upMbps)) return bad('Speed must be between 0 and 10000 Mbps');
  if (!Number.isInteger(cooldownMinutes) || cooldownMinutes < 0 || cooldownMinutes > 525600) return bad('Wait time must be 0 or more minutes');
  const type = body.type === 'pppoe' ? 'pppoe' : 'hotspot';
  return {
    data: { type, name, price, durationValue, durationUnit, minutes, downMbps, upMbps, cooldownMinutes, active: body.active !== false && body.active !== 'false' },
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

module.exports = { readPackage, log, seedIsp, seedAll, voucherCode, weekChart, migrateRouters, addPeriod };
