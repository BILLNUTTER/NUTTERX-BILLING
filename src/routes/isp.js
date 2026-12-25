// ISP dashboard API
// Answers that are costly to work out are kept briefly and shared by requests that arrive together
const kept = new Map();
async function memo(key, ms, work) {
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = work().then((value) => { kept.set(key, { at: Date.now(), value }); return value; }, (err) => { kept.delete(key); throw err; });
  kept.set(key, { at: hit?.at || 0, value: hit?.value, pending });
  return pending;
}
setInterval(() => { for (const [k, v] of kept) if (Date.now() - v.at > 120000 && !v.pending) kept.delete(k); }, 60000).unref();

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Sale, Account, Isp, Package, Voucher, Router, Session, Client, Command, Log, Usage, Counter } = require('../models');
const { sign, requireRole, loginLimit } = require('../auth');
const { accountFor, disconnect, extend, readExpiry, syncClient, sweep, isOnline, hotspotOnline, OPEN } = require('../sessions');
const { installCommand, winboxAddress, PORT_NAME } = require('../mikrotik');
const { hub } = require('../config');
const usage = require('../usage');
const { statement } = require('../billing');
const { ispLink } = require('../links');
const { readPackage, log, voucherCode, weekChart, addPeriod, clientIds, onePerClient } = require('../lib');
const { THEMES } = require('../../public/js/themes');

const meView = ({ name, username, phone, email, currency, portal, blockedMacs }, asAdmin) =>
  ({ name, username, phone, email, currency, portal, blockedMacs, asAdmin, link: ispLink(username) });

router.post('/login', loginLimit, async (req, res) => {
  const isp = await Isp.findOne({ username: String(req.body.username || '').toLowerCase() });
  if (!isp || !(await bcrypt.compare(String(req.body.password || ''), isp.passwordHash))) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  if (!isp.active) return res.status(403).json({ error: 'This account is suspended. Contact NUTTERX.' });
  log(isp._id, isp.username, 'Signed in');
  res.json({ token: sign({ role: 'isp', id: isp.id }), me: meView(isp, false) });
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
  interfaces: r.interfaces, info: r.info, pppOnline: r.pppOnline, lanIps: r.lanIps, allowSharing: r.allowSharing !== false,
  // what the router itself last reported about the blocking rules
  shareBlock: r.noShareRaw >= 2 && r.noShareMangle >= 1 ? 'on' : r.noShareRaw || r.noShareMangle ? 'partial' : 'waiting',
  remote: { available: hub.enabled, on: !!r.remote, ready: !!(r.remote && r.wgKey), address: r.remote && hub.enabled ? winboxAddress(r) : null },
  command: installCommand(r), portalPath: `/portal.html?r=${r.portalKey}`,
});
// What a customer is called: the name the ISP typed, or else the name their device gave itself
const whoIs = (accounts, routers) => {
  const byMac = new Map();
  for (const r of routers) for (const h of r.hosts || []) byMac.set(h.mac, h.name);
  const typed = new Map(accounts.filter((a) => a.name).flatMap((a) => a.macs.map((m) => [m, a.name])));
  const login = new Map(accounts.flatMap((a) => a.macs.map((m) => [m, a.username])));
  // typed name, else the device's own name, else the customer's username
  return (mac) => typed.get(mac) || byMac.get(mac) || login.get(mac) || '';
};

const sessionList = async (filter, limit = 200, blocked = []) => {
  const [sessions, routers, accounts] = await Promise.all([
    Session.find(filter).sort('-createdAt').limit(limit).select('-password').lean(), Router.find({ isp: filter.isp }),
    Account.find({ isp: filter.isp }).select('name macs username').lean(),
  ]);
  const names = new Map(routers.map((r) => [String(r._id), r.name]));
  const who = whoIs(accounts, routers);
  const byId = new Map(routers.map((r) => [String(r._id), r]));
  return sessions.map((s) => ({ ...s, routerName: names.get(String(s.router)) || '-', blocked: blocked.includes(s.mac), person: who(s.mac), online: hotspotOnline(s, byId.get(String(s.router))) }));
};

router.get('/me', (req, res) => res.json(meView(req.isp, req.asAdmin)));

