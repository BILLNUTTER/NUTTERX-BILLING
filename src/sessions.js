const { Session, Command } = require('./models');

const ONLINE_MS = 30000;
const isOnline = (router) => !!router.lastSeen && Date.now() - router.lastSeen.getTime() < ONLINE_MS;

async function disconnect(session, status = 'disconnected') {
  session.status = status;
  await session.save();
  await Command.deleteMany({ session: session._id });
  await Command.create({ router: session.router, session: session._id, type: 'disconnect' });
}

// Close sessions whose time is over, and requests no router ever picked up
async function sweep() {
  const over = await Session.find({ status: 'active', expiresAt: { $lte: new Date() } });
  for (const s of over) await disconnect(s, 'expired');

  const stale = await Session.find({ status: 'pending', createdAt: { $lte: new Date(Date.now() - 120000) } });
  for (const s of stale) await disconnect(s, 'failed');
}

module.exports = { disconnect, sweep, isOnline };
