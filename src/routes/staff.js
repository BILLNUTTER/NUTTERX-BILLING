// NUTTERX admin (staff) API
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const os = require('os');
const config = require('../config');
const { Signup, Account, Isp, Package, Voucher, Router, Session, Client, Command, Log, Plan, Payment, Usage } = require('../models');
const { sign, requireRole, safeEqual, loginLimit } = require('../auth');
const { isOnline, hotspotOnline, disconnect, OPEN } = require('../sessions');
const { statement } = require('../billing');
const { log, seedIsp, weekChart, onePerClient, clientIds } = require('../lib');
const { ispLink, NEW_NAME, RESERVED } = require('../links');
const signups = require('../signups');
const whatsapp = require('../whatsapp');
const mailer = require('../mail');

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
const ispList = () => Isp.find().select('name username active phone email createdAt plan currency').sort('-createdAt').lean();

router.get('/overview', async (req, res) => {
  const [isps, routers, openSessions, sessions, packages, chart, logs] = await Promise.all([
    ispList(), Router.find(), Session.find({ status: 'active' }).select('router seenAt startedAt status').lean(),
    Session.countDocuments({ status: { $ne: 'failed' } }), Plan.countDocuments(), weekChart({}),
    Log.find().sort('-createdAt').limit(8).lean(),
  ]);
  const byRouter = new Map(routers.map((r) => [String(r._id), r]));
  const activeUsers = openSessions.filter((x) => hotspotOnline(x, byRouter.get(String(x.router)))).length;
  const bills = await Promise.all(isps.map(statement));
  const total = (key) => Math.round(bills.reduce((n, b) => n + b[key], 0) * 100) / 100;
  res.json({
    stats: {
      billed: total('due'), received: total('paid'),
      isps: isps.length, activeIsps: isps.filter((i) => i.active).length,
      routers: routers.length, online: routers.filter(isOnline).length, activeUsers, sessions, packages,
    },
    chart, logs: withIsp(logs, isps), pendingSignups: await Signup.countDocuments({ status: 'pending' }),
  });
});

router.get('/isps', async (req, res) => {
  const [isps, routers, active] = await Promise.all([
    ispList(), Router.find().select('isp').lean(), Session.find({ status: 'active' }).select('isp').lean(),
  ]);
  const count = (rows, id) => rows.filter((r) => String(r.isp) === String(id)).length;
  const plans = await Plan.find().lean();
  res.json({
    plans: plans.map((p) => ({ id: p._id, name: p.name })),
    isps: await Promise.all(isps.map(async (i) => {
      const bill = await statement(i);
      return { ...i, link: ispLink(i.username), routers: count(routers, i._id), online: count(active, i._id), planName: bill.plan?.name, balance: bill.balance, currency: bill.currency };
    })),
  });
});

router.post('/isps', async (req, res) => {
  const { name = '', username = '', password = '', phone = '', email = '' } = req.body;
  if (!String(name).trim() || !NEW_NAME.test(String(username).toLowerCase()) || String(password).length < 6) {
    return res.status(400).json({ error: 'Enter a name, a username (3-30 letters, numbers or dashes) and a password of 6+ characters' });
  }
  // page names are reserved, and "admin" also marks our own actions in activity logs
  if (RESERVED.has(String(username).toLowerCase()) || (await Isp.exists({ username: String(username).toLowerCase() }))) {
    return res.status(409).json({ error: 'That username is taken' });
  }
  const isp = await Isp.create({
    name: String(name).slice(0, 60), username, phone: String(phone).slice(0, 30), email: String(email).slice(0, 80),
    passwordHash: await bcrypt.hash(String(password), 10),
  });
  const plan = (req.body.plan && (await Plan.findById(req.body.plan))) || (await Plan.findOne({ isDefault: true }));
  if (plan) { isp.plan = plan._id; await isp.save(); }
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
  if (req.body.plan !== undefined) isp.plan = req.body.plan ? (await Plan.findById(req.body.plan))?._id : null;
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
  for (const Model of [Session, Client, Voucher, Package, Router, Log, Payment, Usage]) await Model.deleteMany({ isp: isp._id });
  await isp.deleteOne();
  log(null, 'admin', `Deleted ISP ${isp.name}`);
  res.json({ ok: true });
});

/* Billing plans: what ISPs pay for this system */
function readPlan(body) {
  const num = (v) => Number(v || 0);
  const data = {
    name: String(body.name || '').trim().slice(0, 40), description: String(body.description || '').slice(0, 160),
    currency: String(body.currency || 'KES').trim().toUpperCase(), monthlyFee: num(body.monthlyFee),
    hotspotPercent: num(body.hotspotPercent), pppoeFee: num(body.pppoeFee), isDefault: !!body.isDefault,
  };
  const ok = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
  if (!data.name || !/^[A-Z]{3}$/.test(data.currency)) return { error: 'Enter a name and a 3-letter currency' };
  if (!ok(data.monthlyFee, 1e7) || !ok(data.hotspotPercent, 100) || !ok(data.pppoeFee, 1e6)) return { error: 'Fees must be 0 or more, and the percent at most 100' };
  return { data };
}
const onlyDefault = async (plan) => {
  if (!plan.isDefault) return;
  for (const other of await Plan.find({ _id: { $ne: plan._id }, isDefault: true })) { other.isDefault = false; await other.save(); }
};

