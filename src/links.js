// Every ISP has its own sign-in address
const { publicUrl, baseDomain } = require('./config');

const NAME = /^[a-z0-9._-]{3,30}$/;
const NEW_NAME = /^[a-z0-9-]{3,30}$/; // also valid as a subdomain
// words that are pages or files of the system
const RESERVED = new Set(['admin', 'api', 'app', 'css', 'favicon', 'fonts', 'home', 'index', 'isp', 'js', 'portal', 'register', 'welcome', 'www']);

const ispLink = (username) => (baseDomain && /^[a-z0-9-]+$/.test(username) ? `https://${username}.${baseDomain}` : `${publicUrl}/${username}`);

// "kas" for kas.example.com when BASE_DOMAIN is example.com
function subdomain(hostname) {
  if (!baseDomain || !String(hostname).endsWith(`.${baseDomain}`)) return '';
  const label = hostname.slice(0, -baseDomain.length - 1);
  return NEW_NAME.test(label) && !RESERVED.has(label) ? label : '';
}

module.exports = { ispLink, subdomain, NAME, NEW_NAME, RESERVED };
