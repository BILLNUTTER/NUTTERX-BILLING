// ISP dashboard API
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Isp, Package, Voucher, Router, Session, Client, Command, Log } = require('../models');
const { sign, requireRole, loginLimit } = require('../auth');
const { disconnect, syncClient, sweep, isOnline, OPEN } = require('../sessions');
const { installCommand, PORT_NAME } = require('../mikrotik');
const { readPackage, log, voucherCode, weekChart, addPeriod } = require('../lib');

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
  id: r.id, name: r.name, lastSeen: r.lastSeen, online: isOnline(r),
  configStatus: r.configStatus, configuredAt: r.configuredAt, ports: r.ports,
  interfaces: r.interfaces, info: r.info, pppOnline: r.pppOnline,
  command: installCommand(r), portalPath: `/portal.html?r=${r.portalKey}`,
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
  const clients = await Client.countDocuments(mine(req));
  res.json({
    stats: {
      clients, routers: routers.length, online: routers.filter(isOnline).length, packages, active, total, vouchers,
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
  delete data.type; // a package stays hotspot or PPPoE
  if (!(await Package.findOneAndUpdate(mine(req, { _id: req.params.id }), data))) return res.status(404).json({ error: 'Package not found' });
  for (const c of await Client.find(mine(req, { package: req.params.id }))) await syncClient(c); // new speed
  log(req.isp._id, req.actor, `Updated package ${data.name}`);
  res.json({ ok: true });
});

router.delete('/packages/:id', async (req, res) => {
  if (await Client.exists(mine(req, { package: req.params.id }))) {
    return res.status(409).json({ error: 'Move the PPPoE clients on this package to another one first' });
  }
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
    packages: packages.filter((p) => p.type !== 'pppoe').map((p) => ({ id: p._id, name: p.name })),
  });
});

router.post('/vouchers', async (req, res) => {
  const count = Number(req.body.count);
  const pkg = await Package.findOne(mine(req, { _id: req.body.package, type: { $ne: 'pppoe' } }));
  if (!pkg) return res.status(400).json({ error: 'Choose a hotspot package' });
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
  if (!name) return res.status(400).json({ error: 'Give the router a name' });
  const created = await Router.create({
    isp: req.isp._id, name, configStatus: 'new',
    token: crypto.randomBytes(16).toString('hex'),
    portalKey: crypto.randomBytes(6).toString('hex'),
  });
  log(req.isp._id, req.actor, `Added router ${name}`);
  res.status(201).json({ id: created.id });
});

