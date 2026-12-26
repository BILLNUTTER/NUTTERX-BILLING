require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
// "today" and daily charts follow this time zone, also on hosts that run in UTC
process.env.TZ = process.env.TIME_ZONE || 'Africa/Nairobi';

const required = ['MONGODB_URI', 'PUBLIC_URL', 'STAFF_PORTAL_KEY', 'STAFF_USERNAME', 'STAFF_PASSWORD', 'JWT_SECRET'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(', ')}`);
  process.exit(1);
}

const publicUrl = process.env.PUBLIC_URL.replace(/\/+$/, '');
// PUBLIC_URL is written into router scripts, so only allow plain http(s)://host[:port]
if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(publicUrl)) {
  console.error('PUBLIC_URL must look like http://192.168.88.10:3000 or https://billing.example.com');
  process.exit(1);
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUri: process.env.MONGODB_URI,
  publicUrl,
  staffKey: process.env.STAFF_PORTAL_KEY,
  staffUser: process.env.STAFF_USERNAME,
  staffPass: process.env.STAFF_PASSWORD,
  jwtSecret: process.env.JWT_SECRET,
  contact: { phone: process.env.CONTACT_PHONE || '', email: process.env.CONTACT_EMAIL || '' },
  // Optional server with a public IP that gives remote Winbox access (see docs/REMOTE-WINBOX.md)
  hub: {
    enabled: /^[A-Za-z0-9.-]+$/.test(process.env.HUB_HOST || '') && /^[A-Za-z0-9+/]{43}=$/.test(process.env.HUB_PUBLIC_KEY || '') && (process.env.HUB_TOKEN || '').length >= 16,
    host: process.env.HUB_HOST,
    publicKey: process.env.HUB_PUBLIC_KEY,
    token: process.env.HUB_TOKEN,
    port: Number(process.env.HUB_WG_PORT) || 51820,
    portBase: Number(process.env.HUB_PORT_BASE) || 20000,
  },
  // Outgoing email for sign-up codes and approvals (any SMTP account, e.g. Gmail app password, Brevo, Zoho)
  mail: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: /^(1|true|yes)$/i.test(process.env.SMTP_SECURE || '') || Number(process.env.SMTP_PORT) === 465,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || '',
    test: process.env.SMTP_TEST === '1', // keeps messages in memory instead of sending them
  },
  // Baileys keeps one long-lived connection to WhatsApp, so it needs a host that stays running (not Vercel)
  whatsapp: { enabled: !process.env.VERCEL && process.env.WHATSAPP !== 'off', fake: process.env.WHATSAPP_FAKE === '1' },
  testMinutes: Number(process.env.DEFAULT_TEST_MINUTES) || 5,
  // how often a linked router asks for work; higher means fewer requests but slower connects
  pollSeconds: Math.min(60, Math.max(3, Math.round(Number(process.env.POLL_SECONDS)) || 5)),
  // when nothing is happening the router asks less often, which spares its CPU and the connection
  idlePollSeconds: Math.min(60, Math.max(3, Math.round(Number(process.env.IDLE_POLL_SECONDS)) || 10)),
  // your own domain with a wildcard record gives every ISP a subdomain
  baseDomain: /^[a-z0-9.-]+\.[a-z]{2,}$/.test(process.env.BASE_DOMAIN || '') ? process.env.BASE_DOMAIN : '',
};
