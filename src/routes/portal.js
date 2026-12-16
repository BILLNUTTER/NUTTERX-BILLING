// Public endpoints used by the captive portal
const router = require('express').Router();
const { Account, Isp, Package, Voucher, Router, Session, Command } = require('../models');
const { connect, disconnect, sweep, isOnline, OPEN } = require('../sessions');
const { log } = require('../lib');

const MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
const IPV4 = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;

async function load(key) {
  const nas = await Router.findOne({ portalKey: String(key) });
  const isp = nas && (await Isp.findById(nas.isp));
  return isp && isp.active ? { nas, isp } : null;
}

// Shared purchases show the code and how many devices are on it
async function view(s) {
  const base = { id: s.id, status: s.status, expiresAt: s.expiresAt, packageName: s.packageName, devices: s.devices, now: new Date(),
    // true until the router has picked up the instruction to put this device online
    queued: !!(await Command.exists({ session: s._id, type: 'connect' })) };
  if (s.devices > 1) Object.assign(base, { joinCode: s.joinCode, used: await Session.countDocuments({ group: s.group, status: { $in: OPEN } }) });
  return base;
}

router.param('key', async (req, res, next, key) => {
  req.found = await load(key);
  if (!req.found) return res.status(404).json({ error: 'This WiFi portal is not available' });
  next();
});

