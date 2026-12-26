const { Schema, model } = require('mongoose');
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });
const opts = { timestamps: true };

// indexes keep the common lists fast as records grow
const indexed = (schema, ...indexes) => { indexes.forEach((i) => schema.index(i)); return schema; };

const Isp = model('Isp', new Schema({
  name: { type: String, required: true, trim: true },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  active: { type: Boolean, default: true },
  phone: { type: String, default: '' },
  email: { type: String, default: '' },
  currency: { type: String, default: 'KES' },
  portal: {
    welcome: { type: String, default: 'Fast, reliable WiFi. Pick a package to get online.' },
    color: { type: String, default: '#0f9d72' },
    theme: { type: String, default: 'classic' },
    title: { type: String, default: '' },
    showSteps: { type: Boolean, default: true },
    steps: { type: String, default: 'Tap your preferred package.\nEnter your voucher code.\nWait a few seconds to be connected.' },
    showVoucher: { type: Boolean, default: true },
  },
  blockedMacs: { type: [String], default: [] },
  plan: { type: Schema.Types.ObjectId, ref: 'Plan' }, // what this ISP pays NUTTERX
  seeded: { type: Boolean, default: false }, // has the starter package
  // Kept only so that version 0.1 settings can be moved into a package
  testPlan: { name: String, minutes: Number, cooldownMinutes: Number, enabled: Boolean },
}, opts));

const Package = model('Package', new Schema({
  isp: ref('Isp'),
  type: { type: String, enum: ['hotspot', 'pppoe'], default: 'hotspot' },
  name: { type: String, required: true, trim: true },
  price: { type: Number, default: 0 },
  durationValue: { type: Number, required: true },
  durationUnit: { type: String, enum: ['minutes', 'hours', 'days', 'weeks', 'months'], required: true },
  minutes: { type: Number, required: true },
  downMbps: { type: Number, default: 0 }, // 0 = no limit
  upMbps: { type: Number, default: 0 },
  cooldownMinutes: { type: Number, default: 0 }, // free packages: wait before the same device can reuse
  devices: { type: Number, default: 1 }, // hotspot only: devices that can share one purchase
  active: { type: Boolean, default: true },
}, opts));

const Voucher = model('Voucher', new Schema({
  isp: ref('Isp'),
  package: ref('Package'),
  code: { type: String, required: true, unique: true },
  status: { type: String, enum: ['unused', 'used'], default: 'unused' },
  mac: String,
  usedAt: Date,
}, opts));

const Router = model('Router', new Schema({
  isp: ref('Isp'),
  name: { type: String, required: true, trim: true },
  hotspotPort: String, // used by version 0.1/0.2 routers only
  // chosen on the port setup page; unticked ports keep open internet
  ports: { type: [{ _id: false, name: String, hotspot: Boolean, pppoe: Boolean }], default: [] },
  configStatus: { type: String, enum: ['new', 'applying', 'done', 'failed'] },
  configuredAt: Date,
  // last report from the router itself
  interfaces: { type: [{ _id: false, name: String, type: { type: String }, bridge: String, running: Boolean, wan: Boolean }], default: [] },
  info: { version: String, board: String, uptime: String, cpu: String, bootAt: Date, cpuRecent: { type: [Number], default: [] } },
  pollEvery: Number,                              // seconds between polls the router was last told to use
  busyUntil: Date,                                // stay on fast polling until then
  pppOnline: { type: [String], default: [] },
  lanIps: { type: [String], default: [] },
  allowSharing: { type: Boolean, default: true }, // may hotspot users share to other devices
  sharingRev: Number,                             // version of the blocking rules last sent
  noShareRaw: Number,                             // blocking rules the router says it has
  noShareMangle: Number,
  remote: { type: Boolean, default: false },      // remote Winbox tunnel requested
  tunnelIndex: Number,
  wgKey: String,
  hosts: { type: [{ _id: false, mac: String, name: String }], default: [] }, // device names the router knows (from DHCP)
  reportedAt: Date,
  usageAt: Date,
  watchUntil: Date, // someone is looking at a live graph
  token: { type: String, required: true, unique: true },     // secret, used by the router
  portalKey: { type: String, required: true, unique: true }, // public, used by the captive portal
  lastSeen: Date,
}, opts));

const Session = model('Session', indexed(new Schema({
  isp: ref('Isp'),
  router: ref('Router'),
  mac: { type: String, required: true },
  ip: { type: String, required: true },
  username: String,
  password: String,
  // copied from the package, so later edits do not rewrite history
  package: { type: Schema.Types.ObjectId, ref: 'Package' },
  packageName: String,
  price: Number,
  minutes: Number,
  downMbps: Number,
  upMbps: Number,
  source: { type: String, enum: ['free', 'voucher', 'shared'], default: 'free' },
  devices: { type: Number, default: 1 },
  group: String,    // sessions sharing one purchase
  joinCode: String, // what another device types to join
  account: { type: Schema.Types.ObjectId, ref: 'Account' }, // the customer's sign-in details
  voucher: { type: Schema.Types.ObjectId, ref: 'Voucher' },
  status: { type: String, enum: ['pending', 'active', 'failed', 'expired', 'disconnected', 'replaced'], default: 'pending' },
  startedAt: Date,
  seenAt: Date, // last time the router listed this device as signed in
  expiresAt: Date,
}, opts), { isp: 1, createdAt: -1 }, { status: 1, expiresAt: 1 }, { router: 1, mac: 1 }));

