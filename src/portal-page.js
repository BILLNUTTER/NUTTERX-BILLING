// The captive portal is sent as one page with its styles, script and packages already inside,
// so a phone shows it at once without asking for anything else.
const fs = require('fs');
const path = require('path');

const read = (...file) => fs.readFileSync(path.join(__dirname, '..', ...file), 'utf8');
const template = read('views', 'portal.html');
const css = read('public', 'css', 'style.css') + read('public', 'css', 'portal.css');
const js = [read('public', 'js', 'themes.js'), read('public', 'js', 'common.js'), read('public', 'js', 'portal.js')].join('\n;\n');

// "<" is escaped so that names typed by an ISP cannot end the script early
const data = (offer) => (offer ? `window.OFFER = ${JSON.stringify(offer).replace(/</g, '\\u003c')};` : '');

module.exports = (offer) => template
  .replace('/*CSS*/', () => css)
  .replace('/*OFFER*/', () => data(offer))
  .replace('/*JS*/', () => js);