router.get('/plans', async (req, res) => {
  const [plans, isps] = await Promise.all([Plan.find().sort('createdAt').lean(), ispList()]);
  res.json({ plans: plans.map((p) => ({ ...p, isps: isps.filter((i) => String(i.plan) === String(p._id)).length })) });
});

router.post('/plans', async (req, res) => {
  const { data, error } = readPlan(req.body);
  if (error) return res.status(400).json({ error });
  await onlyDefault(await Plan.create(data));
  log(null, 'admin', `Added billing package ${data.name}`);
  res.status(201).json({ ok: true });
});

router.put('/plans/:id', async (req, res) => {
  const { data, error } = readPlan(req.body);
  if (error) return res.status(400).json({ error });
  const plan = await Plan.findById(req.params.id);
  if (!plan) return res.status(404).json({ error: 'Package not found' });
  Object.assign(plan, data);
  await plan.save();
  await onlyDefault(plan);
  res.json({ ok: true });
});

router.delete('/plans/:id', async (req, res) => {
  const plan = await Plan.findById(req.params.id);
  if (!plan) return res.status(404).json({ error: 'Package not found' });
  if (await Isp.exists({ plan: plan._id })) return res.status(409).json({ error: 'Move the ISPs on this package to another one first' });
  await plan.deleteOne();
  res.json({ ok: true });
});

router.get('/isps/:id/statement', async (req, res) => {
  const isp = await Isp.findById(req.params.id);
  if (!isp) return res.status(404).json({ error: 'ISP not found' });
  res.json(await statement(isp));
});

router.post('/isps/:id/payments', async (req, res) => {
  const isp = await Isp.findById(req.params.id);
  const amount = Number(req.body.amount);
  if (!isp) return res.status(404).json({ error: 'ISP not found' });
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1e8) return res.status(400).json({ error: 'Enter the amount received' });
  await Payment.create({ isp: isp._id, amount, note: String(req.body.note || '').slice(0, 100) });
  log(isp._id, 'admin', `Recorded payment of ${amount} from ${isp.name}`);
  res.status(201).json({ ok: true });
});

router.get('/routers', async (req, res) => {
  const [isps, routers] = await Promise.all([ispList(), Router.find().sort('-createdAt')]);
  res.json({
    routers: withIsp(routers.map((r) => ({ id: r.id, isp: r.isp, name: r.name, ports: r.ports, board: r.info?.board, lastSeen: r.lastSeen, online: isOnline(r) })), isps),
  });
});

router.get('/sessions', async (req, res) => {
  const [isps, sessions] = await Promise.all([ispList(), Session.find().sort('-createdAt').limit(200).select('-password').lean()]);
  const merged = isps.flatMap((i) => onePerClient(sessions.filter((s) => String(s.isp) === String(i._id))));
  res.json({ sessions: withIsp(merged.sort((a, b) => b.createdAt - a.createdAt), isps) });
});

router.post('/sessions/:id/disconnect', async (req, res) => {
  const s = await Session.findOne({ _id: req.params.id, status: { $in: OPEN } });
  if (!s) return res.status(404).json({ error: 'That user is not connected' });
  await disconnect(s);
  log(s.isp, 'admin', `Disconnected ${s.mac}`);
  res.json({ ok: true });
});

/* Every ISP's customers: home (PPPoE) accounts and hotspot devices */
router.get('/clients', async (req, res) => {
  const [isps, clients, sessions] = await Promise.all([
    ispList(), Client.find().sort('-createdAt').limit(1000).lean(),
    Session.find({ status: { $ne: 'failed' } }).sort('-createdAt').limit(3000).select('isp mac ip router createdAt status packageName').lean(),
  ]);
  const hotspot = isps.flatMap((isp) => {
    const own = sessions.filter((s) => String(s.isp) === String(isp._id));
    const id = clientIds(own);
    const map = new Map();
    for (const s of own) { // newest first
      const c = map.get(id(s.mac)) || { isp: isp._id, mac: s.mac, ip: s.ip, macs: new Set(), visits: 0, lastSeen: s.createdAt, lastPackage: s.packageName, online: false };
      c.macs.add(s.mac);
      c.visits += 1;
      c.online = c.online || s.status === 'active';
      map.set(id(s.mac), c);
    }
    return [...map.values()].map((c) => ({ ...c, macs: [...c.macs] }));
  });
  res.json({
    pppoe: withIsp(clients.map((c) => ({ id: c._id, isp: c.isp, name: c.name, username: c.username, phone: c.phone, expiresAt: c.expiresAt, suspended: c.suspended })), isps),
    hotspot: withIsp(hotspot.sort((a, b) => b.lastSeen - a.lastSeen), isps),
  });
});