// What a hotspot customer types to sign in on another device. One per customer, made at the first connection.
const Account = model('Account', indexed(new Schema({
  isp: ref('Isp'),
  username: { type: String, required: true },
  pin: { type: String, required: true }, // 4 digits; the ISP reads it out to the customer
  name: { type: String, default: '' }, // the customer's name, if the ISP has entered one
  macs: [String],
}, opts), { isp: 1, username: 1 }, { isp: 1, macs: 1 }));

// A home customer on a fixed wire, signing in with PPPoE
const Client = model('Client', new Schema({
  isp: ref('Isp'),
  router: ref('Router'),
  package: ref('Package'),
  name: { type: String, required: true, trim: true },
  phone: { type: String, default: '' },
  location: { type: String, default: '' },
  username: { type: String, required: true },
  password: { type: String, required: true },
  suspended: { type: Boolean, default: false },
  expiresAt: Date,
  live: Boolean, // whether the router should currently allow this login
  sync: { type: String, enum: ['pending', 'ok', 'failed'], default: 'pending' },
  onlineSince: Date, // when the router first reported this login online
}, opts));

// Money received for a home (PPPoE) client: when they were added and each renewal
const Sale = model('Sale', indexed(new Schema({
  isp: ref('Isp'),
  kind: { type: String, enum: ['pppoe'], default: 'pppoe' },
  client: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
  who: String, // client name at the time
  packageName: String,
  amount: { type: Number, default: 0 },
}, opts), { isp: 1, createdAt: -1 }));

// Work waiting for a router to pick up on its next poll
const Command = model('Command', new Schema({
  router: ref('Router'),
  session: { type: Schema.Types.ObjectId, ref: 'Session', index: true },
  client: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
  username: String, // for removing a deleted PPPoE login
  type: { type: String, enum: ['connect', 'disconnect', 'apply', 'ppp', 'ppp-remove', 'sharing', 'tunnel'], required: true },
  sentAt: Date,
}, opts));

// NUTTERX's own price list for ISPs
const Plan = model('Plan', new Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  currency: { type: String, default: 'KES' },
  monthlyFee: { type: Number, default: 0 },
  hotspotPercent: { type: Number, default: 0 },
  pppoeFee: { type: Number, default: 0 }, // per active PPPoE client per month
  isDefault: { type: Boolean, default: false },
}, opts));

const Payment = model('Payment', new Schema({
  isp: ref('Isp'),
  amount: { type: Number, required: true },
  note: { type: String, default: '' },
}, opts));

// Data and time used, one row per user, router, package and day
const Usage = model('Usage', indexed(new Schema({
  isp: ref('Isp'),
  router: ref('Router'),
  kind: { type: String, enum: ['hotspot', 'pppoe'] },
  username: String,
  label: String,
  packageName: String,
  day: String,
  down: { type: Number, default: 0 },
  up: { type: Number, default: 0 },
  seconds: { type: Number, default: 0 },
}, opts), { isp: 1, day: 1 }, { router: 1, username: 1, day: 1 }));

const Log = model('Log', new Schema({
  isp: { type: Schema.Types.ObjectId, ref: 'Isp', index: true },
  actor: String,
  action: String,
}, opts).index({ isp: 1, createdAt: -1 }));

// Last byte counters and recent speeds of each user
const Counter = model('Counter', indexed(new Schema({
  router: ref('Router'),
  username: String,
  up: Number,
  down: Number,
  at: Date,
  samples: { type: [{ _id: false, t: Number, down: Number, up: Number }], default: [] },
}, opts), { router: 1, username: 1 }));

// People who asked for an account. They verify their email, then wait for staff to approve.
const Signup = model('Signup', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, required: true },
  company: { type: String, required: true, trim: true },
  name: { type: String, default: '' },
  status: { type: String, enum: ['unverified', 'pending', 'approved', 'rejected'], default: 'unverified' },
  codeHash: String, codeExpires: Date, codeSentAt: Date, attempts: { type: Number, default: 0 },
  setupHash: String, setupExpires: Date,        // lets an approved person choose a password
  isp: { type: Schema.Types.ObjectId, ref: 'Isp' },
  reason: { type: String, default: '' },
  notified: { email: Boolean, whatsapp: Boolean },
  decidedAt: Date,
}, opts));

// WhatsApp login (Baileys keeps it here so a restart does not need a new QR code)
const WaAuth = model('WaAuth', new Schema({ _id: String, data: String }, { versionKey: false }));

module.exports = { Signup, WaAuth, Sale, Account, Isp, Package, Voucher, Router, Session, Client, Command, Log, Plan, Payment, Usage, Counter };
