require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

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
  testMinutes: Number(process.env.DEFAULT_TEST_MINUTES) || 5,
};
