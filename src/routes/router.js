// Endpoints called by the MikroTik itself. The token in the URL identifies the router.
const router = require('express').Router();
const { Isp, Router, Session, Command } = require('../models');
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
  req.nas.lastSeen = new Date();
  await req.nas.save();
  await sweep();

  // resend anything not confirmed within 20 seconds; small batches keep old RouterOS happy
  const pending = await Command.find({
    router: req.nas._id,
    $or: [{ sentAt: null }, { sentAt: { $lte: new Date(Date.now() - 20000) } }],
  }).sort('createdAt').limit(3);

  let script = '';
  for (const command of pending) {
    const session = await Session.findById(command.session);
    if (!session) { await command.deleteOne(); continue; }
    script += mikrotik.commandScript(req.nas, command, session);
    command.sentAt = new Date();
    await command.save();
  }
  res.type('text').send(script);
});

router.get('/ack/:token/:id/:ok', async (req, res) => {
  const command = await Command.findOneAndDelete({ _id: req.params.id, router: req.nas._id });
  if (command && command.type === 'connect') {
    const session = await Session.findById(command.session);
    if (session && session.status === 'pending') {
      if (req.params.ok === '1') {
        session.status = 'active';
        session.startedAt = new Date();
        session.expiresAt = new Date(Date.now() + session.minutes * 60000);
      } else {
        session.status = 'failed';
      }
      await session.save();
    }
  }
  res.type('text').send('ok');
});

module.exports = router;
