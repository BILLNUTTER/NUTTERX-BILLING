// Sends email through the SMTP account in .env
const nodemailer = require('nodemailer');
const { mail } = require('./config');

const outbox = []; // only used when SMTP_TEST=1
let transport;
const configured = () => mail.test || !!(mail.host && mail.from);

function getTransport() {
  if (transport) return transport;
  transport = mail.test
    ? nodemailer.createTransport({ jsonTransport: true })
    : nodemailer.createTransport({ host: mail.host, port: mail.port, secure: mail.secure, auth: mail.user ? { user: mail.user, pass: mail.pass } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  return transport;
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shell = (title, body) => `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#10211b">
  <div style="font-weight:700;letter-spacing:.5px;color:#0f9f6e;margin-bottom:14px">NUTTERX BILLING</div>
  <h2 style="margin:0 0 12px">${esc(title)}</h2>${body}
  <p style="color:#6b7b75;font-size:12px;margin-top:28px">If you did not expect this message you can ignore it.</p></div>`;
const button = (href, label) => `<p style="margin:22px 0"><a href="${esc(href)}" style="background:#0f9f6e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;display:inline-block">${esc(label)}</a></p>`;

async function send(to, subject, html, text) {
  if (!configured()) throw Object.assign(new Error('Email is not set up on this server'), { status: 503 });
  const info = await getTransport().sendMail({ from: mail.from, to, subject, html, text });
  if (mail.test) outbox.push({ to, subject, text, html });
  return info;
}

module.exports = { send, shell, button, esc, configured, outbox };