router.delete('/clients/:id', async (req, res) => {
  const client = await Client.findById(req.params.id);
  if (!client) return res.status(404).json({ error: 'Client not found' });
  await Command.deleteMany({ client: client._id });
  await Command.create({ router: client.router, type: 'ppp-remove', username: client.username });
  await client.deleteOne();
  log(client.isp, 'admin', `Deleted PPPoE client ${client.name}`);
  res.json({ ok: true });
});

// A hotspot customer: taken off the router, then their history is removed
router.post('/customers/delete', async (req, res) => {
  const isp = await Isp.findById(req.body.isp);
  const macs = String(req.body.mac || '').toUpperCase().split(',').filter((m) => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m)).slice(0, 50);
  if (!isp || !macs.length) return res.status(404).json({ error: 'Customer not found' });
  const sessions = await Session.find({ isp: isp._id, mac: { $in: macs } });
  const removals = new Map(sessions.filter((s) => OPEN.includes(s.status)).map((s) => [`${s.router}|${s.username}`, s]));
  await Command.deleteMany({ session: { $in: sessions.map((s) => s._id) } });
  for (const s of removals.values()) await Command.create({ router: s.router, type: 'disconnect', username: s.username });
  await Session.deleteMany({ isp: isp._id, mac: { $in: macs } });
  await Account.deleteMany({ isp: isp._id, macs: { $in: macs } });
  await Usage.deleteMany({ isp: isp._id, username: { $in: macs.map((m) => `nx-${m.replace(/:/g, '').toLowerCase()}`) } });
  log(isp._id, 'admin', `Deleted customer ${macs[0]}`);
  res.json({ ok: true });
});

// People who asked for an account
router.get('/signups', async (req, res) => {
  const list = await Signup.find({ status: { $ne: 'unverified' } }).sort('-createdAt').limit(100).lean();
  const link = (s) => whatsapp.chatLink(s.phone, s.status === 'approved' ? `Hello ${s.company}, your NUTTERX BILLING account is approved. We emailed your sign-in link to ${s.email}.` : `Hello ${s.company}, this is NUTTERX BILLING about your account request.`);
  res.json({
    pending: list.filter((s) => s.status === 'pending').length, mailReady: mailer.configured(), whatsapp: whatsapp.status().status === 'open',
    signups: list.map((s) => ({ id: String(s._id), company: s.company, name: s.name, email: s.email, phone: s.phone, status: s.status, createdAt: s.createdAt, decidedAt: s.decidedAt, reason: s.reason, notified: s.notified || {}, chat: link(s) })),
  });
});
router.post('/signups/:id/approve', async (req, res) => {
  const signup = await Signup.findById(req.params.id);
  if (!signup || signup.status !== 'pending') return res.status(404).json({ error: 'This request is not waiting for approval' });
  const out = await signups.approve(signup, req.body.plan);
  res.json({ ok: true, username: out.username, emailed: out.emailed, whatsapp: out.whatsapp });
});
router.post('/signups/:id/reject', async (req, res) => {
  const signup = await Signup.findById(req.params.id);
  if (!signup || signup.status !== 'pending') return res.status(404).json({ error: 'This request is not waiting for approval' });
  res.json({ ok: true, ...(await signups.reject(signup, req.body.reason)) });
});
router.delete('/signups/:id', async (req, res) => { await Signup.deleteOne({ _id: req.params.id, status: { $in: ['rejected', 'approved'] } }); res.json({ ok: true }); });

// The WhatsApp number that messages new ISPs
router.get('/whatsapp', (req, res) => res.json(whatsapp.status()));
router.post('/whatsapp/connect', async (req, res) => {
  const mode = req.body.mode === 'code' ? 'code' : 'qr';
  if (mode === 'code' && !whatsapp.valid(whatsapp.digits(req.body.phone))) return res.status(400).json({ error: 'Enter the WhatsApp number you are linking, for example 0712 345 678' });
  if (whatsapp.status().status === 'open') return res.status(409).json({ error: 'A number is already linked. Disconnect it first.' });
  await whatsapp.stop().catch(() => {});
  await whatsapp.start({ mode, phone: req.body.phone });
  res.json(whatsapp.status());
});
router.post('/whatsapp/disconnect', async (req, res) => { await whatsapp.stop(); res.json(whatsapp.status()); });
router.post('/whatsapp/test', async (req, res) => {
  if (!whatsapp.valid(whatsapp.digits(req.body.phone))) return res.status(400).json({ error: 'Enter a phone number' });
  const sent = await whatsapp.send(req.body.phone, 'Test message from NUTTERX BILLING. WhatsApp is linked.');
  res.json({ ok: sent, error: sent ? undefined : 'The message was not sent. Check that WhatsApp is linked and the number is on WhatsApp.' });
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
