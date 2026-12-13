// Public endpoints used by the captive portal
const router = require('express').Router();
const crypto = require('crypto');
const { Isp, Router, Session, Command } = require('../models');
const { sweep, isOnline } = require('../sessions');

const MAC = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
const IPV4 = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;

async function load(key) {
  const nas = await Router.findOne({ portalKey: String(key) });
  const isp = nas && (await Isp.findById(nas.isp));
  return isp && isp.active ? { nas, isp } : null;
}

const view = (s) => ({ id: s.id, status: s.status, expiresAt: s.expiresAt, now: new Date() });

router.get('/:key', async (req, res) => {
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: 'This WiFi portal is not available' });
  await sweep();
  const mac = String(req.query.mac || '').toUpperCase();
  const current = MAC.test(mac)
    ? await Session.findOne({ router: found.nas._id, mac, status: { $in: ['pending', 'active'] } })
    : null;
  const { name, minutes, enabled } = found.isp.testPlan;
  res.json({ isp: found.isp.name, plan: enabled ? { name, minutes } : null, session: current && view(current) });
});

router.post('/:key/connect', async (req, res) => {
  const found = await load(req.params.key);
  if (!found) return res.status(404).json({ error: 'This WiFi portal is not available' });
  const { nas, isp } = found;
  const mac = String(req.body.mac || '').toUpperCase();
  const ip = String(req.body.ip || '');
  if (!MAC.test(mac) || !IPV4.test(ip)) {
    return res.status(400).json({ error: 'Join the WiFi network first, then open this page again' });
  }
  const plan = isp.testPlan;
  if (!plan.enabled) return res.status(403).json({ error: 'The free test is turned off' });
  if (!isOnline(nas)) return res.status(503).json({ error: 'The router is offline. Try again shortly.' });

  await sweep();
  const current = await Session.findOne({ router: nas._id, mac, status: { $in: ['pending', 'active'] } });
  if (current) return res.json(view(current));

  if (plan.cooldownMinutes > 0) {
    const since = new Date(Date.now() - plan.cooldownMinutes * 60000);
    if (await Session.exists({ isp: isp._id, mac, startedAt: { $gte: since } })) {
      return res.status(429).json({ error: 'You already used the free test. Please try again later.' });
    }
  }

  const session = await Session.create({
    isp: isp._id, router: nas._id, mac, ip,
    username: `nx-${mac.replace(/:/g, '').toLowerCase()}`,
    password: crypto.randomBytes(8).toString('hex'),
    minutes: plan.minutes,
  });
  await Command.create({ router: nas._id, session: session._id, type: 'connect' });
  res.status(201).json(view(session));
});

router.get('/:key/session/:id', async (req, res) => {
  const found = await load(req.params.key);
  const s = found && (await Session.findOne({ _id: req.params.id, router: found.nas._id }));
  if (!s) return res.status(404).json({ error: 'Session not found' });
  res.json(view(s));
});

module.exports = router;
