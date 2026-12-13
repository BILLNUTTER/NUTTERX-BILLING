const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { jwtSecret } = require('./config');

const sign = (payload) => jwt.sign(payload, jwtSecret, { expiresIn: '12h' });

const requireRole = (role) => (req, res, next) => {
  try {
    const data = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), jwtSecret);
    if (data.role !== role) throw new Error('wrong role');
    req.user = data;
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in again' });
  }
};

const safeEqual = (a, b) => {
  const hash = (v) => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
};

// Simple in-memory limit: 10 failed logins per 10 minutes per IP
const fails = new Map();
const loginLimit = (req, res, next) => {
  const now = Date.now();
  const list = (fails.get(req.ip) || []).filter((t) => now - t < 600000);
  if (list.length >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in 10 minutes.' });
  res.on('finish', () => { if (res.statusCode === 401) fails.set(req.ip, [...list, now]); });
  next();
};

module.exports = { sign, requireRole, safeEqual, loginLimit };
