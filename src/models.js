const { Schema, model } = require('mongoose');
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });
const opts = { timestamps: true };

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
    showVoucher: { type: Boolean, default: true },
  },
  blockedMacs: { type: [String], default: [] },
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
  info: { version: String, board: String, uptime: String, cpu: String },
  pppOnline: { type: [String], default: [] },
  reportedAt: Date,
  token: { type: String, required: true, unique: true },     // secret, used by the router
  portalKey: { type: String, required: true, unique: true }, // public, used by the captive portal
  lastSeen: Date,
}, opts));

const Session = model('Session', new Schema({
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
  source: { type: String, enum: ['free', 'voucher'], default: 'free' },
  voucher: { type: Schema.Types.ObjectId, ref: 'Voucher' },
  status: { type: String, enum: ['pending', 'active', 'failed', 'expired', 'disconnected'], default: 'pending' },
  startedAt: Date,
  expiresAt: Date,
}, opts));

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
}, opts));

// Work waiting for a router to pick up on its next poll
const Command = model('Command', new Schema({
  router: ref('Router'),
  session: { type: Schema.Types.ObjectId, ref: 'Session', index: true },
  client: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
  username: String, // for removing a deleted PPPoE login
  type: { type: String, enum: ['connect', 'disconnect', 'apply', 'ppp', 'ppp-remove'], required: true },
  sentAt: Date,
}, opts));

const Log = model('Log', new Schema({
  isp: { type: Schema.Types.ObjectId, ref: 'Isp', index: true },
  actor: String,
  action: String,
}, opts));

module.exports = { Isp, Package, Voucher, Router, Session, Client, Command, Log };
