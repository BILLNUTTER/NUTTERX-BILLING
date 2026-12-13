const crypto = require('crypto');
const { Session, Command, Voucher, Client } = require('./models');

const ONLINE_MS = 30000;
const isOnline = (router) => !!router.lastSeen && Date.now() - router.lastSeen.getTime() < ONLINE_MS;
const OPEN = ['pending', 'active'];

// Create a session for a device and queue it for the router
async function connect({ isp, router, pkg, mac, ip, source, voucher }) {
  const session = await Session.create({
    isp: isp._id, router: router._id, mac, ip,
    username: `nx-${mac.replace(/:/g, '').toLowerCase()}`,
    password: crypto.randomBytes(8).toString('hex'),
    package: pkg._id, packageName: pkg.name, price: pkg.price, minutes: pkg.minutes,
    downMbps: pkg.downMbps, upMbps: pkg.upMbps, source, voucher,
  });
  await Command.create({ router: router._id, session: session._id, type: 'connect' });
  return session;
}

async function disconnect(session, status = 'disconnected') {
  // a voucher that never got the device online can be used again
  if (status === 'failed' && session.voucher) {
    await Voucher.findOneAndUpdate({ _id: session.voucher }, { status: 'unused', mac: null, usedAt: null });
  }
  session.status = status;
  await session.save();
  await Command.deleteMany({ session: session._id });
  await Command.create({ router: session.router, session: session._id, type: 'disconnect' });
}

// Tell the router what a PPPoE login should look like now
async function syncClient(client) {
  client.live = !client.suspended && client.expiresAt > new Date();
  client.sync = 'pending';
  await client.save();
  await Command.deleteMany({ client: client._id });
  await Command.create({ router: client.router, client: client._id, type: 'ppp' });
}

// Close sessions whose time is over, and requests no router ever picked up
async function sweep() {
  const over = await Session.find({ status: 'active', expiresAt: { $lte: new Date() } });
  for (const s of over) await disconnect(s, 'expired');

  const stale = await Session.find({ status: 'pending', createdAt: { $lte: new Date(Date.now() - 120000) } });
  for (const s of stale) await disconnect(s, 'failed');

  for (const c of await Client.find({ live: true, expiresAt: { $lte: new Date() } })) await syncClient(c);
}

module.exports = { connect, disconnect, syncClient, sweep, isOnline, OPEN };
