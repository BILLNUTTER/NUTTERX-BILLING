// Endpoints called by the MikroTik itself. The token in the URL identifies the router.
const express = require('express');
const router = express.Router();
const { Isp, Package, Router, Session, Client, Command } = require('../models');
const { sweep } = require('../sessions');
const mikrotik = require('../mikrotik');

router.param('token', async (req, res, next, token) => {
  req.nas = await Router.findOne({ token });
  const isp = req.nas && (await Isp.findById(req.nas.isp));
  if (!isp || !isp.active) return res.status(404).type('text').send('');
  next();
});

router.get('/setup/:token', (req, res) => res.type('text').send(mikrotik.setupScript(req.nas)));
router.get('/login-page/:token', (req, res) => res.type('html').send(mikrotik.loginPage(req.nas)));

router.get('/poll/:token', async (req, res) => {
  const nas = req.nas;
  nas.lastSeen = new Date();
  await nas.save();
  await sweep();

  // resend anything not confirmed in time
  const pending = (await Command.find({ router: nas._id }).sort('createdAt'))
    .filter((c) => !c.sentAt || Date.now() - c.sentAt > (c.type === 'apply' ? 90000 : 20000));

  let script = '';
  for (const command of pending) {
    let part;
    if (command.type === 'apply') {
      if (script) break; // a port setup runs on its own
      part = mikrotik.applyCommand(nas, command);
    } else if (command.type === 'ppp') {
      const client = await Client.findById(command.client);
      const pkg = client && (await Package.findById(client.package));
      if (!client || !pkg) { await command.deleteOne(); continue; }
      part = mikrotik.pppScript(nas, command, client, pkg);
    } else if (command.type === 'ppp-remove') {
      part = mikrotik.pppScript(nas, command);
    } else {
      const session = await Session.findById(command.session);
      if (!session) { await command.deleteOne(); continue; }
      part = mikrotik.commandScript(nas, command, session);
    }
    // older RouterOS can only receive about 4 KB at a time
    if (script && script.length + part.length > 3800) break;
    script += part;
    command.sentAt = new Date();
    await command.save();
    if (command.type === 'apply') break;
  }

  const stale = !nas.reportedAt || Date.now() - nas.reportedAt > 30000;
  const report = stale ? mikrotik.reportScript(nas) : '';
  if (script.length + report.length <= 3900) script += report;
  res.type('text').send(script);
});

router.get('/apply/:token/:id', async (req, res) => {
  const command = await Command.findOne({ _id: req.params.id, router: req.nas._id, type: 'apply' });
  if (!command) return res.type('text').send('# nothing to apply\n');
  res.type('text').send(mikrotik.applyScript(req.nas, command));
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
  if (info) req.nas.info = { version: info[1], board: info[2], uptime: info[3], cpu: info[4] };
  req.nas.pppOnline = rows.filter((r) => r[0] === 'A').map((r) => r[1]).slice(0, 2000);
  req.nas.reportedAt = new Date();
  await req.nas.save();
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
        session.expiresAt = new Date(Date.now() + session.minutes * 60000);
      } else {
        session.status = 'failed';
      }
      await session.save();
    }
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