router.get('/overview', async (req, res) => {
  await sweep();
  const since = Number(req.query.since) > 0 ? Number(req.query.since) : new Date().setHours(0, 0, 0, 0);
  const sinceDate = new Date(since);
  const [routers, packages, openSessions, total, vouchers, recent, customers, clients, paidToday, salesToday] = await Promise.all([
    Router.find(mine(req)), Package.countDocuments(mine(req, { active: true })),
    Session.find(mine(req, { status: 'active' })).select('router seenAt startedAt status').lean(), Session.countDocuments(mine(req, { status: { $ne: 'failed' } })),
    Voucher.countDocuments(mine(req, { status: 'unused' })), sessionList(mine(req), 40, req.isp.blockedMacs),
    // how many different people have connected changes slowly, so it is worked out once a minute
    memo(`customers:${req.isp._id}`, 60000, async () => {
      const devices = await Session.find(mine(req)).select('mac ip router createdAt').sort('-createdAt').limit(20000).lean();
      return new Set(devices.map((d) => d.mac).map(clientIds(devices))).size;
    }),
    Client.countDocuments(mine(req)),
    Session.find(mine(req, { source: 'voucher', createdAt: { $gte: sinceDate } })).select('price').lean(),
    Sale.find(mine(req, { createdAt: { $gte: sinceDate } })).select('amount').lean(),
  ]);
  const byRouter = new Map(routers.map((r) => [String(r._id), r]));
  const active = openSessions.filter((x) => hotspotOnline(x, byRouter.get(String(x.router)))).length; // devices that are really connected now
  const counters = await Counter.find({ router: { $in: routers.map((r) => r._id) } }).select('samples').lean();
  const todayHotspot = paidToday.reduce((n, x) => n + (x.price || 0), 0);
  const todayPppoe = salesToday.reduce((n, x) => n + (x.amount || 0), 0);
  // readings arrive often while the overview is open, but only when someone is online to measure
  if (active > 0 || routers.some((r) => (r.pppOnline || []).length)) await Promise.all(routers.filter(isOnline).map((r) => usage.watch(r)));
  // all live speeds added together, in 5 second steps over the last 5 minutes
  const STEP = 5000; const cutoff = Date.now() - 300000; const buckets = new Map();
  for (const c of counters) {
    const mine5 = new Map();
    for (const x of c.samples || []) {
      if (x.t < cutoff) continue;
      const k = Math.floor(x.t / STEP); const b = mine5.get(k) || { d: 0, u: 0, n: 0 };
      b.d += x.down; b.u += x.up; b.n += 1; mine5.set(k, b);
    }
    for (const [k, b] of mine5) { const t = buckets.get(k) || { down: 0, up: 0 }; t.down += b.d / b.n; t.up += b.u / b.n; buckets.set(k, t); }
  }
  const traffic = [...buckets].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ t: k * STEP, down: v.down, up: v.up }));
  const onlineRouters = routers.filter(isOnline);
  res.json({
    today: { revenue: todayHotspot + todayPppoe, hotspot: todayHotspot, pppoe: todayPppoe },
    online: { hotspot: active, pppoe: onlineRouters.reduce((n, r) => n + (r.pppOnline || []).length, 0) },
    traffic,
    stats: {
      clients, routers: routers.length, online: routers.filter(isOnline).length, packages, active, total, vouchers,
      customers,
    },
    recent: onePerClient(recent).slice(0, 6),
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
  const used = vouchers.filter((v) => v.status === 'used').map((v) => v._id);
  const running = new Set((await Session.find(mine(req, { voucher: { $in: used }, status: { $in: OPEN } })).select('voucher').lean()).map((s) => String(s.voucher)));
  res.json({
    vouchers: vouchers.map((v) => ({ ...v, packageName: names.get(String(v.package)) || '(deleted)', inUse: running.has(String(v._id)) })),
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

// Clear out codes whose time is over. Connections are separate records, so nobody is cut off.
router.delete('/vouchers', async (req, res) => {
  await sweep();
  const running = (await Session.find(mine(req, { status: { $in: OPEN } })).select('voucher').lean()).map((s) => s.voucher).filter(Boolean);
  const { deletedCount } = await Voucher.deleteMany(mine(req, { status: 'used', _id: { $nin: running } }));
  log(req.isp._id, req.actor, `Deleted ${deletedCount} expired vouchers`);
  res.json({ deleted: deletedCount });
});

router.delete('/vouchers/:id', async (req, res) => {
  if (!(await Voucher.findOneAndDelete(mine(req, { _id: req.params.id })))) return res.status(404).json({ error: 'Voucher not found' });
  res.json({ ok: true });
});

/* Routers */
router.get('/routers', async (req, res) => {
  await sweep();
  const routers = await Router.find(mine(req)).sort('createdAt');
  res.json({
    routers: await Promise.all(routers.map(async (r) => ({
      ...routerView(r),
      users: (await Session.find({ router: r._id, status: 'active' }).select('seenAt startedAt status').lean()).filter((x) => hotspotOnline(x, r)).length,
      clients: await Client.countDocuments({ router: r._id }),
    }))),
  });
});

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

// Save the ticked ports and send them to the router
router.put('/routers/:id/ports', async (req, res) => {
  const found = await Router.findOne(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  const usable = new Set(found.interfaces.filter((i) => !i.wan).map((i) => i.name));
  if (!usable.size) return res.status(409).json({ error: 'The router has not reported its ports yet' });
  const ports = (Array.isArray(req.body.ports) ? req.body.ports : [])
    .filter((p) => p && PORT_NAME.test(p.name) && usable.has(p.name) && (p.hotspot || p.pppoe))
    .map((p) => ({ name: p.name, hotspot: !!p.hotspot, pppoe: !!p.pppoe && found.interfaces.find((i) => i.name === p.name).type === 'ether' }))
    .filter((p) => p.hotspot || p.pppoe); // PPPoE is for cable ports only
  found.ports = ports;
  found.configStatus = 'applying';
  await found.save();
  await Command.deleteMany({ router: found._id, type: 'apply' });
  await Command.create({ router: found._id, type: 'apply' });
  for (const c of await Client.find({ router: found._id })) await syncClient(c);
  log(req.isp._id, req.actor, `Set ports on ${found.name}: ${ports.map((p) => p.name).join(', ') || 'none'}`);
  res.json({ ok: true });
});

router.put('/routers/:id/sharing', async (req, res) => {
  const found = await Router.findOne(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  found.allowSharing = !!req.body.allow;
  found.sharingRev = require('../mikrotik').SHARING_REV;
  found.noShareRaw = 0;
  found.noShareMangle = 0;
  await found.save();
  await Command.deleteMany({ router: found._id, type: 'sharing' });
  await Command.create({ router: found._id, type: 'sharing' });
  log(req.isp._id, req.actor, `${found.allowSharing ? 'Allowed' : 'Blocked'} hotspot sharing on ${found.name}`);
  res.json({ ok: true });
});

router.post('/routers/:id/remote', async (req, res) => {
  const found = await Router.findOne(mine(req, { _id: req.params.id }));
  if (!found) return res.status(404).json({ error: 'Router not found' });
  if (!hub.enabled) return res.status(409).json({ error: 'Remote access is not set up on this system yet. Ask NUTTERX.' });
  if (!String(found.info?.version || '').startsWith('7')) return res.status(409).json({ error: 'Remote Winbox needs RouterOS 7. Upgrade the router first.' });
  if (found.tunnelIndex === undefined || found.tunnelIndex === null) {
    const used = await Router.find({ tunnelIndex: { $ne: null } }).select('tunnelIndex').lean();
    found.tunnelIndex = used.reduce((max, r) => Math.max(max, (r.tunnelIndex ?? -1) + 1), 0);
  }
  found.remote = true;
  await found.save();
  await Command.deleteMany({ router: found._id, type: 'tunnel' });
  await Command.create({ router: found._id, type: 'tunnel' });
  log(req.isp._id, req.actor, `Enabled remote Winbox on ${found.name}`);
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
  await Usage.deleteMany({ router: found._id });
  await Counter.deleteMany({ router: found._id });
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
  const has = (k) => b[k] !== undefined;
  const name = String(has('name') ? b.name : existing?.name || '').trim().slice(0, 60);
  const username = String(b.username || existing?.username || '').trim();
  const password = String(b.password || existing?.password || '');
  if (!name) return { error: 'Enter the customer name' };
  if (!USERNAME.test(username)) return { error: 'PPPoE username: 3-32 letters, numbers, dot, dash, underscore or @' };
  if (!PASSWORD.test(password)) return { error: 'PPPoE password: 4-32 letters, numbers or . _ - @ #' };
  const pkg = await Package.findOne(mine(req, { _id: b.package || existing?.package, type: 'pppoe' }));
  if (!pkg) return { error: 'Choose a PPPoE package' };
  return { pkg, data: { name, username, password, package: pkg._id,
    phone: String(has('phone') ? b.phone : existing?.phone || '').slice(0, 30), location: String(has('location') ? b.location : existing?.location || '').slice(0, 80) } };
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
  await Sale.create({ isp: req.isp._id, client: client._id, who: data.name, packageName: pkg.name, amount: pkg.price || 0 });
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
  if (data.username !== client.username) { // a new login name: the old one leaves the router
    if (await Client.exists(mine(req, { username: data.username, _id: { $ne: client._id } }))) return res.status(409).json({ error: 'That PPPoE username is taken' });
    await Command.deleteMany({ router: client.router, type: 'ppp-remove', username: data.username });
    await Command.create({ router: client.router, type: 'ppp-remove', username: client.username });
  }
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
  await Sale.create({ isp: req.isp._id, client: client._id, who: client.name, packageName: pkg.name, amount: pkg.price || 0 });
  log(req.isp._id, req.actor, `Renewed ${client.name}: ${pkg.name}, ${req.isp.currency} ${pkg.price}`);
  res.json({ ok: true });
});

router.post('/clients/:id/extend', async (req, res) => {
  const client = await findClient(req, res);
  if (!client) return;
  const date = readExpiry(req.body.expiresAt);
  if (!date) return res.status(400).json({ error: 'Choose a date and time in the future (up to two years)' });
  client.expiresAt = date;
  await syncClient(client);
  log(req.isp._id, req.actor, `Set ${client.name}'s expiry to ${date.toLocaleString('en-GB')}`);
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
// One row per client: its current or newest connection
router.get('/sessions', async (req, res) => {
  await sweep();
  res.json({ sessions: onePerClient(await sessionList(mine(req), 1000, req.isp.blockedMacs)), packages: (await Package.find(mine(req, { type: { $ne: 'pppoe' } })).sort('price').lean()).map((p) => ({ id: p._id, name: p.name })) });
});

router.post('/sessions/:id/disconnect', async (req, res) => {
  const s = await Session.findOne(mine(req, { _id: req.params.id, status: { $in: OPEN } }));
  if (!s) return res.status(404).json({ error: 'That user is not connected' });
  await disconnect(s);
  log(req.isp._id, req.actor, `Disconnected ${s.mac}`);
  res.json({ ok: true });
});

// Edit a hotspot user: change the package and/or the expiry
router.put('/sessions/:id', async (req, res) => {
  const s = await Session.findOne(mine(req, { _id: req.params.id }));
  if (!s) return res.status(404).json({ error: 'User not found' });
  const date = req.body.expiresAt ? readExpiry(req.body.expiresAt) : null;
  if (req.body.expiresAt && !date) return res.status(400).json({ error: 'Choose a date and time in the future (up to two years)' });
  if (await Session.exists(mine(req, { mac: s.mac, status: { $in: OPEN }, _id: { $ne: s._id } }))) {
    return res.status(409).json({ error: 'This device has a newer package. Edit that one instead.' });
  }
  if (req.body.package && String(req.body.package) !== String(s.package)) {
    const pkg = await Package.findOne(mine(req, { _id: req.body.package, type: { $ne: 'pppoe' } }));
    if (!pkg) return res.status(400).json({ error: 'Choose a hotspot package' });
    Object.assign(s, { package: pkg._id, packageName: pkg.name, downMbps: pkg.downMbps, upMbps: pkg.upMbps, devices: pkg.devices || 1 });
    await s.save();
    if (!date && s.status === 'active') await extend(s, s.expiresAt); // new speed reaches the router
  }
  if (date) await extend(s, date);
  log(req.isp._id, req.actor, `Edited ${s.mac}: ${s.packageName}${date ? `, ends ${date.toLocaleString('en-GB')}` : ''}`);
  res.json({ ok: true });
});

router.post('/sessions/:id/extend', async (req, res) => {
  const s = await Session.findOne(mine(req, { _id: req.params.id }));
  if (!s) return res.status(404).json({ error: 'User not found' });
  const date = readExpiry(req.body.expiresAt);
  if (!date) return res.status(400).json({ error: 'Choose a date and time in the future (up to two years)' });
  if (req.isp.blockedMacs.includes(s.mac)) return res.status(409).json({ error: 'Unblock this device first' });
  if (await Session.exists(mine(req, { mac: s.mac, status: { $in: OPEN }, _id: { $ne: s._id } }))) {
    return res.status(409).json({ error: 'This device has a newer package. Extend that one instead.' });
  }
  await extend(s, date);
  log(req.isp._id, req.actor, `Extended ${s.mac} (${s.packageName}) to ${date.toLocaleString('en-GB')}`);
  res.json({ ok: true });
});

// Delete a customer: taken off the router, and their history removed
router.post('/customers/delete', async (req, res) => {
  const macs = String(req.body.mac || '').toUpperCase().split(',').map((m) => m.trim()).filter((m) => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m)).slice(0, 50);
  if (!macs.length) return res.status(400).json({ error: 'Customer not found' });
  const sessions = await Session.find(mine(req, { mac: { $in: macs } }));
  if (!sessions.length) return res.status(404).json({ error: 'Customer not found' });
  const open = new Map(sessions.filter((s) => OPEN.includes(s.status)).map((s) => [`${s.router}|${s.username}`, s]));
  await Command.deleteMany({ session: { $in: sessions.map((s) => s._id) } });
  for (const s of open.values()) await Command.create({ router: s.router, type: 'disconnect', username: s.username });
  await Session.deleteMany(mine(req, { mac: { $in: macs } }));
  await Account.deleteMany(mine(req, { macs: { $in: macs } }));
  await Usage.deleteMany(mine(req, { username: { $in: macs.map((m) => `nx-${m.replace(/:/g, '').toLowerCase()}`) } }));
  log(req.isp._id, req.actor, `Deleted customer ${macs[0]}`);
  res.json({ ok: true });
});

router.get('/customers', async (req, res) => {
  const [sessions, nases, accounts] = await Promise.all([Session.find(mine(req, { status: { $ne: 'failed' } })).sort('-createdAt').lean(),
    Router.find(mine(req)), Account.find(mine(req)).select('name macs username').lean()]);
  const who = whoIs(accounts, nases);
  const id = clientIds(sessions);
  const map = new Map();
  for (const s of sessions) { // newest first
    const c = map.get(id(s.mac)) || { id: s._id, ends: s.expiresAt, pkg: s.package, mac: s.mac, ip: s.ip, macs: new Set(), visits: 0, lastSeen: s.createdAt, lastPackage: s.packageName, online: false };
    c.macs.add(s.mac);
    c.visits += 1;
    c.firstSeen = s.createdAt;
    c.online = c.online || hotspotOnline(s, nases.find((n) => String(n._id) === String(s.router)));
    map.set(id(s.mac), c);
  }
  const known = new Set(sessions.map((s) => s.mac));
  for (const mac of req.isp.blockedMacs) if (!known.has(mac)) map.set(mac, { mac, macs: new Set([mac]), visits: 0 });
  const hp = await Package.find(mine(req, { type: { $ne: 'pppoe' } })).lean();
  res.json({ packages: hp.map((p) => ({ id: p._id, name: p.name })), customers: [...map.values()].map((c) => ({ ...c, macs: [...c.macs], person: [...c.macs].map(who).find(Boolean) || '', blocked: [...c.macs].some((m) => req.isp.blockedMacs.includes(m)) })) });
});

// mac may be a comma separated list: every address one client has used
router.post('/customers/block', async (req, res) => {
  const macs = String(req.body.mac || '').toUpperCase().split(',').map((m) => m.trim());
  if (macs.length > 20 || !macs.every((m) => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m))) {
    return res.status(400).json({ error: 'Enter a MAC address like AA:BB:CC:11:22:33' });
  }
  const block = req.body.block !== false;
  req.isp.blockedMacs = block ? [...new Set([...req.isp.blockedMacs, ...macs])] : req.isp.blockedMacs.filter((m) => !macs.includes(m));
  await req.isp.save();
  if (block) for (const s of await Session.find(mine(req, { mac: { $in: macs }, status: { $in: OPEN } }))) await disconnect(s);
  // resuming gives back the time that was left
  else {
    for (const mac of macs) {
      const last = await Session.findOne(mine(req, { mac })).sort('-createdAt');
      if (last && last.status === 'disconnected' && last.expiresAt > new Date()) await extend(last, last.expiresAt);
    }
  }
  log(req.isp._id, req.actor, `${block ? 'Blocked' : 'Unblocked'} device ${macs.join(', ')}`);
  res.json({ ok: true });
});

/* One user's profile with a live usage graph. kind = hotspot (a session) or pppoe (a client) */
// every device address one hotspot customer has used
const clientMacs = async (req, item) => {
  const all = await Session.find(mine(req)).sort('-createdAt').select('mac ip router createdAt').lean();
  const id = clientIds(all);
  return [...new Set([item.mac, ...all.map((s) => s.mac).filter((m) => id(m) === id(item.mac))])];
};
const accountOf = async (req, item, macs) => {
  const account = (await Account.findOne(mine(req, { macs: { $in: macs } }))) || (await accountFor(req.isp, item.mac));
  const missing = macs.filter((m) => !account.macs.includes(m));
  if (missing.length) { account.macs.push(...missing); await account.save(); }
  return account;
};

router.get('/profile-of/:kind/:id', async (req, res) => {
  await sweep();
  const hotspot = req.params.kind === 'hotspot';
  let item = await (hotspot ? Session : Client).findOne(mine(req, { _id: req.params.id }));
  if (!item) return res.status(404).json({ error: 'User not found' });
  // always show the device's newest connection
  if (hotspot) item = (await Session.find(mine(req, { mac: item.mac })).sort('-createdAt').limit(1))[0];
  const [nas, routers] = await Promise.all([Router.findOne(mine(req, { _id: item.router })), Router.find(mine(req))]);
  if (nas) await usage.watch(nas);
  const macs = hotspot ? await clientMacs(req, item) : [];
  // the customer's sign-in details for other devices (made now for customers from before)
  const account = hotspot ? await accountOf(req, item, macs) : null;
  const deviceName = hotspot ? routers.flatMap((r) => r.hosts || []).find((h) => macs.includes(h.mac))?.name || '' : '';
  const names = hotspot ? macs.map((m) => `nx-${m.replace(/:/g, '').toLowerCase()}`) : [item.username];
  const [rows, history, pkg] = await Promise.all([
    Usage.find(mine(req, { username: { $in: names } })).sort('-day').limit(200).lean(),
    hotspot ? Session.find(mine(req, { mac: { $in: macs } })).sort('-createdAt').limit(30).select('-password').lean() : [],
    Package.findById(item.package),
  ]);
  const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
  res.json({
    user: {
      title: hotspot ? item.mac : item.name, kind: req.params.kind, id: item.id, macs: hotspot ? macs : [],
      person: hotspot ? account.name || deviceName || account.username : '', deviceName,
      signIn: account ? { name: account.name, username: account.username, pin: account.pin } : null,
      client: hotspot ? null : { name: item.name, phone: item.phone, location: item.location, username: item.username, password: item.password, createdAt: item.createdAt },
      packageId: String(item.package || ''), blocked: hotspot && macs.some((m) => req.isp.blockedMacs.includes(m)),
      packageName: hotspot ? item.packageName : pkg?.name, router: nas?.name || '-', ip: item.ip, username: item.username,
      status: hotspot ? item.status : item.suspended ? 'suspended' : item.expiresAt > new Date() ? 'active' : 'expired',
      online: hotspot ? hotspotOnline(item, nas) : !!nas && isOnline(nas) && nas.pppOnline.includes(item.username),
      startedAt: item.startedAt || item.createdAt, expiresAt: item.expiresAt,
    },
    live: nas ? await usage.live(nas._id, item.username) : [],
    totals: { down: sum('down'), up: sum('up'), seconds: sum('seconds') },
    days: rows, history,
  });
});

// The ISP changes a hotspot customer's name and the username and password used on other devices
router.put('/profile-of/hotspot/:id', async (req, res) => {
  const item = await Session.findOne(mine(req, { _id: req.params.id }));
  if (!item) return res.status(404).json({ error: 'User not found' });
  const account = await accountOf(req, item, await clientMacs(req, item));
  const body = req.body;
  const name = body.name === undefined ? account.name : String(body.name || '').trim().slice(0, 60);
  const username = body.username === undefined ? account.username : String(body.username || '').trim().toLowerCase();
  const pin = body.pin === undefined ? account.pin : String(body.pin || '').trim();
  if (!/^[a-z0-9._-]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username: 3-20 letters, numbers, dot, dash or underscore' });
  if (!/^[A-Za-z0-9]{4,12}$/.test(pin)) return res.status(400).json({ error: 'Password: 4-12 letters or numbers' });
  if (await Account.exists(mine(req, { username, _id: { $ne: account._id } }))) return res.status(409).json({ error: 'That username is taken by another customer' });
  Object.assign(account, { name, username, pin });
  await account.save();
  log(req.isp._id, req.actor, `Changed sign-in details of ${item.mac}`);
  res.json({ ok: true });
});

/* Analytics: revenue, data, subscribers and router health. Hotspot sales are voucher sessions; PPPoE sales are recorded when a client is added or renewed. */
const DAY = 86400000;
const monthKey = (t) => usage.localDay(t).slice(0, 7);
const weekKey = (t) => { // Monday of that week
  const d = new Date(usage.localDay(t) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = (key) => `${Number(key.slice(8, 10))} ${SHORT[Number(key.slice(5, 7)) - 1]}`;
const niceMonth = (key) => `${SHORT[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;

router.get('/analytics', async (req, res) => {
  // the same answer is shared for 15 seconds, so switching filters back and forth is instant
  const out = await memo(`analytics:${req.isp._id}:${req.originalUrl}`, 15000, () => analytics(req));
  if (out.error) return res.status(out.status || 400).json({ error: out.error });
  res.json(out.body);
});

async function analytics(req) {
  const res = { status(n) { this.code = n; return this; }, json(b) { return this.code >= 400 ? { error: b.error, status: this.code } : { body: b }; } };
  const now = Date.now();
  // the day starts when it starts for the person looking (the server may sit in another time zone)
  const startOfToday = Number(req.query.since) > 0 ? new Date(Number(req.query.since)) : new Date();
  if (!(Number(req.query.since) > 0)) startOfToday.setHours(0, 0, 0, 0);
  const preset = { today: 1, '7d': 7, '30d': 30, '90d': 90, year: 365 }[req.query.range];
  let from; let to = new Date(startOfToday.getTime() + DAY - 1);
  if (req.query.range === 'custom' && req.query.from && req.query.to) {
    from = new Date(`${String(req.query.from).slice(0, 10)}T00:00:00`);
    to = new Date(`${String(req.query.to).slice(0, 10)}T23:59:59.999`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) return res.status(400).json({ error: 'Choose a start date that is before the end date' });
    if (to - from > 366 * DAY) return res.status(400).json({ error: 'Choose a range of one year or less' });
  } else from = new Date(startOfToday.getTime() - ((preset || 30) - 1) * DAY);
  const range = req.query.range === 'custom' ? 'custom' : preset ? req.query.range : '30d';
  const spanDays = Math.round((to - from) / DAY) + 1;
  const bucket = req.query.bucket === 'hour' && range === 'today' ? 'hour' : ['day', 'week', 'month'].includes(req.query.bucket) ? req.query.bucket : range === 'today' ? 'hour' : spanDays > 120 ? 'month' : spanDays > 31 ? 'week' : 'day';
  const kind = ['hotspot', 'pppoe'].includes(req.query.kind) ? req.query.kind : 'all';
  const routers = await Router.find(mine(req));
  const only = routers.find((r) => r.id === req.query.router);
  const [sessions, sales, clients, accounts, rows] = await Promise.all([
    Session.find(mine(req, { status: { $ne: 'failed' }, ...(only && { router: only._id }) })).sort('createdAt').lean(),
    Sale.find(mine(req)).lean(),
    Client.find(mine(req, only ? { router: only._id } : {})).lean(),
    Account.find(mine(req)).lean(),
    Usage.find(mine(req, { day: { $gte: usage.localDay(from) }, ...(only && { router: only._id }) })).lean(),
  ]);
  const routerName = new Map(routers.map((r) => [String(r._id), r.name]));
  const id = clientIds(sessions);
  const label = whoIs(accounts, routers);
  const accountName = new Map(accounts.map((a) => [String(a._id), a.name || a.username]));
  const clientSales = only ? sales.filter((x) => clients.some((c) => String(c._id) === String(x.client))) : sales;

  // every payment, hotspot and PPPoE alike
  const paid = [
    ...sessions.filter((x) => x.source === 'voucher' && (x.price || 0) > 0).map((x) => ({
      kind: 'hotspot', at: +new Date(x.createdAt), amount: x.price, pkg: x.packageName || '-',
      who: x.account ? `a:${x.account}` : `m:${id(x.mac)}`, name: x.account ? accountName.get(String(x.account)) : label(x.mac) || x.mac })),
    ...clientSales.map((x) => ({ kind: 'pppoe', at: +new Date(x.createdAt), amount: x.amount || 0, pkg: x.packageName || '-', who: `c:${x.client}`, name: x.who })),
  ].filter((x) => kind === 'all' || x.kind === kind);
  const inRange = (x) => x.at >= +from && x.at <= +to;
  const pays = paid.filter(inRange);
  const sum = (list) => list.reduce((n, x) => n + x.amount, 0);

  // payment trend
  const HOUR = 3600000;
  const keyOf = { day: usage.localDay, week: weekKey, month: monthKey, hour: (t) => Math.min(23, Math.max(0, Math.floor((t - +from) / HOUR))) }[bucket];
  const niceOf = bucket === 'month' ? niceMonth : bucket === 'hour' ? (h) => `${String(h).padStart(2, '0')}:00` : niceDay;
  const trend = new Map();
  if (bucket === 'hour') for (let h = 0; h < 24; h += 1) trend.set(h, { key: h, label: niceOf(h), hotspot: 0, pppoe: 0 });
  else for (let t = +from; t <= +to; t += DAY) { const k = keyOf(t); if (!trend.has(k)) trend.set(k, { key: k, label: niceOf(k), hotspot: 0, pppoe: 0 }); }
  for (const x of pays) { const b = trend.get(keyOf(x.at)); if (b) b[x.kind] += x.amount; }

  // best sellers this month, best customers in the range
  const monthStart = +new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 1);
  const top = (list, keyFn, nameFn) => {
    const m = new Map();
    for (const x of list) { const k = keyFn(x); const g = m.get(k) || { name: nameFn(x), sales: 0, amount: 0 }; g.sales += 1; g.amount += x.amount; m.set(k, g); }
    return [...m.values()].sort((a, b) => b.amount - a.amount || b.sales - a.sales).slice(0, 5);
  };
  const topPackages = top(paid.filter((x) => x.at >= monthStart), (x) => `${x.kind}|${x.pkg}`, (x) => x.pkg);
  const topCustomers = top(pays, (x) => x.who, (x) => x.name || '-');

  // new subscribers, last 12 months
  const months = [];
  for (let i = 11; i >= 0; i -= 1) { const d = new Date(startOfToday.getFullYear(), startOfToday.getMonth() - i, 1); months.push(monthKey(+d + 12 * 3600000)); }
  const fresh = new Map(months.map((m) => [m, { key: m, label: niceMonth(m), hotspot: 0, pppoe: 0 }]));
  if (kind !== 'pppoe') for (const a of accounts) { const b = fresh.get(monthKey(+new Date(a.createdAt))); if (b) b.hotspot += 1; }
  if (kind !== 'hotspot') for (const c of clients) { const b = fresh.get(monthKey(+new Date(c.createdAt))); if (b) b.pppoe += 1; }

  // lifecycle: where every customer stands right now
  const soon = now + 3 * DAY;
  const life = { newOnes: 0, active: 0, expiring: 0, lapsed: 0, suspended: 0 };
  const stage = (ends, suspended) => {
    if (suspended) life.suspended += 1;
    else if (ends && +ends > soon) life.active += 1;
    else if (ends && +ends > now) life.expiring += 1;
    else life.lapsed += 1;
  };
  if (kind !== 'pppoe') {
    const latest = new Map();
    for (const x of sessions) latest.set(x.account ? `a:${x.account}` : `m:${id(x.mac)}`, x); // sessions are oldest first
    const blocked = new Set(req.isp.blockedMacs || []);
    for (const x of latest.values()) stage(['active', 'pending'].includes(x.status) ? x.expiresAt : null, blocked.has(x.mac));
    life.newOnes += accounts.filter((a) => +new Date(a.createdAt) >= +from && +new Date(a.createdAt) <= +to).length;
  }
  if (kind !== 'hotspot') {
    for (const c of clients) stage(c.expiresAt, c.suspended);
    life.newOnes += clients.filter((c) => +new Date(c.createdAt) >= +from && +new Date(c.createdAt) <= +to).length;
  }

  // renewal: of the people who paid in this period, how many had paid before
  const first = new Map();
  for (const x of paid) if (!first.has(x.who) || x.at < first.get(x.who)) first.set(x.who, x.at);
  const buyers = new Set(pays.map((x) => x.who));
  const returning = [...buyers].filter((w) => first.get(w) < +from).length;
  const repeat = [...buyers].filter((w) => first.get(w) >= +from && pays.filter((x) => x.who === w).length > 1).length;
  const renewal = { buyers: buyers.size, returning: returning + repeat, rate: buyers.size ? Math.round(((returning + repeat) / buyers.size) * 100) : 0 };

  // data and top downloaders
  const use = rows.filter((r) => kind === 'all' || r.kind === kind);
  const byUser = new Map();
  for (const r of use) {
    const mac = r.kind === 'hotspot' ? r.label : null;
    const key = mac ? id(mac) : `${r.router}|${r.username}`;
    const g = byUser.get(key) || { name: mac ? label(String(mac).toUpperCase()) || mac : r.username, kind: r.kind, down: 0, up: 0 };
    g.down += r.down; g.up += r.up; byUser.set(key, g);
  }
  const topDownloaders = [...byUser.values()].sort((a, b) => b.down - a.down).slice(0, 5);

  // router health
  const routerById = new Map(routers.map((r) => [String(r._id), r]));
  const online = sessions.filter((x) => hotspotOnline(x, routerById.get(String(x.router))));
  const health = routers.filter((r) => !only || r.id === only.id).map((r) => ({
    id: r.id, name: r.name, online: isOnline(r), cpu: Number(r.info?.cpu) || 0, bootAt: r.info?.bootAt || null, board: r.info?.board || '',
    version: r.info?.version || '', hotspotOnline: online.filter((x) => String(x.router) === String(r._id)).length, pppoeOnline: (r.pppOnline || []).length,
    down: rows.filter((u) => String(u.router) === String(r._id)).reduce((n, u) => n + u.down, 0),
    up: rows.filter((u) => String(u.router) === String(r._id)).reduce((n, u) => n + u.up, 0), lastSeen: r.lastSeen,
  }));

  return res.json({
    range, from: usage.localDay(+from), to: usage.localDay(+to), bucket, kind, router: only?.id || '', routers: routers.map((r) => ({ id: r.id, name: r.name })),
    totals: {
      revenue: sum(pays), hotspot: sum(pays.filter((x) => x.kind === 'hotspot')), pppoe: sum(pays.filter((x) => x.kind === 'pppoe')),
      payments: pays.length, data: use.reduce((n, r) => n + r.down + r.up, 0), down: use.reduce((n, r) => n + r.down, 0), up: use.reduce((n, r) => n + r.up, 0),
      seconds: use.reduce((n, r) => n + r.seconds, 0),
    },
    trend: [...trend.values()], topPackages, topCustomers, fresh: [...fresh.values()], lifecycle: life, renewal, topDownloaders, health,
    monthName: SHORT[startOfToday.getMonth()],
  });
}

/* What this ISP pays NUTTERX */
router.get('/subscription', async (req, res) => res.json(await statement(req.isp)));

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
  if (!THEMES.some((t) => t.id === req.body.theme)) return res.status(400).json({ error: 'Choose a design' });
  const steps = String(req.body.steps || '').split('\n').map((l) => l.trim().slice(0, 120)).filter(Boolean).slice(0, 6).join('\n');
  req.isp.portal = {
    color, theme: req.body.theme, steps, showSteps: !!req.body.showSteps, showVoucher: !!req.body.showVoucher,
    title: String(req.body.title || '').trim().slice(0, 40), welcome: String(req.body.welcome || '').slice(0, 160),
  };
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

router.get('/logs', async (req, res) => res.json({ logs: await Log.find(mine(req, { actor: { $ne: 'admin' } })).sort('-createdAt').limit(100).lean() }));

module.exports = router;
