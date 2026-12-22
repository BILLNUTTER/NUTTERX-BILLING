// Endpoints called by the MikroTik itself. The token in the URL identifies the router.
const express = require('express');
const router = express.Router();
const { Isp, Package, Router, Session, Client, Command } = require('../models');
const { sweep } = require('../sessions');
const mikrotik = require('../mikrotik');
const usage = require('../usage');
const { hub, pollSeconds, idlePollSeconds } = require('../config');

router.param('token', async (req, res, next, token) => {
  req.nas = await Router.findOne({ token });
  const isp = req.nas && (await Isp.findById(req.nas.isp));
  if (!isp || !isp.active) return res.status(404).type('text').send('');
  next();
});

router.get('/setup/:token', async (req, res) => {
  req.nas.pollEvery = undefined; // linking sets the fast interval again
  await req.nas.save();
  res.type('text').send(mikrotik.setupScript(req.nas));
});
router.get('/login-page/:token', (req, res) => res.type('html').send(mikrotik.loginPage(req.nas)));

router.get('/poll/:token', async (req, res) => {
  const nas = req.nas;
  nas.lastSeen = new Date();
  // routers linked before the blocking rules changed get the new ones by themselves
  const outdated = nas.allowSharing === false && nas.sharingRev !== mikrotik.SHARING_REV;
  if (outdated) nas.sharingRev = mikrotik.SHARING_REV;
  await nas.save();
  if (outdated) await Command.create({ router: nas._id, type: 'sharing' });
  await sweep();

  // resend anything not confirmed in time
  const pending = (await Command.find({ router: nas._id }).sort('createdAt'))
    .filter((c) => !c.sentAt || Date.now() - c.sentAt > (['apply', 'tunnel'].includes(c.type) ? 90000 : 20000));

  let script = '';
  for (const command of pending) {
    let part;
    if (command.type === 'apply' || command.type === 'tunnel') {
      if (script) break; // a file setup runs on its own
      part = mikrotik.applyCommand(nas, command);
    } else if (command.type === 'ppp') {
      const client = await Client.findById(command.client);
      const pkg = client && (await Package.findById(client.package));
      if (!client || !pkg) { await command.deleteOne(); continue; }
      part = mikrotik.pppScript(nas, command, client, pkg);
    } else if (command.type === 'sharing') {
      part = mikrotik.sharingScript(nas, command);
    } else if (command.type === 'ppp-remove') {
      part = mikrotik.pppScript(nas, command);
    } else {
      // a removal for a deleted customer carries only the username
      const session = command.session ? await Session.findById(command.session) : command.username && { username: command.username };
      if (!session) { await command.deleteOne(); continue; }
      part = mikrotik.commandScript(nas, command, session);
    }
    // older RouterOS can only receive about 4 KB at a time
    if (script && script.length + part.length > 3800) break;
    script += part;
    command.sentAt = new Date();
    await command.save();
    if (command.type === 'apply' || command.type === 'tunnel') break;
  }

  const add = (part) => { if (script.length + part.length <= 3900) script += part; };
  const watched = usage.isWatched(nas);
  if (usage.due(nas)) add(mikrotik.usageScript(nas));
  if (!nas.reportedAt || Date.now() - nas.reportedAt > (watched || pending.length ? 30000 : 60000)) add(mikrotik.reportScript(nas));
  // a quiet router asks less often; it speeds up again while there is work or someone is watching
  if (watched || pending.length) nas.busyUntil = new Date(Date.now() + 30000);
  const want = nas.busyUntil && nas.busyUntil > Date.now() ? pollSeconds : Math.max(pollSeconds, idlePollSeconds);
  if (want !== (nas.pollEvery || pollSeconds)) {
    add(`/system scheduler set [find name="nutterx-poll"] interval=${want}s\n`);
    nas.pollEvery = want;
  }
  await nas.save();
  res.type('text').send(script);
});

router.get('/apply/:token/:id', async (req, res) => {
  const command = await Command.findOne({ _id: req.params.id, router: req.nas._id, type: { $in: ['apply', 'tunnel'] } });
  if (!command) return res.type('text').send('# nothing to apply\n');
  if (command.type === 'tunnel' && !hub.enabled) return res.type('text').send('# remote access is off\n');
  res.type('text').send(command.type === 'tunnel' ? mikrotik.tunnelScript(req.nas, command) : mikrotik.applyScript(req.nas, command));
});

