const { Schema, model } = require('mongoose');
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true, index: true });
const opts = { timestamps: true };

const Isp = model('Isp', new Schema({
  name: { type: String, required: true, trim: true },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  active: { type: Boolean, default: true },
  // The single free test plan shown on this ISP's captive portal
  testPlan: {
    name: { type: String, default: 'Free Test' },
    minutes: { type: Number, default: 5 },
    cooldownMinutes: { type: Number, default: 0 }, // wait time before the same device can use it again
    enabled: { type: Boolean, default: true },
  },
}, opts));

const Router = model('Router', new Schema({
  isp: ref('Isp'),
  name: { type: String, required: true, trim: true },
  hotspotPort: { type: String, default: '' }, // empty = router already has a hotspot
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
  minutes: Number,
  status: { type: String, enum: ['pending', 'active', 'failed', 'expired', 'disconnected'], default: 'pending' },
  startedAt: Date,
  expiresAt: Date,
}, opts));

// Work waiting for a router to pick up on its next poll
const Command = model('Command', new Schema({
  router: ref('Router'),
  session: ref('Session'),
  type: { type: String, enum: ['connect', 'disconnect'], required: true },
  sentAt: Date,
}, opts));

module.exports = { Isp, Router, Session, Command };
