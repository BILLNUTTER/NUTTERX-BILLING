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
  .concat('N|AA:BB:CC:00:00:02|Brians-iPhone', `S|${noShare.raw}|${noShare.mangle}`, 'W|ether1', 'I|7.16 (stable)|RB951Ui (simulated)|1d2h|7').join('\n');

const noShare = { raw: 0, mangle: 0 }; // hotspot sharing block rules
const online = new Map(); // key -> counters, to fake traffic
const post = (path, body) => fetch(`${base}/${path}/${token}`, { method: 'POST', body });

async function run(script) {
  if (script.includes('/api/router/report/')) await post('report', `${report()}\nL|192.168.88.1/24|bridge`);
  if (script.includes('/api/router/usage/')) {
    for (const c of online.values()) { c.up += 100000 + Math.random() * 200000; c.down += 500000 + Math.random() * 2000000; }
    await post('usage', [...online].map(([key, c]) => `${key}|${Math.round(c.up)}|${Math.round(c.down)}`).join('\n'));
  }
  if (script.includes('raw remove [find comment="nutterx-noshare"]')) {
    noShare.raw = (script.match(/firewall raw add [^\n]*nutterx-noshare/g) || []).length;
    noShare.mangle = (script.match(/firewall mangle add [^\n]*nutterx-noshare/g) || []).length;
  }
  const apply = script.match(/\/apply\/[a-f0-9]+\/([a-f0-9]+)/);
  if (apply) {
    console.log('Importing a setup file');
    const file = await (await fetch(`${base}/apply/${token}/${apply[1]}`)).text();
    if (file.includes('/interface wireguard')) await post('wgkey', `${'A'.repeat(43)}=`);
    else {
      for (const name of Object.keys(bridges)) if (bridges[name].startsWith('nx-')) bridges[name] = 'bridge';
      for (const [, bridge, name] of file.matchAll(/bridge port add bridge=(nx-\w+) interface="([^"]+)"/g)) bridges[name] = bridge;
    }
    return run(file);
  }
  for (const [, name] of script.matchAll(/hotspot user add name="([^"]+)"/g)) online.set(`H|${name}`, { up: 0, down: 0 });
  for (const [, name, off] of script.matchAll(/ppp secret add name="([^"]+)"[^\n]*disabled=(\w+)/g)) {
    if (off === 'no') online.set(`E|${name}`, { up: 0, down: 0 }); else online.delete(`E|${name}`);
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
