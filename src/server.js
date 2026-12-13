const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const config = require('./config');
const { sweep } = require('./sessions');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
  req.body = req.body || {};
  next();
});

app.use('/api/staff', require('./routes/staff'));
app.use('/api/isp', require('./routes/isp'));
app.use('/api/portal', require('./routes/portal'));
app.use('/api/router', require('./routes/router'));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  if (err.name === 'CastError') return res.status(404).json({ error: 'Not found' });
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong' });
});

mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 })
  .then(() => {
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`NUTTERX BILLING SYSTEM running on port ${config.port}`);
      console.log(`ISP portal:   ${config.publicUrl}/`);
      console.log(`Staff portal: ${config.publicUrl}/?billing=${config.staffKey}`);
      setInterval(() => sweep().catch((e) => console.error(e.message)), 10000);
    });
  })
  .catch((err) => {
    console.error(`Cannot connect to MongoDB: ${err.message}`);
    process.exit(1);
  });
