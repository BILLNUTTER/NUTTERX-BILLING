// ISP dashboard API
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Isp, Package, Voucher, Router, Session, Command, Log } = require('../models');
const { sign, requireRole, loginLimit } = require('../auth');
const { disconnect, sweep, isOnline, OPEN } = require('../sessions');
const { installCommand } = require('../mikrotik');
const { readPackage, log, voucherCode, weekChart } = require('../lib');

router.post('/login', loginLimit, async (req, res) => {
  const isp = await Isp.findOne({ username: String(req.body.username || '').toLowerCase() });
  if (!isp || !(await bcrypt.compare(String(req.body.password || ''), isp.passwordHash))) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  if (!isp.active) return res.status(403).json({ error: 'This account is suspended. Contact NUTTERX.' });
  log(isp._id, isp.username, 'Signed in');
  res.json({ token: sign({ role: 'isp', id: isp.id }) });
});

router.use(requireRole('isp'), async (req, res, next) => {
  req.isp = await Isp.findById(req.user.id);
  req.asAdmin = req.user.by === 'staff';
  if (!req.isp || (!req.isp.active && !req.asAdmin)) return res.status(401).json({ error: 'Account not available' });
  req.actor = req.asAdmin ? 'admin' : req.isp.username;
  next();
});

const mine = (req, extra = {}) => ({ isp: req.isp._id, ...extra });
const routerView = (r) => ({
  id: r.id, name: r.name, hotspotPort: r.hotspotPort, lastSeen: r.lastSeen,
  online: isOnline(r), command: installCommand(r), portalPath: `/portal.html?r=${r.portalKey}`,
});
const sessionList = async (filter, limit = 200) => {
  const [sessions, routers] = await Promise.all([
    Session.find(filter).sort('-createdAt').limit(limit).select('-password').lean(), Router.find({ isp: filter.isp }),
  ]);
  const names = new Map(routers.map((r) => [String(r._id), r.name]));
  return sessions.map((s) => ({ ...s, routerName: names.get(String(s.router)) || '-' }));
};

router.get('/me', (req, res) => {
  const { name, username, phone, email, currency, portal, blockedMacs } = req.isp;
  res.json({ name, username, phone, email, currency, portal, blockedMacs, asAdmin: req.asAdmin });
});

router.get('/overview', async (req, res) => {
  await sweep();
  const [routers, packages, active, total, vouchers, chart, recent, devices] = await Promise.all([
    Router.find(mine(req)), Package.countDocuments(mine(req, { active: true })),
    Session.countDocuments(mine(req, { status: 'active' })), Session.countDocuments(mine(req, { status: { $ne: 'failed' } })),
    Voucher.countDocuments(mine(req, { status: 'unused' })), weekChart(mine(req)), sessionList(mine(req), 6),
    Session.find(mine(req)).select('mac').lean(),
  ]);
  res.json({
    stats: {
      routers: routers.length, online: routers.filter(isOnline).length, packages, active, total, vouchers,
      customers: new Set(devices.map((d) => d.mac)).size,
    },
    chart, recent,
  });
});

/* Packages */
router.get('/packages', async (req, res) => res.json({ packages: await Package.find(mine(req)).sort('price').lean() }));

router.post('/packages', async (req, res) => {
  const { data, error } = readPackage(req.body);
  if (error) return res.status(400).json({ error });
  await Package.create({ ...data, isp: req.isp._id });
  log(req.isp._id, req.actor, `Added package ${data.name}`);
  res.status(201).json({ ok: true });
});

router.put('/packages/:id', async (req, res) => {
  const { data, error } = readPackage(req.body);
  if (error) return res.status(400).json({ error });
  if (!(await Package.findOneAndUpdate(mine(req, { _id: req.params.id }), data))) return res.status(404).json({ error: 'Package not found' });
  log(req.isp._id, req.actor, `Updated package ${data.name}`);
  res.json({ ok: true });
});

router.delete('/packages/:id', async (req, res) => {
  const pkg = await Package.findOneAndDelete(mine(req, { _id: req.params.id }));
  if (!pkg) return res.status(404).json({ error: 'Package not found' });
  await Voucher.deleteMany({ package: pkg._id, status: 'unused' });
  log(req.isp._id, req.actor, `Deleted package ${pkg.name}`);
  res.json({ ok: true });
});

/* Vouchers */
router.get('/vouchers', async (req, res) => {
  const [vouchers, packages] = await Promise.all([
    Voucher.find(mine(req)).sort('-createdAt').limit(500).lean(), Package.find(mine(req)).lean(),
  ]);
  const names = new Map(packages.map((p) => [String(p._id), p.name]));
  res.json({
    vouchers: vouchers.map((v) => ({ ...v, packageName: names.get(String(v.package)) || '(deleted)' })),
    packages: packages.map((p) => ({ id: p._id, name: p.name })),
  });
});

router.post('/vouchers', async (req, res) => {
  const count = Number(req.body.count);
  const pkg = await Package.findOne(mine(req, { _id: req.body.package }));
  if (!pkg) return res.status(400).json({ error: 'Choose a package' });
  if (!Number.isInteger(count) || count < 1 || count > 200) return res.status(400).json({ error: 'Create between 1 and 200 vouchers at a time' });
  for (let i = 0; i < count; i++) await Voucher.create({ isp: req.isp._id, package: pkg._id, code: voucherCode() });
  log(req.isp._id, req.actor, `Created ${count} vouchers for ${pkg.name}`);
  res.status(201).json({ ok: true });
});