// Everything the portal page shows. Speeds are deliberately left out.
async function offer({ nas, isp }, device) {
  const mac = String(device || '').toUpperCase();
  const [current, packages] = await Promise.all([
    // time left, or a request from the last two minutes; older leftovers are not shown
    MAC.test(mac) ? Session.findOne({ router: nas._id, mac, $or: [
      { status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
      { status: 'pending', createdAt: { $gt: new Date(Date.now() - 120000) } },
    ] }) : null,
    Package.find({ isp: isp._id, active: true, type: { $ne: 'pppoe' } }).sort('price'),
  ]);
  const { welcome, color, theme, title, showSteps, steps, showVoucher } = isp.portal;
  return {
    isp: isp.name, phone: isp.phone, currency: isp.currency,
    portal: { welcome, color, theme, title, showSteps, steps, showVoucher },
    packages: packages.map((p) => ({
      id: p.id, name: p.name, price: p.price, durationValue: p.durationValue, durationUnit: p.durationUnit, devices: p.devices,
    })),
    session: current && (await view(current)),
  };
}

router.get('/:key', async (req, res) => {
  await Promise.race([sweep().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
  res.json(await offer(req.found, req.query.mac));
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

// Free packages
router.post('/:key/connect', async (req, res) => {
  const d = await checkDevice(req, res);
  if (!d) return;
  const pkg = await Package.findOne({ _id: req.body.package, isp: d.isp._id, active: true, type: { $ne: 'pppoe' } });
  if (!pkg) return res.status(404).json({ error: 'That package is no longer available' });
  if (pkg.price > 0) return res.status(402).json({ error: 'Online payment is coming soon. Use a voucher for this package.' });
  const open = await current(d);
  if (open?.status === 'pending' && String(open.package) === pkg.id) return res.json(await view(open)); // double tap
  if (pkg.cooldownMinutes > 0) {
    const since = new Date(Date.now() - pkg.cooldownMinutes * 60000);
    if (await Session.exists({ isp: d.isp._id, mac: d.mac, package: pkg._id, startedAt: { $gte: since } })) {
      return res.status(429).json({ error: 'You already used this free package. Please try again later.' });
    }
  }
  res.status(201).json(await view(await connect({ isp: d.isp, router: d.nas, pkg, mac: d.mac, ip: d.ip, source: 'free' })));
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
  const code = String(req.body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const send = async (session) => res.status(201).json(await view(session));
  const voucher = await Voucher.findOneAndUpdate(
    { isp: d.isp._id, code, status: 'unused' }, { status: 'used', mac: d.mac, usedAt: new Date() },
  );
  const pkg = voucher && (await Package.findById(voucher.package));
  if (pkg) {
    log(d.isp._id, 'portal', `Voucher ${code} redeemed by ${d.mac}`);
    return send(await connect({ isp: d.isp, router: d.nas, pkg, mac: d.mac, ip: d.ip, source: 'voucher', voucher: voucher._id, joinCode: code }));
  }

  // or join a purchase that allows more devices
  const parent = code.length >= 6 && (await Session.findOne({ isp: d.isp._id, joinCode: code, status: 'active', expiresAt: { $gte: new Date() } }));
  const shared = parent && parent.devices > 1 && (await Package.findById(parent.package));
  if (shared) {
    const others = await Session.countDocuments({ group: parent.group, status: { $in: OPEN }, mac: { $ne: d.mac } });
    if (others >= parent.devices) return res.status(409).json({ error: `This code is already on ${parent.devices} devices` });
    return send(await connect({ isp: d.isp, router: d.nas, pkg: shared, mac: d.mac, ip: d.ip, source: 'shared', parent }));
  }
  keys.forEach(([k]) => miss(k));
  res.status(404).json({ error: 'That voucher code is wrong or already used' });
});

// Another device signs in with the username and 4-digit password the ISP gave the customer
router.post('/:key/signin', async (req, res) => {
  const d = await checkDevice(req, res);
  if (!d) return;
  const keys = [[`${d.nas.id}:${d.mac}`, 8], [d.nas.id, 60]];
  if (keys.some(([k, max]) => tooMany(k, max))) return res.status(429).json({ error: 'Too many wrong attempts. Try again in 10 minutes.' });
  const username = String(req.body.username || '').trim().toLowerCase();
  const pin = String(req.body.pin || '').trim().slice(0, 12);
  const account = username && (await Account.findOne({ isp: d.isp._id, username }));
  if (!account || account.pin !== pin) {
    keys.forEach(([k]) => miss(k));
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  const parent = await Session.findOne({ isp: d.isp._id, account: account._id, status: 'active', expiresAt: { $gt: new Date() } }).sort('-createdAt');
  if (!parent) return res.status(404).json({ error: 'This account has no package running. Choose a package instead.' });
  // this device now belongs to the account
  for (const other of await Account.find({ isp: d.isp._id, macs: d.mac, _id: { $ne: account._id } })) {
    other.macs = other.macs.filter((m) => m !== d.mac);
    await other.save();
  }
  if (!account.macs.includes(d.mac)) { account.macs.push(d.mac); await account.save(); }
  if (parent.mac === d.mac) { // the same device, signing in again
    parent.ip = d.ip;
    await parent.save();
    await Command.deleteMany({ session: parent._id });
    await Command.create({ router: d.nas._id, session: parent._id, type: 'connect' });
    return res.status(201).json(await view(parent));
  }
  const pkg = await Package.findById(parent.package);
  if (!pkg) return res.status(404).json({ error: 'That package is no longer available' });
  if (parent.devices > 1) {
    const others = await Session.countDocuments({ group: parent.group, status: { $in: OPEN }, mac: { $ne: d.mac } });
    if (others >= parent.devices) return res.status(409).json({ error: `This account is already on ${parent.devices} devices` });
  } else {
    await disconnect(parent, 'replaced'); // one device: the package moves to this one
  }
  log(d.isp._id, 'portal', `${account.username} signed in on ${d.mac}`);
  res.status(201).json(await view(await connect({ isp: d.isp, router: d.nas, pkg, mac: d.mac, ip: d.ip, source: 'shared', parent, account })));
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
  res.json(await view(s));
});

router.get('/:key/session/:id', async (req, res) => {
  const s = await Session.findOne({ _id: req.params.id, router: req.found.nas._id });
  if (!s) return res.status(404).json({ error: 'Session not found' });
  res.json(await view(s));
});

module.exports = router;
// used to build the portal page itself
module.exports.pageData = async (key, mac) => {
  const found = await load(key);
  if (!found) return null;
  // cleanup is quick, but never worth more than a second of waiting
  await Promise.race([sweep().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
  return offer(found, mac);
};
