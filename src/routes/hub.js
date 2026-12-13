// The WireGuard hub asks here which routers to accept (see hub/sync.sh)
const router = require('express').Router();
const { hub } = require('../config');
const { Router } = require('../models');
const { safeEqual } = require('../auth');
const { tunnelIp } = require('../mikrotik');

router.get('/peers', async (req, res) => {
  if (!hub.enabled || !safeEqual(req.get('x-hub-token') || '', hub.token)) return res.status(404).type('text').send('');
  hub.lastSync = new Date();
  const rows = await Router.find({ remote: true });
  res.type('text').send(rows.filter((r) => r.wgKey).map((r) => `${r.wgKey} ${tunnelIp(r)} ${hub.portBase + r.tunnelIndex}\n`).join(''));
});

module.exports = router;