router.delete('/vouchers/:id', async (req, res) => {
  if (!(await Voucher.findOneAndDelete(mine(req, { _id: req.params.id })))) return res.status(404).json({ error: 'Voucher not found' });
  res.json({ ok: true });
});

/* Routers */
router.get('/routers', async (req, res) => res.json({ routers: (await Router.find(mine(req)).sort('-createdAt')).map(routerView) }));

router.post('/routers', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40);
  const hotspotPort = String(req.body.hotspotPort || '').trim();
  if (!name) return res.status(400).json({ error: 'Give the router a name' });
  if (hotspotPort && !/^[A-Za-z0-9_.-]{1,30}$/.test(hotspotPort)) {
    return res.status(400).json({ error: 'Port name can only have letters, numbers, dot, dash and underscore' });
  }
  await Router.create({
    isp: req.isp._id, name, hotspotPort,
    token: crypto.randomBytes(16).toString('hex'),
    portalKey: crypto.randomBytes(6).toString('hex'),
  });
  log(req.isp._id, req.actor, `Added router ${name}`);
  res.status(201).json({ ok: true });
});

router.delete('/routers/:id', async (req, res) => {
  const found = await Router.findOneAndDelete(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  await Command.deleteMany({ router: found._id });
  await Session.deleteMany({ router: found._id });
  log(req.isp._id, req.actor, `Deleted router ${found.name}`);
  res.json({ ok: true });
});

/* Users and customers */
router.get('/sessions', async (req, res) => {
  await sweep();
  res.json({ sessions: await sessionList(mine(req)) });
});

router.post('/sessions/:id/disconnect', async (req, res) => {
  const s = await Session.findOne(mine(req, { _id: req.params.id, status: { $in: OPEN } }));
  if (!s) return res.status(404).json({ error: 'That user is not connected' });
  await disconnect(s);
  log(req.isp._id, req.actor, `Disconnected ${s.mac}`);
  res.json({ ok: true });
});

router.get('/customers', async (req, res) => {
  const sessions = await Session.find(mine(req, { status: { $ne: 'failed' } })).sort('-createdAt').lean();
  const map = new Map();
  for (const s of sessions) { // newest first
    const c = map.get(s.mac) || { mac: s.mac, visits: 0, lastSeen: s.createdAt, lastPackage: s.packageName, online: false };
    c.visits += 1;
    c.firstSeen = s.createdAt;
    c.online = c.online || s.status === 'active';
    map.set(s.mac, c);
  }
  for (const mac of req.isp.blockedMacs) if (!map.has(mac)) map.set(mac, { mac, visits: 0 });
  res.json({ customers: [...map.values()].map((c) => ({ ...c, blocked: req.isp.blockedMacs.includes(c.mac) })) });
});

router.post('/customers/block', async (req, res) => {
  const mac = String(req.body.mac || '').toUpperCase();
  if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) return res.status(400).json({ error: 'Enter a MAC address like AA:BB:CC:11:22:33' });
  const block = req.body.block !== false;
  req.isp.blockedMacs = block ? [...new Set([...req.isp.blockedMacs, mac])] : req.isp.blockedMacs.filter((m) => m !== mac);
  await req.isp.save();
  if (block) for (const s of await Session.find(mine(req, { mac, status: { $in: OPEN } }))) await disconnect(s);
  log(req.isp._id, req.actor, `${block ? 'Blocked' : 'Unblocked'} device ${mac}`);
  res.json({ ok: true });
});

/* Settings */
router.put('/profile', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 60);
  const currency = String(req.body.currency || '').trim().toUpperCase();
  if (!name || !/^[A-Z]{3}$/.test(currency)) return res.status(400).json({ error: 'Enter a business name and a 3-letter currency such as KES' });
  Object.assign(req.isp, { name, currency, phone: String(req.body.phone || '').slice(0, 30), email: String(req.body.email || '').slice(0, 80) });
  await req.isp.save();
  log(req.isp._id, req.actor, 'Updated business profile');
  res.json({ ok: true });
});

router.put('/portal', async (req, res) => {
  const color = String(req.body.color || '');
  if (!/^#[0-9a-f]{6}$/i.test(color)) return res.status(400).json({ error: 'Choose a colour' });
  req.isp.portal = { color, welcome: String(req.body.welcome || '').slice(0, 160), showVoucher: !!req.body.showVoucher };
  await req.isp.save();
  log(req.isp._id, req.actor, 'Updated captive portal design');
  res.json({ ok: true });
});

router.put('/password', async (req, res) => {
  const { current = '', next = '' } = req.body;
  if (req.asAdmin) return res.status(403).json({ error: 'Reset this password from the admin ISPs page' });
  if (!(await bcrypt.compare(String(current), req.isp.passwordHash))) return res.status(400).json({ error: 'Current password is wrong' });
  if (String(next).length < 6) return res.status(400).json({ error: 'New password needs 6+ characters' });
  req.isp.passwordHash = await bcrypt.hash(String(next), 10);
  await req.isp.save();
  log(req.isp._id, req.actor, 'Changed password');
  res.json({ ok: true });
});

router.get('/logs', async (req, res) => res.json({ logs: await Log.find(mine(req)).sort('-createdAt').limit(100).lean() }));

module.exports = router;
