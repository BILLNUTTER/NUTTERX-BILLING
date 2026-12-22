const crypto = require('crypto');
const { Session, Command, Voucher, Client, Account } = require('./models');

const { pollSeconds, idlePollSeconds } = require('./config');
const ONLINE_MS = Math.max(30, idlePollSeconds * 3, pollSeconds * 4) * 1000;
const isOnline = (router) => !!router.lastSeen && Date.now() - router.lastSeen.getTime() < ONLINE_MS;
const OPEN = ['pending', 'active'];
// A hotspot session counts as online only while its router is reachable and still lists the device.
// Without this, a router switched off for days would keep showing everyone as online until their package ended.
const SEEN_MS = 180000;
const hotspotOnline = (session, router) => {
  if (session.status !== 'active' || !router || !isOnline(router)) return false;
  const last = Math.max(+new Date(session.seenAt || 0), +new Date(session.startedAt || 0));
  return Date.now() - last < SEEN_MS;
};

// A new connection from a device replaces whatever it had before
async function replace(isp, mac, ip, routerId) {
  for (const s of await Session.find({ isp: isp._id, status: { $in: OPEN }, $or: [{ mac }, { router: routerId, ip }] })) {
    await Command.deleteMany({ session: s._id });
    // for the same device on the same router the connect script removes the old user itself
    if (s.mac !== mac || String(s.router) !== String(routerId)) await Command.create({ router: s.router, session: s._id, type: 'disconnect' });
    s.status = 'replaced';
    await s.save();
  }
}

// The customer's sign-in details: made the first time a device connects, then reused
async function accountFor(isp, mac) {
  const found = await Account.findOne({ isp: isp._id, macs: mac });
  if (found) return found;
  for (let tries = 0; ; tries++) {
    const username = `u${crypto.randomInt(10000, 99999)}`;
    if (tries > 20 || !(await Account.exists({ isp: isp._id, username }))) {
      return Account.create({ isp: isp._id, username, pin: String(crypto.randomInt(0, 10000)).padStart(4, '0'), macs: [mac] });
    }
  }
}

// Create a session for a device and queue it for the router
async function connect({ isp, router, pkg, mac, ip, source, voucher, joinCode, parent, account }) {
  await replace(isp, mac, ip, router._id);
  account ||= await accountFor(isp, mac);
  const session = await Session.create({
    group: parent ? parent.group : crypto.randomBytes(8).toString('hex'),
    joinCode: parent ? parent.joinCode : joinCode || crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase(),
    expiresAt: parent?.expiresAt,
    isp: isp._id, router: router._id, mac, ip, account: account._id,
    username: `nx-${mac.replace(/:/g, '').toLowerCase()}`,
    password: crypto.randomBytes(8).toString('hex'),
    package: pkg._id, packageName: pkg.name, price: parent ? 0 : pkg.price, minutes: pkg.minutes,
    downMbps: pkg.downMbps, upMbps: pkg.upMbps, devices: pkg.devices || 1, source, voucher,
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

// Set a new end time for a hotspot purchase, also one that has already run out.
// Devices sharing the purchase all get the same time.
async function extend(session, expiresAt) {
  const shared = session.group ? await Session.find({ isp: session.isp, group: session.group, status: { $in: OPEN } }) : [];
  const list = shared.some((s) => s.id === session.id) ? shared : [session, ...shared];
  for (const s of list) {
    // waiting to connect keeps waiting; anything else counts as active again
    if (s.status !== 'pending') s.status = 'active';
    s.startedAt = s.startedAt || new Date();
    s.expiresAt = expiresAt;
    await s.save();
    await Command.deleteMany({ session: s._id });
    await Command.create({ router: s.router, session: s._id, type: 'connect' });
  }
}

// A new expiry chosen by an ISP: in the future and within two years
const readExpiry = (value) => {
  const date = new Date(value);
  return date > new Date() && date - Date.now() < 731 * 86400000 ? date : null;
};

// Tell the router what a PPPoE login should look like now
async function syncClient(client) {
  client.live = !client.suspended && client.expiresAt > new Date();
  client.sync = 'pending';
  await client.save();
  await Command.deleteMany({ client: client._id });
  await Command.create({ router: client.router, client: client._id, type: 'ppp' });
}

// Close sessions whose time is over, and requests no router ever picked up.
// Pages and routers ask often, so it runs at most once every two seconds.
let swept = 0;
async function sweep() {
  if (Date.now() - swept < 2000) return;
  swept = Date.now();
  // looked up together, which saves round trips to the database
  const [over, stale] = await Promise.all([
    Session.find({ status: 'active', expiresAt: { $lte: new Date() } }),
    Session.find({ status: 'pending', createdAt: { $lte: new Date(Date.now() - 120000) } }),
  ]);
  for (const s of over) await disconnect(s, 'expired');
  for (const s of stale) await disconnect(s, 'failed');

  for (const c of await Client.find({ live: true, expiresAt: { $lte: new Date() } })) await syncClient(c);
}

module.exports = { accountFor, connect, disconnect, extend, readExpiry, syncClient, sweep, isOnline, hotspotOnline, OPEN };
