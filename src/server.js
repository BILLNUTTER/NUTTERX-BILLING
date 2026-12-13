const path = require('path');
const express = require('express');
const compression = require('compression');
const mongoose = require('mongoose');
const config = require('./config');
const { sweep } = require('./sessions');
const { seedAll, migrateRouters } = require('./lib');

const app = express();
app.disable('x-powered-by');
app.use(compression()); // smaller pages load faster over WiFi
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' });
  req.body = req.body || {};
  next();
});

app.use('/api/staff', require('./routes/staff'));
app.use('/api/isp', require('./routes/isp'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api/router', require('./routes/router'));
app.use('/api/hub', require('./routes/hub'));
const pub = path.join(__dirname, '..', 'public');
app.get('/api/public', (req, res) => res.json(config.contact));
// "/" is the landing page; "/?billing=..." is the admin portal and "/isp" the ISP portal
app.get('/', (req, res) => res.sendFile(path.join(pub, req.query.billing === undefined ? 'index.html' : 'app.html')));
app.get('/isp', (req, res) => res.sendFile(path.join(pub, 'app.html')));
app.use('/fonts', express.static(path.join(pub, 'fonts'), { maxAge: '30d' }));
app.use(express.static(pub));

app.use((err, req, res, next) => {
  if (err.name === 'CastError') return res.status(404).json({ error: 'Not found' });
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong' });
});

mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 })
  .then(async () => {
    await seedAll(config.testMinutes);
    await migrateRouters();
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`NUTTERX BILLING SYSTEM running on port ${config.port}`);
      console.log(`Website:      ${config.publicUrl}/`);
      console.log(`ISP portal:   ${config.publicUrl}/isp`);
      console.log(`Admin portal: ${config.publicUrl}/?billing=${config.staffKey}`);
      setInterval(() => sweep().catch((e) => console.error(e.message)), 10000);
    });
  })
  .catch((err) => {
    console.error(`Cannot connect to MongoDB: ${err.message}`);
    process.exit(1);
  });
