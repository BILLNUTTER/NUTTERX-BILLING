// Pretends to be a MikroTik, so you can test without hardware.
// Usage: npm run fake-router -- <router token from the install script>
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

const token = process.argv[2];
const base = `http://127.0.0.1:${process.env.PORT || 3000}/api/router`;
if (!token) {
  console.log('Usage: npm run fake-router -- <token>\nThe token is the last part of the /setup/ address in the router script.');
  process.exit(1);
}

async function poll() {
  try {
    const res = await fetch(`${base}/poll/${token}`);
    if (!res.ok) return console.log('Server refused this token');
    const script = await res.text();
    for (const [, id] of script.matchAll(/\/ack\/[a-f0-9]+\/([a-f0-9]+)\/1"/g)) {
      console.log(script.includes('ip hotspot user add') ? 'Connecting a user' : 'Removing a user');
      await fetch(`${base}/ack/${token}/${id}/1`);
    }
  } catch (err) {
    console.log(err.message);
  }
}

console.log('Fake router running. Press Ctrl+C to stop.');
poll();
setInterval(poll, 3000);
