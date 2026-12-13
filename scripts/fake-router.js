// Pretends to be a MikroTik, so you can test without hardware.
// Usage: npm run fake-router -- <router token from the install script>
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

const token = process.argv[2];
const base = `http://127.0.0.1:${process.env.PORT || 3000}/api/router`;
if (!token) {
  console.log('Usage: npm run fake-router -- <token>\nThe token is the last part of the /setup/ address in the router script.');
  process.exit(1);
}

const bridges = { ether1: '', ether2: 'bridge', ether3: 'bridge', ether4: 'bridge', ether5: 'bridge', wlan1: 'bridge' };
const report = () => Object.entries(bridges).map(([n, b]) => `P|${n}|${n.startsWith('wlan') ? 'wlan' : 'ether'}|${b}|${n === 'ether1' || n === 'ether2'}`)
  .concat('W|ether1', 'I|7.16 (stable)|RB951Ui (simulated)|1d2h|7').join('\n');

async function run(script) {
  if (script.includes('/api/router/report/')) await fetch(`${base}/report/${token}`, { method: 'POST', body: report() });
  const apply = script.match(/\/apply\/[a-f0-9]+\/([a-f0-9]+)/);
  if (apply) {
    console.log('Applying port setup');
    const file = await (await fetch(`${base}/apply/${token}/${apply[1]}`)).text();
    for (const name of Object.keys(bridges)) if (bridges[name].startsWith('nx-')) bridges[name] = 'bridge';
    for (const [, bridge, name] of file.matchAll(/bridge port add bridge=(nx-\w+) interface="([^"]+)"/g)) bridges[name] = bridge;
    return run(file);
  }
  for (const [, id] of script.matchAll(/\/ack\/[a-f0-9]+\/([a-f0-9]+)\/1"/g)) {
    console.log('Command done');
    await fetch(`${base}/ack/${token}/${id}/1`);
  }
}

async function poll() {
  try {
    const res = await fetch(`${base}/poll/${token}`);
    if (!res.ok) return console.log('Server refused this token');
    await run(await res.text());
  } catch (err) {
    console.log(err.message);
  }
}

console.log('Fake router running. Press Ctrl+C to stop.');
poll();
setInterval(poll, 3000);
