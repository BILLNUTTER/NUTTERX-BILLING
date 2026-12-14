// What changed in each version, newest first. "all" is shown to everyone.
const RELEASES = [
  { version: '0.8', title: 'Stronger hotspot sharing block',
    all: [],
    isp: ['Traffic from shared devices is now dropped, not only limited', 'The router page shows whether the block is really on your router'],
    admin: ['ISP routers get a stronger hotspot sharing block'] },
  { version: '0.7', title: 'Packages fill the WiFi page',
    all: [],
    isp: ['Captive portal packages share the screen evenly, with no half-empty rows', 'Smaller voucher box, so more packages fit on a phone'],
    admin: ['ISP captive portals lay packages out evenly on phones'] },
  { version: '0.6', title: 'Your own sign-in link, faster pages',
    all: ['Sections open at once, using the last data while fresh data loads', 'This “What’s new” section', 'A bottom bar for quick moves on phones', 'New landing page and sign-in screens', 'Normal, easy to read font on the Honeycomb portal', 'Ready for hosting on Vercel: live graphs keep working across restarts'],
    isp: ['Your own sign-in link, shown on Overview and Settings'],
    admin: ['A sign-in link for every ISP on the ISPs page'] },
  { version: '0.5', title: 'Captive portal designs',
    all: ['One row per customer: the same device or IP is merged', 'Faster buttons and confirmation boxes inside the page', 'Shorter Help pages'],
    isp: ['Eight captive portal designs with live preview', 'Your own heading and instruction steps on the portal'],
    admin: ['ISP activity logs no longer show admin actions'] },
  { version: '0.4', title: 'Live graphs and analytics',
    all: ['Live usage graph for every user', 'A device’s new connection replaces its old one', 'Optional remote Winbox'],
    isp: ['Analytics by package, router and user', 'One upload/download field and a duration list', 'Devices per package and a hotspot sharing switch', 'My subscription page'],
    admin: ['Billing packages for what ISPs pay, with payment records'] },
  { version: '0.3', title: 'Ports and home customers',
    isp: ['Choose which router ports are Hotspot or PPPoE', 'PPPoE home clients with packages, renew and suspend', 'Router management on one page'],
    admin: ['PPPoE clients counted in ISP accounts'] },
  { version: '0.2', title: 'Dashboards and vouchers',
    all: ['Sidebar dashboards', 'Packages with price, duration and speed limits'],
    isp: ['Printable voucher codes'],
    admin: ['Open any ISP’s dashboard from the admin portal'] },
  { version: '0.1', title: 'First release',
    all: ['Link a MikroTik with one command', 'Captive portal with a free test package'],
    isp: [], admin: ['Create and manage ISP accounts'] },
];

const releaseNotes = (role) => RELEASES.slice(0, 10).map((r, i) => `<div class="card release">
  <div class="head"><h2>Version ${r.version} · ${r.title}</h2>${i ? '' : '<span class="badge on">latest</span>'}</div>
  <ul>${[...(r[role] || []), ...(r.all || [])].map((t) => `<li>${t}</li>`).join('')}</ul></div>`).join('');
