// NUTTERX admin (staff) API
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const os = require('os');
const config = require('../config');
const { Isp, Package, Voucher, Router, Session, Client, Command, Log } = require('../models');
const { sign, requireRole, safeEqual, loginLimit } = require('../auth');
const { isOnline, disconnect, syncClient, OPEN } = require('../sessions');
const { readPackage, log, seedIsp, weekChart } = require('../lib');

router.post('/login', loginLimit, (req, res) => {
  const { key, username, password } = req.body;
  const ok = [
    safeEqual(key, config.staffKey),
    safeEqual(username, config.staffUser),
    safeEqual(password, config.staffPass),
  ].every(Boolean);
  if (!ok) return res.status(401).json({ error: 'Wrong username or password' });
  res.json({ token: sign({ role: 'staff' }) });
});

router.use(requireRole('staff'));

const withIsp = (rows, isps) => {
  const names = new Map(isps.map((i) => [String(i._id), i.name]));
  return rows.map((r) => ({ ...r, ispName: names.get(String(r.isp)) || '-' }));
};
const ispList = () => Isp.find().select('name username active phone email createdAt').sort('-createdAt').lean();

router.get('/overview', async (req, res) => {
  const [isps, routers, activeUsers, sessions, packages, chart, logs] = await Promise.all([
    ispList(), Router.find(), Session.countDocuments({ status: 'active' }),
    Session.countDocuments({ status: { $ne: 'failed' } }), Package.countDocuments(), weekChart({}),
    Log.find().sort('-createdAt').limit(8).lean(),
  ]);
  res.json({
    stats: {
      isps: isps.length, activeIsps: isps.filter((i) => i.active).length,
      routers: routers.length, online: routers.filter(isOnline).length, activeUsers, sessions, packages,
    },
    chart, logs: withIsp(logs, isps),
  });
});

router.get('/isps', async (req, res) => {
  const [isps, routers, active] = await Promise.all([
    ispList(), Router.find().select('isp').lean(), Session.find({ status: 'active' }).select('isp').lean(),
  ]);
  const count = (rows, id) => rows.filter((r) => String(r.isp) === String(id)).length;
  res.json({ isps: isps.map((i) => ({ ...i, routers: count(routers, i._id), online: count(active, i._id) })) });
});

router.post('/isps', async (req, res) => {
  const { name = '', username = '', password = '', phone = '', email = '' } = req.body;
  if (!String(name).trim() || !/^[a-z0-9._-]{3,30}$/i.test(username) || String(password).length < 6) {
    return res.status(400).json({ error: 'Enter a name, a username (3-30 letters or numbers) and a password of 6+ characters' });
  }
  if (await Isp.exists({ username: String(username).toLowerCase() })) return res.status(409).json({ error: 'That username is taken' });
  const isp = await Isp.create({
    name: String(name).slice(0, 60), username, phone: String(phone).slice(0, 30), email: String(email).slice(0, 80),
    passwordHash: await bcrypt.hash(String(password), 10),
  });
  await seedIsp(isp, config.testMinutes);
  log(isp._id, 'admin', `Created ISP ${isp.name}`);
  res.status(201).json({ ok: true });
});

router.patch('/isps/:id', async (req, res) => {
  const isp = await Isp.findById(req.params.id);
  if (!isp) return res.status(404).json({ error: 'ISP not found' });
  const { active, password, name, phone, email } = req.body;
  if (typeof active === 'boolean') isp.active = active;
  if (name !== undefined && String(name).trim()) isp.name = String(name).trim().slice(0, 60);
  if (phone !== undefined) isp.phone = String(phone).slice(0, 30);
  if (email !== undefined) isp.email = String(email).slice(0, 80);
  if (password) {
    if (String(password).length < 6) return res.status(400).json({ error: 'Password needs 6+ characters' });
    isp.passwordHash = await bcrypt.hash(String(password), 10);
  }
  await isp.save();
  log(isp._id, 'admin', typeof active === 'boolean' ? `${active ? 'Activated' : 'Suspended'} ${isp.name}` : `Updated ${isp.name}`);
  res.json({ ok: true });
});

// Open an ISP's dashboard without knowing its password
router.post('/isps/:id/login', async (req, res) => {
  const isp = await Isp.findById(req.params.id);
  if (!isp) return res.status(404).json({ error: 'ISP not found' });
  log(isp._id, 'admin', `Admin opened the ${isp.name} dashboard`);
  res.json({ token: sign({ role: 'isp', id: isp.id, by: 'staff' }) });
});