router.get('/routers/:id', async (req, res) => {
  await sweep();
  const found = await Router.findOne(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  const [users, clients] = await Promise.all([
    Session.countDocuments({ router: found._id, status: 'active' }), Client.countDocuments({ router: found._id }),
  ]);
  res.json({ router: routerView(found), users, clients });
});

// Save the ticked ports and send them to the router
router.put('/routers/:id/ports', async (req, res) => {
  const found = await Router.findOne(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  const usable = new Set(found.interfaces.filter((i) => !i.wan).map((i) => i.name));
  if (!usable.size) return res.status(409).json({ error: 'The router has not reported its ports yet' });
  const ports = (Array.isArray(req.body.ports) ? req.body.ports : [])
    .filter((p) => p && PORT_NAME.test(p.name) && usable.has(p.name) && (p.hotspot || p.pppoe))
    .map((p) => ({ name: p.name, hotspot: !!p.hotspot, pppoe: !!p.pppoe }));
  found.ports = ports;
  found.configStatus = 'applying';
  await found.save();
  await Command.deleteMany({ router: found._id, type: 'apply' });
  await Command.create({ router: found._id, type: 'apply' });
  for (const c of await Client.find({ router: found._id })) await syncClient(c);
  log(req.isp._id, req.actor, `Set ports on ${found.name}: ${ports.map((p) => p.name).join(', ') || 'none'}`);
  res.json({ ok: true });
});

router.delete('/routers/:id', async (req, res) => {
  if (await Client.exists(mine(req, { router: req.params.id }))) {
    return res.status(409).json({ error: 'Delete this router\'s PPPoE clients first' });
  }
  const found = await Router.findOneAndDelete(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  await Command.deleteMany({ router: found._id });
  await Session.deleteMany({ router: found._id });
  log(req.isp._id, req.actor, `Deleted router ${found.name}`);
  res.json({ ok: true });
});

/* PPPoE clients */
const USERNAME = /^[A-Za-z0-9_.@-]{3,32}$/;
const PASSWORD = /^[A-Za-z0-9_.@#-]{4,32}$/; // these go into router scripts

router.get('/clients', async (req, res) => {
  await sweep();
  const [clients, packages, routers] = await Promise.all([
    Client.find(mine(req)).sort('-createdAt').lean(), Package.find(mine(req, { type: 'pppoe' })).lean(), Router.find(mine(req)),
  ]);
  const byId = (list) => new Map(list.map((x) => [String(x._id), x]));
  const [pkgs, nas] = [byId(packages), byId(routers)];
  res.json({
    clients: clients.map((c) => {
      const r = nas.get(String(c.router));
      return {
        ...c, packageName: pkgs.get(String(c.package))?.name || '-', routerName: r?.name || '-',
        online: !!r && isOnline(r) && r.pppOnline.includes(c.username), expired: !(new Date(c.expiresAt) > new Date()),
      };
    }),
    packages: packages.map((p) => ({ id: p._id, name: p.name, price: p.price })),
    routers: routers.map((r) => ({ id: r.id, name: r.name })),
  });
});

async function readClient(req, existing) {
  const b = req.body;
  const name = String(b.name || '').trim().slice(0, 60);
  const username = String(existing ? existing.username : b.username || '').trim();
  const password = String(b.password || existing?.password || '');
  if (!name) return { error: 'Enter the customer name' };
  if (!USERNAME.test(username)) return { error: 'PPPoE username: 3-32 letters, numbers, dot, dash, underscore or @' };
  if (!PASSWORD.test(password)) return { error: 'PPPoE password: 4-32 letters, numbers or . _ - @ #' };
  const pkg = await Package.findOne(mine(req, { _id: b.package, type: 'pppoe' }));
  if (!pkg) return { error: 'Choose a PPPoE package' };
  return { pkg, data: { name, username, password, package: pkg._id, phone: String(b.phone || '').slice(0, 30), location: String(b.location || '').slice(0, 80) } };
}

router.post('/clients', async (req, res) => {
  const { data, pkg, error } = await readClient(req);
  if (error) return res.status(400).json({ error });
  const nas = await Router.findOne(mine(req, { _id: req.body.router }));
  if (!nas) return res.status(400).json({ error: 'Choose a router' });
  if (await Client.exists(mine(req, { username: data.username }))) return res.status(409).json({ error: 'That PPPoE username is taken' });
  await Command.deleteMany({ router: nas._id, type: 'ppp-remove', username: data.username });
  const client = await Client.create({ ...data, isp: req.isp._id, router: nas._id, expiresAt: addPeriod(new Date(), pkg) });
  await syncClient(client);
  log(req.isp._id, req.actor, `Added PPPoE client ${data.name} (${data.username})`);
  res.status(201).json({ ok: true });
});

const findClient = async (req, res) => {
  const client = await Client.findOne(mine(req, { _id: req.params.id }));
  if (!client) res.status(404).json({ error: 'Client not found' });
  return client;
};

router.put('/clients/:id', async (req, res) => {
  const client = await findClient(req, res);
  if (!client) return;
  const { data, error } = await readClient(req, client);
  if (error) return res.status(400).json({ error });
  Object.assign(client, data);
  if (req.body.expiresAt) {
    const date = new Date(req.body.expiresAt);
    if (Number.isNaN(date.getTime())) return res.status(400).json({ error: 'Enter a valid expiry date' });
    client.expiresAt = date;
  }
  await syncClient(client);
  log(req.isp._id, req.actor, `Updated PPPoE client ${client.name}`);
  res.json({ ok: true });
});

// Record a renewal (cash for now): one more package period
router.post('/clients/:id/renew', async (req, res) => {
  const client = await findClient(req, res);
  if (!client) return;
  const pkg = await Package.findById(client.package);
  if (!pkg) return res.status(409).json({ error: 'Choose a package for this client first' });
  client.expiresAt = addPeriod(Math.max(Date.now(), client.expiresAt?.getTime() || 0), pkg);
  await syncClient(client);
  log(req.isp._id, req.actor, `Renewed ${client.name}: ${pkg.name}, ${req.isp.currency} ${pkg.price}`);
  res.json({ ok: true });
});

router.post('/clients/:id/suspend', async (req, res) => {
  const client = await findClient(req, res);
  if (!client) return;
  client.suspended = !!req.body.suspended;
  await syncClient(client);
  log(req.isp._id, req.actor, `${client.suspended ? 'Suspended' : 'Resumed'} ${client.name}`);
  res.json({ ok: true });
});

router.delete('/clients/:id', async (req, res) => {
  const client = await findClient(req, res);
  if (!client) return;
  await Command.deleteMany({ client: client._id });
  await Command.create({ router: client.router, type: 'ppp-remove', username: client.username });
  await client.deleteOne();
  log(req.isp._id, req.actor, `Deleted PPPoE client ${client.name}`);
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
