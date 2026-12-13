const router = require('express').Router();
const bcrypt = require('bcryptjs');
const config = require('../config');
const { Isp, Router, Session, Command } = require('../models');
const { sign, requireRole, safeEqual, loginLimit } = require('../auth');
const { isOnline } = require('../sessions');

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

router.get('/overview', async (req, res) => {
  const [isps, routers, activeUsers, totalSessions] = await Promise.all([
    Isp.find().select('-passwordHash').sort('-createdAt').lean(),
    Router.find(),
    Session.countDocuments({ status: 'active' }),
    Session.countDocuments(),
  ]);
  res.json({
    stats: { isps: isps.length, routers: routers.length, online: routers.filter(isOnline).length, activeUsers, totalSessions },
    isps: isps.map((i) => ({ ...i, routers: routers.filter((r) => String(r.isp) === String(i._id)).length })),
  });
});

router.post('/isps', async (req, res) => {
  const { name = '', username = '', password = '' } = req.body;
  if (!String(name).trim() || !/^[a-z0-9._-]{3,30}$/i.test(username) || String(password).length < 6) {
    return res.status(400).json({ error: 'Enter a name, a username (3-30 letters or numbers) and a password of 6+ characters' });
  }
  if (await Isp.exists({ username: username.toLowerCase() })) return res.status(409).json({ error: 'That username is taken' });
  await Isp.create({
    name, username,
    passwordHash: await bcrypt.hash(String(password), 10),
    testPlan: { minutes: config.testMinutes },
  });
  res.status(201).json({ ok: true });
});

router.patch('/isps/:id', async (req, res) => {
  const update = {};
  if (typeof req.body.active === 'boolean') update.active = req.body.active;
  if (req.body.password !== undefined) {
    if (String(req.body.password).length < 6) return res.status(400).json({ error: 'Password needs 6+ characters' });
    update.passwordHash = await bcrypt.hash(String(req.body.password), 10);
  }
  if (!(await Isp.findByIdAndUpdate(req.params.id, update))) return res.status(404).json({ error: 'ISP not found' });
  res.json({ ok: true });
});

router.delete('/isps/:id', async (req, res) => {
  const routers = await Router.find({ isp: req.params.id });
  await Command.deleteMany({ router: { $in: routers.map((r) => r._id) } });
  await Session.deleteMany({ isp: req.params.id });
  await Router.deleteMany({ isp: req.params.id });
  await Isp.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