router.delete('/isps/:id', async (req, res) => {
  const isp = await Isp.findById(req.params.id);
  if (!isp) return res.status(404).json({ error: 'ISP not found' });
  const routers = await Router.find({ isp: isp._id });
  await Command.deleteMany({ router: { $in: routers.map((r) => r._id) } });
  for (const Model of [Session, Client, Voucher, Package, Router, Log]) await Model.deleteMany({ isp: isp._id });
  await isp.deleteOne();
  log(null, 'admin', `Deleted ISP ${isp.name}`);
  res.json({ ok: true });
});

router.get('/packages', async (req, res) => {
  const [isps, packages] = await Promise.all([ispList(), Package.find().sort('price').lean()]);
  res.json({ packages: withIsp(packages, isps), isps: isps.map((i) => ({ id: i._id, name: i.name })) });
});

// isp = an ISP id, or "all" to add the same package to every ISP
router.post('/packages', async (req, res) => {
  const { data, error } = readPackage(req.body);
  if (error) return res.status(400).json({ error });
  const isps = req.body.isp === 'all' ? await Isp.find() : [await Isp.findById(req.body.isp)].filter(Boolean);
  if (!isps.length) return res.status(400).json({ error: 'Create an ISP first, then choose it here' });
  for (const isp of isps) {
    await Package.create({ ...data, isp: isp._id });
    log(isp._id, 'admin', `Added package ${data.name}`);
  }
  res.status(201).json({ added: isps.length });
});

router.put('/packages/:id', async (req, res) => {
  const { data, error } = readPackage(req.body);
  if (error) return res.status(400).json({ error });
  delete data.type;
  if (!(await Package.findOneAndUpdate({ _id: req.params.id }, data))) return res.status(404).json({ error: 'Package not found' });
  for (const c of await Client.find({ package: req.params.id })) await syncClient(c);
  res.json({ ok: true });
});

router.delete('/packages/:id', async (req, res) => {
  if (await Client.exists({ package: req.params.id })) return res.status(409).json({ error: 'PPPoE clients are using this package' });
  const pkg = await Package.findOneAndDelete({ _id: req.params.id });
  if (!pkg) return res.status(404).json({ error: 'Package not found' });
  await Voucher.deleteMany({ package: pkg._id, status: 'unused' });
  log(pkg.isp, 'admin', `Deleted package ${pkg.name}`);
  res.json({ ok: true });
});

router.get('/routers', async (req, res) => {
  const [isps, routers] = await Promise.all([ispList(), Router.find().sort('-createdAt')]);
  res.json({
    routers: withIsp(routers.map((r) => ({ id: r.id, isp: r.isp, name: r.name, ports: r.ports, board: r.info?.board, lastSeen: r.lastSeen, online: isOnline(r) })), isps),
  });
});

router.get('/sessions', async (req, res) => {
  const [isps, sessions] = await Promise.all([ispList(), Session.find().sort('-createdAt').limit(200).select('-password').lean()]);
  res.json({ sessions: withIsp(sessions, isps) });
});

router.post('/sessions/:id/disconnect', async (req, res) => {
  const s = await Session.findOne({ _id: req.params.id, status: { $in: OPEN } });
  if (!s) return res.status(404).json({ error: 'That user is not connected' });
  await disconnect(s);
  log(s.isp, 'admin', `Disconnected ${s.mac}`);
  res.json({ ok: true });
});

router.get('/logs', async (req, res) => {
  const [isps, logs] = await Promise.all([ispList(), Log.find().sort('-createdAt').limit(200).lean()]);
  res.json({ logs: withIsp(logs, isps) });
});

router.get('/system', (req, res) => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const warnings = [];
  const host = new URL(config.publicUrl).hostname;
  if (/^\d+(\.\d+){3}$/.test(host) && !addresses.includes(host) && host !== '127.0.0.1') warnings.push(`PUBLIC_URL uses ${host}, but this computer's addresses are ${addresses.join(', ') || 'none'}. Routers may not reach it.`);
  if (config.staffPass === 'change-this-password') warnings.push('STAFF_PASSWORD is still the example password. Change it in .env.');
  if (!config.publicUrl.startsWith('https:')) warnings.push('PUBLIC_URL is plain HTTP. Use HTTPS before serving real customers over the internet.');
  res.json({
    version: require('../../package.json').version, publicUrl: config.publicUrl, addresses, warnings,
    node: process.version, database: mongoose.connection?.readyState === 1 ? 'connected' : 'not connected',
    uptimeSeconds: Math.round(process.uptime()), testMinutes: config.testMinutes,
  });
});

module.exports = router;
