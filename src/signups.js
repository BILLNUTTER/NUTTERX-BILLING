// New ISP accounts: verify the email, wait for staff, then approve or reject
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('./config');
const mail = require('./mail');
const whatsapp = require('./whatsapp');
const { Signup, Isp, Plan } = require('./models');
const { seedIsp, log } = require('./lib');
const { ispLink, NEW_NAME, RESERVED } = require('./links');

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const codeHash = (code, id) => sha(`${code}:${id}`);
const CODE_MINUTES = 15;

async function sendCode(signup) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  signup.codeHash = codeHash(code, signup._id);
  signup.codeExpires = new Date(Date.now() + CODE_MINUTES * 60000);
  signup.codeSentAt = new Date();
  signup.attempts = 0;
  await signup.save();
  await mail.send(signup.email, `Your NUTTERX BILLING code: ${code}`,
    mail.shell('Confirm your email', `<p>Hello ${mail.esc(signup.name || signup.company)}, enter this code to confirm your email address:</p>
      <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:18px 0">${code}</p><p>It works for ${CODE_MINUTES} minutes.</p>`),
    `Your NUTTERX BILLING code is ${code}. It works for ${CODE_MINUTES} minutes.`);
}

function checkCode(signup, code) {
  if (signup.attempts >= 5) return 'Too many wrong codes. Ask for a new code.';
  if (!signup.codeHash || !signup.codeExpires || signup.codeExpires < Date.now()) return 'That code has expired. Ask for a new code.';
  signup.attempts += 1;
  const a = Buffer.from(codeHash(String(code).trim(), signup._id)); const b = Buffer.from(signup.codeHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? '' : 'That code is not right.';
}

// "Kasarani Net Ltd" becomes "kasarani-net-ltd", made unique
async function makeUsername(company) {
  let base = String(company).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/g, '');
  if (base.length < 3) base = `${base}isp`.replace(/^-+/, '').padEnd(3, 'x');
  let name = base;
  for (let i = 2; RESERVED.has(name) || !NEW_NAME.test(name) || (await Isp.exists({ username: name })); i += 1) name = `${base.slice(0, 26)}-${i}`;
  return name;
}

const wa = (signup, text) => whatsapp.send(signup.phone, text);

async function approve(signup, planId) {
  const username = await makeUsername(signup.company);
  const token = crypto.randomBytes(24).toString('hex');
  const isp = await Isp.create({
    name: signup.company.slice(0, 60), username, phone: signup.phone, email: signup.email,
    passwordHash: await bcrypt.hash(crypto.randomBytes(18).toString('hex'), 10), // unusable until they choose their own
  });
  const plan = (planId && (await Plan.findById(planId))) || (await Plan.findOne({ isDefault: true }));
  if (plan) isp.plan = plan._id;
  await isp.save();
  await seedIsp(isp, config.testMinutes);
  Object.assign(signup, { status: 'approved', isp: isp._id, decidedAt: new Date(), setupHash: sha(token), setupExpires: new Date(Date.now() + 7 * 86400000) });
  log(isp._id, 'admin', `Approved sign-up for ${isp.name}`);
  const link = ispLink(username); const setup = `${config.publicUrl}/register?token=${token}`; // the register page doubles as the choose-a-password page
  let emailed = false;
  try {
    await mail.send(signup.email, 'Your NUTTERX BILLING account is approved',
      mail.shell('You are approved', `<p>Hello ${mail.esc(signup.name || signup.company)}, <b>${mail.esc(signup.company)}</b> now has a NUTTERX BILLING account.</p>
        <p>Your sign-in link:</p><p><a href="${mail.esc(link)}">${mail.esc(link)}</a></p><p>Your username is <b>${mail.esc(username)}</b>. First choose your password:</p>${mail.button(setup, 'Choose your password')}
        <p style="font-size:12px;color:#6b7b75">That button works for 7 days.</p>`),
      `Your NUTTERX BILLING account is approved.\nSign-in link: ${link}\nUsername: ${username}\nChoose your password (valid 7 days): ${setup}`);
    emailed = true;
  } catch (e) { console.error('Approval email failed:', e.message); }
  const sent = await wa(signup, `Hello ${signup.company}, your NUTTERX BILLING account is approved. We emailed your sign-in link to ${signup.email}. Reply here if you need help.`);
  signup.notified = { email: emailed, whatsapp: sent };
  await signup.save();
  return { isp, username, emailed, whatsapp: sent, setup };
}

async function reject(signup, reason = '') {
  Object.assign(signup, { status: 'rejected', decidedAt: new Date(), reason: String(reason).slice(0, 300) });
  let emailed = false;
  try {
    await mail.send(signup.email, 'About your NUTTERX BILLING request',
      mail.shell('We could not approve this request', `<p>Hello ${mail.esc(signup.name || signup.company)}, we could not approve the account request for <b>${mail.esc(signup.company)}</b>.</p>${signup.reason ? `<p>${mail.esc(signup.reason)}</p>` : ''}<p>Reply to this email or message us on WhatsApp if you think this is a mistake.</p>`),
      `We could not approve the account request for ${signup.company}. ${signup.reason}`);
    emailed = true;
  } catch (e) { console.error('Rejection email failed:', e.message); }
  const sent = await wa(signup, `Hello ${signup.company}, we could not approve your NUTTERX BILLING request. ${signup.reason || 'Reply here if you think this is a mistake.'}`);
  signup.notified = { email: emailed, whatsapp: sent };
  await signup.save();
  return { emailed, whatsapp: sent };
}

module.exports = { sendCode, checkCode, approve, reject, sha, makeUsername, CODE_MINUTES };
