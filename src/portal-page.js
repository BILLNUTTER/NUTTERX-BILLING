// The captive portal is sent as one page with its styles, script and packages already inside,
// so a phone shows it at once without asking for anything else.
// Each file is named in full so that hosts such as Vercel include it in the deployment.
const fs = require('fs');
const path = require('path');

const template = fs.readFileSync(path.join(__dirname, '..', 'public', 'portal-shell.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8')
  + fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'portal.css'), 'utf8');
const js = [
  fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'themes.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'common.js'), 'utf8'),
  fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'portal.js'), 'utf8'),
].join('\n;\n');

// "<" is escaped so that names typed by an ISP cannot end the script early
const data = (offer) => (offer ? `window.OFFER = ${JSON.stringify(offer).replace(/</g, '\\u003c')};` : '');

// one pass, so nothing typed by an ISP is ever treated as a marker
module.exports = (offer) => template.replace(/\/\*(CSS|OFFER|JS)\*\//g, (_, which) => (which === 'CSS' ? css : which === 'OFFER' ? data(offer) : js));
