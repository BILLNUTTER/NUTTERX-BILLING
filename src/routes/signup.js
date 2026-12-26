// Public: ask for an account, confirm the email, choose a password after approval
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Signup, Isp } = require('../models');
const signups = require('../signups');
const whatsapp = require('../whatsapp');
const { ispLink } = require('../links');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// a few requests per address and hour keeps the form from being used to flood inboxes
const hits = new Map();
const limit = (req, res, next) => {
  const now = Date.now(); const list = (hits.get(req.ip) || []).filter((t) => now - t < 3600000);
  if (list.length >= 12) return res.status(429).json({ error: 'Too many requests. Try again in an hour.' });
  hits.set(req.ip, [...list, now]);
  next();
};

router.post('/', limit, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 80);
  const company = String(req.body.company || '').trim().slice(0, 60);
  const name = String(req.body.name || '').trim().slice(0, 60);
  const phone = whatsapp.digits(req.body.phone);
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
  if (company.length < 2) return res.status(400).json({ error: 'Enter your company name' });
  if (!whatsapp.valid(phone)) return res.status(400).json({ error: 'Enter a phone number, for example 0712 345 678' });
  if (await Isp.exists({ email })) return res.status(409).json({ error: 'There is already an account with this email. Sign in instead.' });
  let signup = await Signup.findOne({ email });
  if (signup && signup.status !== 'unverified') {
    const msg = { pending: 'This email is already confirmed and waiting for approval. We will contact you soon.', approved: 'This request was approved. Check your email for the sign-in link.', rejected: 'This request was not approved. Contact us on WhatsApp if you think this is a mistake.' }[signup.status];
    return res.status(409).json({ error: msg, status: signup.status });
  }
  if (signup && Date.now() - +new Date(signup.codeSentAt || 0) < 60000) return res.status(429).json({ error: 'A code was just sent. Wait a minute before asking for another.' });
  if (signup) { Object.assign(signup, { phone, company, name }); await signup.save(); } else signup = await Signup.create({ email, phone, company, name });
  try { await signups.sendCode(signup); } catch (e) {
    console.error('Sign-up email failed:', e.message);
    return res.status(e.status === 503 ? 503 : 502).json({ error: e.status === 503 ? 'Sign-up by email is not switched on yet. Please contact us on WhatsApp.' : 'We could not send the email. Check the address and try again.' });
  }
  res.status(201).json({ ok: true, minutes: signups.CODE_MINUTES });
});

router.post('/resend', limit, async (req, res) => {
  const signup = await Signup.findOne({ email: String(req.body.email || '').trim().toLowerCase() });
  if (!signup || signup.status !== 'unverified') return res.status(404).json({ error: 'Start again from the sign-up form' });
  if (Date.now() - +new Date(signup.codeSentAt || 0) < 60000) return res.status(429).json({ error: 'Wait a minute before asking for another code.' });
  try { await signups.sendCode(signup); } catch { return res.status(502).json({ error: 'We could not send the email.' }); }
  res.json({ ok: true });
});

router.post('/verify', limit, async (req, res) => {
  const signup = await Signup.findOne({ email: String(req.body.email || '').trim().toLowerCase() });
  if (!signup || signup.status !== 'unverified') return res.status(404).json({ error: 'Start again from the sign-up form' });
  const problem = signups.checkCode(signup, req.body.code || '');
  if (problem) { await signup.save(); return res.status(400).json({ error: problem }); }
  Object.assign(signup, { status: 'pending', codeHash: undefined, codeExpires: undefined });
  await signup.save();
  res.json({ ok: true, status: 'pending' });
});

// the link in the approval email
router.get('/welcome/:token', async (req, res) => {
  const signup = await Signup.findOne({ setupHash: signups.sha(req.params.token) });
  if (!signup || !signup.setupExpires || signup.setupExpires < Date.now()) return res.status(404).json({ error: 'This link has expired. Ask us to send a new one.' });
  const isp = await Isp.findById(signup.isp);
  res.json({ company: signup.company, username: isp?.username || '', link: isp ? ispLink(isp.username) : '' });
});
router.post('/welcome/:token', limit, async (req, res) => {
  const signup = await Signup.findOne({ setupHash: signups.sha(req.params.token) });
  if (!signup || !signup.setupExpires || signup.setupExpires < Date.now()) return res.status(404).json({ error: 'This link has expired. Ask us to send a new one.' });
  const password = String(req.body.password || '');
  if (password.length < 6) return res.status(400).json({ error: 'Choose a password of 6 or more characters' });
  const isp = await Isp.findById(signup.isp);
  if (!isp) return res.status(404).json({ error: 'Account not found' });
  isp.passwordHash = await bcrypt.hash(password, 10);
  await isp.save();
  signup.setupHash = undefined; signup.setupExpires = undefined;
  await signup.save();
  res.json({ ok: true, link: ispLink(isp.username), username: isp.username });
});

// test mode only (SMTP_TEST=1): lets the automated browser test read the emails it triggered
if (require('../config').mail.test) router.get('/_outbox', (req, res) => res.json(require('../mail').outbox));

module.exports = router;
