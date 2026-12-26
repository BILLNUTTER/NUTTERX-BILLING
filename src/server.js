const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const mongoose = require('mongoose');
const config = require('./config');
const { sweep } = require('./sessions');
const { seedAll, migrateRouters } = require('./lib');
const { Isp } = require('./models');
const { ispLink, subdomain, NAME, RESERVED } = require('./links');

const app = express();
app.disable('x-powered-by');
app.use(compression()); // smaller pages load faster over WiFi
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' });
  req.body = req.body || {};
  next();
});

// One database connection, opened by the first request that needs it (works on Vercel too)
let ready;
const connect = () => (ready ||= mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 })
  .then(() => { // upgrades of old records run alongside, so the first visitor is not kept waiting
    seedAll(config.testMinutes).then(migrateRouters).catch((e) => console.error(e.message));
    require('./whatsapp').resume().catch((e) => console.error(`WhatsApp: ${e.message}`));
  })
  .catch((err) => { ready = undefined; throw err; }));

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  connect().then(() => next(), next);
});
app.use('/api/staff', require('./routes/staff'));
app.use('/api/isp', require('./routes/isp'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api/router', require('./routes/router'));
app.use('/api/hub', require('./routes/hub'));
app.use('/api/signup', require('./routes/signup'));
app.get('/api/public', (req, res) => res.json(config.contact));
app.get('/api/public/isp/:slug', async (req, res) => {
  const slug = String(req.params.slug).toLowerCase();
  const isp = NAME.test(slug) && (await Isp.findOne({ username: slug }));
  if (!isp) return res.status(404).json({ error: 'No ISP account with that username' });
  res.json({ name: isp.name, link: ispLink(isp.username) });
});

// The WiFi sign-in page, filled in before it is sent. If the database is slow, the page is sent
// without the data after three seconds and fetches it itself, with retries, so it never hangs.
const later = (ms) => new Promise((resolve) => setTimeout(() => resolve('slow'), ms));
app.get('/portal.html', async (req, res) => {
  res.set('Cache-Control', 'no-store').type('html');
  const { r, mac, preview } = req.query;
  let portalPage;
  try { portalPage = require('./portal-page'); } catch (err) { console.error(err.message); return res.status(500).send('The WiFi page could not be loaded.'); }
  if (preview !== undefined || !r) return res.send(portalPage());
  try {
    const work = (async () => { await connect(); return require('./routes/portal').pageData(r, mac); })();
    work.catch(() => {});
    const offer = await Promise.race([work, later(3000)]);
    if (offer === 'slow') return res.send(portalPage());
    res.send(portalPage(offer || { error: 'This WiFi portal is not available' }));
  } catch (err) {
    console.error(err.message);
    res.send(portalPage()); // the page tries again by itself
  }
});

/* Pages. They are read once; reading them this way also makes hosts such as Vercel include them. */
const pub = path.join(__dirname, '..', 'public');
// Scripts and styles are cached for a year, so their address changes whenever their content does
const stamp = require('crypto').createHash('md5').update(['css/style.css', 'css/home.css', 'css/portal.css', 'js/common.js', 'js/ui.js', 'js/isp.js', 'js/staff.js', 'js/app.js', 'js/themes.js', 'js/releases.js', 'js/season.js', 'js/home.js', 'js/register.js']
  .map((f) => fs.readFileSync(path.join(__dirname, '..', 'public', ...f.split('/')), 'utf8')).join('')).digest('hex').slice(0, 8);
const versioned = (html) => html.replace(/\?v=[0-9.]+/g, `?v=${stamp}`);
const home = versioned(fs.readFileSync(path.join(__dirname, '..', 'public', 'home.html'), 'utf8'));
const register = versioned(fs.readFileSync(path.join(__dirname, '..', 'public', 'register.html'), 'utf8'));
const dashboard = versioned(fs.readFileSync(path.join(__dirname, '..', 'public', 'app.html'), 'utf8'));
// pages hold nothing private, so the host may keep them ready near visitors until the next deployment
const EDGE = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=86400';
const sendDashboard = (res, slug = '') => res.set('Cache-Control', EDGE).type('html').send(dashboard.replace('name="isp" content=""', `name="isp" content="${slug}"`));

// "/" is the landing page, "/?billing=..." the admin portal, and each ISP has /<username> or <username>.<domain>
app.get('/', (req, res) => {
  const slug = subdomain(req.hostname);
  if (req.query.billing !== undefined || slug) return sendDashboard(res, slug);
  res.set('Cache-Control', EDGE).type('html').send(home);
});
app.get('/isp', (req, res) => sendDashboard(res));
// these pages carry one-time links, so nothing keeps a copy of them
app.get(['/register', '/register/welcome', '/welcome'], (req, res) => res.set('Cache-Control', 'no-store').type('html').send(register));
// files whose address carries a version never change, so browsers may keep them
app.use(express.static(pub, { index: false, setHeaders: (res) => { if (res.req.query.v) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } }));
// pages inside the dashboard: /<username>/portal, /isp/clients, or /portal on an ISP's own subdomain
const ASSETS = new Set(['api', 'css', 'js', 'fonts', 'favicon']);
app.get('/:slug/*rest', (req, res, next) => {
  const slug = req.params.slug.toLowerCase();
  const own = subdomain(req.hostname);
  if (own && !ASSETS.has(slug)) return sendDashboard(res, own);
  if (slug === 'isp') return sendDashboard(res);
  if (!NAME.test(slug) || RESERVED.has(slug) || /\.(js|css|html|ico|png|svg|txt|json|map|php)$/.test(slug)) return next();
  sendDashboard(res, slug);
});
app.get('/:slug', (req, res, next) => {
  const own = subdomain(req.hostname);
  if (own && !/\.[a-z0-9]+$/i.test(req.params.slug) && !ASSETS.has(req.params.slug.toLowerCase())) return sendDashboard(res, own);
  const slug = req.params.slug.toLowerCase();
  if (!NAME.test(slug) || RESERVED.has(slug) || /\.(js|css|html|ico|png|svg|txt|json|map|php)$/.test(slug)) return next();
  sendDashboard(res, slug);
});

app.use((err, req, res, next) => {
  if (err.name === 'CastError') return res.status(404).json({ error: 'Not found' });
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong' });
});

module.exports = app;

// On Vercel the platform runs the app; anywhere else we start the server ourselves
if (!process.env.VERCEL) {
  connect().then(() => {
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`NUTTERX BILLING SYSTEM running on port ${config.port}`);
      console.log(`Website:      ${config.publicUrl}/`);
      console.log(`ISP portal:   ${config.publicUrl}/isp`);
      console.log(`Admin portal: ${config.publicUrl}/?billing=${config.staffKey}`);
      setInterval(() => sweep().catch((e) => console.error(e.message)), 10000);
    });
  }).catch((err) => {
    console.error(`Cannot connect to MongoDB: ${err.message}`);
    process.exit(1);
  });
}
