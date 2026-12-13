const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Isp, Router, Session, Command } = require('../models');
const { sign, requireRole, loginLimit } = require('../auth');
const { disconnect, sweep, isOnline } = require('../sessions');
const { installCommand } = require('../mikrotik');

router.post('/login', loginLimit, async (req, res) => {
  const isp = await Isp.findOne({ username: String(req.body.username || '').toLowerCase() });
  if (!isp || !(await bcrypt.compare(String(req.body.password || ''), isp.passwordHash))) {
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  if (!isp.active) return res.status(403).json({ error: 'This account is suspended. Contact NUTTERX.' });
  res.json({ token: sign({ role: 'isp', id: isp.id }) });
});

router.use(requireRole('isp'), async (req, res, next) => {
  req.isp = await Isp.findById(req.user.id);
  if (!req.isp || !req.isp.active) return res.status(401).json({ error: 'Account not available' });
  next();
});

router.get('/overview', async (req, res) => {
  await sweep();
  const [routers, sessions] = await Promise.all([
    Router.find({ isp: req.isp._id }).sort('-createdAt'),
    Session.find({ isp: req.isp._id }).sort('-createdAt').limit(100).populate('router', 'name').select('-password'),
  ]);
  res.json({
    name: req.isp.name,
    testPlan: req.isp.testPlan,
    routers: routers.map((r) => ({
      id: r.id, name: r.name, hotspotPort: r.hotspotPort, lastSeen: r.lastSeen,
      online: isOnline(r), command: installCommand(r), portalPath: `/portal.html?r=${r.portalKey}`,
    })),
    sessions,
  });
});

router.put('/plan', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40);
  const minutes = Number(req.body.minutes);
  const cooldownMinutes = Number(req.body.cooldownMinutes);
  if (!name || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440 ||
      !Number.isInteger(cooldownMinutes) || cooldownMinutes < 0 || cooldownMinutes > 43200) {
    return res.status(400).json({ error: 'Time must be 1-1440 minutes and the wait 0-43200 minutes' });
  }
  req.isp.testPlan = { name, minutes, cooldownMinutes, enabled: !!req.body.enabled };
  await req.isp.save();
  res.json({ ok: true });
});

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
  res.status(201).json({ ok: true });
});

router.delete('/routers/:id', async (req, res) => {
  const found = await Router.findOneAndDelete({ _id: req.params.id, isp: req.isp._id });
  if (!found) return res.status(404).json({ error: 'Router not found' });
  await Command.deleteMany({ router: found._id });
  await Session.deleteMany({ router: found._id });
  res.json({ ok: true });
});

router.post('/sessions/:id/disconnect', async (req, res) => {
  const s = await Session.findOne({ _id: req.params.id, isp: req.isp._id, status: { $in: ['pending', 'active'] } });
  if (!s) return res.status(404).json({ error: 'That user is not connected' });
  await disconnect(s);
  res.json({ ok: true });
});

module.exports = router;