// Ports, resources and signed-in PPPoE users, one "X|..." line each
router.post('/report/:token', express.text({ type: () => true, limit: '50kb' }), async (req, res) => {
  const rows = String(req.body || '').split('\n').map((line) => line.trim().split('|'));
  const wan = new Set(rows.filter((r) => r[0] === 'W').map((r) => r[1]));
  const ports = rows.filter((r) => r[0] === 'P' && /^(ether|wlan|wifi|wifiwave2)$/.test(r[2]) && mikrotik.PORT_NAME.test(r[1]));
  if (ports.length) {
    req.nas.interfaces = ports.map(([, name, type, bridge, running]) => ({ name, type, bridge, running: running === 'true', wan: wan.has(name) }));
  }
  const info = rows.find((r) => r[0] === 'I');
  if (info) {
    // the reading is taken while the router is busy answering this very report, so show the middle of the last five
    const recent = [...(req.nas.info?.cpuRecent || []), Number(info[4]) || 0].slice(-5);
    const middle = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)];
    req.nas.info = { version: info[1], board: info[2], uptime: info[3], cpu: String(middle), bootAt: new Date(Date.now() - usage.parseUptime(info[3]) * 1000), cpuRecent: recent };
  }
  const block = rows.find((r) => r[0] === 'S');
  if (block) { req.nas.noShareRaw = Number(block[1]) || 0; req.nas.noShareMangle = Number(block[2]) || 0; }
  // device names from the router's DHCP list: kept by address, newest information wins
  const names = rows.filter((r) => r[0] === 'N' && /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(r[1]) && r[2]);
  if (names.length) {
    const known = new Map((req.nas.hosts || []).map((h) => [h.mac, h.name]));
    for (const [, mac, ...rest] of names) known.set(mac.toUpperCase(), rest.join('|').replace(/[<>"'&]/g, '').trim().slice(0, 40));
    req.nas.hosts = [...known].slice(-500).map(([mac, name]) => ({ mac, name }));
  }
  await usage.markOnline(req.nas, rows.filter((r) => r[0] === 'A').map((r) => r[1]).slice(0, 2000));
  req.nas.lanIps = rows.filter((r) => r[0] === 'L' && !/^(nx-|ether1$)/.test(r[2]) && !wan.has(r[2])).map((r) => String(r[1]).split('/')[0]).slice(0, 5);
  req.nas.reportedAt = new Date();
  await req.nas.save();
  res.type('text').send('ok');
});

router.post('/usage/:token', express.text({ type: () => true, limit: '200kb' }), async (req, res) => {
  await usage.record(req.nas, req.body);
  await req.nas.save();
  res.type('text').send('ok');
});

router.post('/wgkey/:token', express.text({ type: () => true, limit: '1kb' }), async (req, res) => {
  const key = String(req.body || '').trim();
  if (/^[A-Za-z0-9+/]{43}=$/.test(key)) { req.nas.wgKey = key; await req.nas.save(); }
  res.type('text').send('ok');
});

router.get('/ack/:token/:id/:ok', async (req, res) => {
  const ok = req.params.ok === '1';
  const command = await Command.findOneAndDelete({ _id: req.params.id, router: req.nas._id });
  if (command?.type === 'connect') {
    const session = await Session.findById(command.session);
    if (session && session.status === 'pending') {
      if (ok) {
        session.status = 'active';
        session.startedAt = new Date();
        session.expiresAt = session.expiresAt || new Date(Date.now() + session.minutes * 60000);
      } else {
        session.status = 'failed';
      }
      await session.save();
    }
  }
  if (command?.type === 'sharing') {
    req.nas.reportedAt = null; // ask which rules it has now
    await req.nas.save();
  }
  if (command?.type === 'apply') {
    req.nas.configStatus = ok ? 'done' : 'failed';
    req.nas.configuredAt = new Date();
    req.nas.reportedAt = null; // ask for a fresh port list
    await req.nas.save();
  }
  if (command?.type === 'ppp') await Client.findOneAndUpdate({ _id: command.client }, { sync: ok ? 'ok' : 'failed' });
  res.type('text').send('ok');
});

module.exports = router;
