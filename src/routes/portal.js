// Public endpoints used by the captive portal
const router = require('express').Router();
const { Isp, Package, Voucher, Router, Session, Command } = require('../models');
const { connect, sweep, isOnline, OPEN } = require('../sessions');
const { log } = require('../lib');

const MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
const IPV4 = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;

async function load(key) {
  const nas = await Router.findOne({ portalKey: String(key) });
  const isp = nas && (await Isp.findById(nas.isp));
  return isp && isp.active ? { nas, isp } : null;
}

const view = (s) => ({ id: s.id, status: s.status, expiresAt: s.expiresAt, packageName: s.packageName, now: new Date() });

router.param('key', async (req, res, next, key) => {
  req.found = await load(key);
  if (!req.found) return res.status(404).json({ error: 'This WiFi portal is not available' });
  next();
});

router.get('/:key', async (req, res) => {
  const { nas, isp } = req.found;
  await sweep();
  const mac = String(req.query.mac || '').toUpperCase();
  const current = MAC.test(mac) ? await Session.findOne({ router: nas._id, mac, status: { $in: OPEN } }) : null;
  const packages = await Package.find({ isp: isp._id, active: true, type: { $ne: 'pppoe' } }).sort('price');
  res.json({
    isp: isp.name, phone: isp.phone, currency: isp.currency, portal: isp.portal,
    packages: packages.map((p) => ({
      id: p.id, name: p.name, price: p.price, durationValue: p.durationValue, durationUnit: p.durationUnit,
      downMbps: p.downMbps, upMbps: p.upMbps,
    })),
    session: current && view(current),
  });
});

// Shared checks before a device can be put online
async function checkDevice(req, res) {
  const { nas, isp } = req.found;
  const mac = String(req.body.mac || '').toUpperCase();
  const ip = String(req.body.ip || '');
  const fail = (status, error) => { res.status(status).json({ error }); return null; };
  if (!MAC.test(mac) || !IPV4.test(ip)) return fail(400, 'Join the WiFi network first, then open this page again');
  if (isp.blockedMacs.includes(mac)) return fail(403, 'This device is blocked. Contact your provider.');
  if (!isOnline(nas)) return fail(503, 'The router is offline. Try again shortly.');
  await sweep();
  return { nas, isp, mac, ip };
}

const current = (d) => Session.findOne({ router: d.nas._id, mac: d.mac, status: { $in: OPEN } });
// drop old removal jobs so they cannot undo the new connection
const clearOld = async (d) => {
  const old = await Session.find({ router: d.nas._id, mac: d.mac });
  await Command.deleteMany({ session: { $in: old.map((s) => s._id) } });
};

// Free packages
router.post('/:key/connect', async (req, res) => {
  const d = await checkDevice(req, res);
  if (!d) return;
  const open = await current(d);
  if (open) return res.json(view(open));

  const pkg = await Package.findOne({ _id: req.body.package, isp: d.isp._id, active: true, type: { $ne: 'pppoe' } });
  if (!pkg) return res.status(404).json({ error: 'That package is no longer available' });
  if (pkg.price > 0) return res.status(402).json({ error: 'Online payment is coming soon. Use a voucher for this package.' });
  if (pkg.cooldownMinutes > 0) {
    const since = new Date(Date.now() - pkg.cooldownMinutes * 60000);
    if (await Session.exists({ isp: d.isp._id, mac: d.mac, package: pkg._id, startedAt: { $gte: since } })) {
      return res.status(429).json({ error: 'You already used this free package. Please try again later.' });
    }
  }
  await clearOld(d);
  res.status(201).json(view(await connect({ isp: d.isp, router: d.nas, pkg, mac: d.mac, ip: d.ip, source: 'free' })));
});

// Limit voucher guessing (all hotspot phones can share one address, so count per router and device)
const misses = new Map();
const tooMany = (key, max) => (misses.get(key) || []).filter((t) => Date.now() - t < 600000).length >= max;
const miss = (key) => misses.set(key, [...(misses.get(key) || []).filter((t) => Date.now() - t < 600000), Date.now()]);

router.post('/:key/voucher', async (req, res) => {
  const d = await checkDevice(req, res);
  if (!d) return;
  const keys = [[`${d.nas.id}:${d.mac}`, 8], [d.nas.id, 60]];
  if (keys.some(([k, max]) => tooMany(k, max))) return res.status(429).json({ error: 'Too many wrong codes. Try again in 10 minutes.' });
  if (await current(d)) return res.status(409).json({ error: 'This device is already connected' });

  const code = String(req.body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const voucher = await Voucher.findOneAndUpdate(
    { isp: d.isp._id, code, status: 'unused' }, { status: 'used', mac: d.mac, usedAt: new Date() },
  );
  const pkg = voucher && (await Package.findById(voucher.package));
  if (!pkg) {
    keys.forEach(([k]) => miss(k));
    return res.status(404).json({ error: 'That voucher code is wrong or already used' });
  }
  await clearOld(d);
  log(d.isp._id, 'portal', `Voucher ${code} redeemed by ${d.mac}`);
  res.status(201).json(view(await connect({ isp: d.isp, router: d.nas, pkg, mac: d.mac, ip: d.ip, source: 'voucher', voucher: voucher._id })));
});

// Sign an already paid-for device in again, for example after a router restart
router.post('/:key/reconnect', async (req, res) => {
  const d = await checkDevice(req, res);
  if (!d) return;
  const s = await current(d);
  if (!s) return res.status(404).json({ error: 'No active package for this device' });
  if (s.status === 'active') {
    s.ip = d.ip;
    await s.save();
    await Command.deleteMany({ session: s._id });
    await Command.create({ router: d.nas._id, session: s._id, type: 'connect' });
  }
  res.json(view(s));
});

router.get('/:key/session/:id', async (req, res) => {
  const s = await Session.findOne({ _id: req.params.id, router: req.found.nas._id });
  if (!s) return res.status(404).json({ error: 'Session not found' });
  res.json(view(s));
});

module.exports = router;
