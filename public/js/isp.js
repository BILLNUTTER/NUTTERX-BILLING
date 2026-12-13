// ISP dashboard views. Each view returns HTML; "actions" handle buttons; "forms" handle inline forms.
const ISP_HELP = `
<div class="card"><h2>Getting started</h2><ol>
<li><b>Packages:</b> create what you sell. A free test package is already there.</li>
<li><b>Routers:</b> add your MikroTik and paste the command into Winbox → New Terminal.</li>
<li><b>Captive portal:</b> choose your colour, welcome message and support phone (in Settings).</li>
<li><b>Vouchers:</b> generate codes for paid packages and hand them to customers who pay cash.</li></ol></div>
<div class="card"><h2>Router problems</h2>
<p><b>"Host is unreachable" or timeout:</b> the router cannot reach the billing server. Check the server address and its firewall.</p>
<p><b>Router stays offline:</b> run <code>/system script run nutterx-poll</code> and check <code>/log print</code>.</p>
<p><b>Speed limit not applied:</b> run <code>/ip firewall filter print where action=fasttrack-connection</code>. The FastTrack rule must be disabled. Reconnect the phone after changing a package.</p>
<p><b>Restore the router's own login page:</b> <code>/ip hotspot profile reset-html-directory</code></p></div>
<div class="card"><h2>Good to know</h2>
<p>Changing a package affects new connections only.</p><p>Free packages connect at once. Paid packages need a voucher until online payment is added.</p>
<p>Before changing a router, back it up: <code>/export file=before-nutterx</code></p></div>`;

const ispViews = (call, me, reload) => {
  const cur = () => me().currency;
  const savePackage = (p) => modal(p ? 'Edit package' : 'New package', packageFields(p), 'Save package', async (body) => {
    await call(p ? `/packages/${p._id}` : '/packages', { method: p ? 'PUT' : 'POST', body });
    toast('Package saved');
    reload();
  });
  const sessionRows = (sessions) => sessions.map((s) => [
    esc(s.mac), esc(s.ip), esc(s.packageName || '-'), esc(s.routerName), statusBadge(s.status), when(s.startedAt), when(s.expiresAt),
    ['active', 'pending'].includes(s.status) ? actionButton('Disconnect', 'kick', { id: s._id }, true) : '',
  ]);
  const sessionHead = ['Device', 'IP', 'Package', 'Router', 'Status', 'Started', 'Ends', ''];
  const kick = async ({ id }) => { await call(`/sessions/${id}/disconnect`, { method: 'POST' }); reload(); };
  const block = async (mac, on) => { await call('/customers/block', { method: 'POST', body: { mac, block: on } }); toast(on ? 'Device blocked' : 'Device unblocked'); reload(); };

  let packages = [];
  let voucherPackages = [];

  return {
    overview: {
      group: 'Main', title: 'Overview', icon: 'home', live: true,
      async render() {
        const { stats, chart: days, recent } = await call('/overview');
        const steps = [
          [stats.routers > 0, 'Add a MikroTik router', '#/routers'], [stats.online > 0, 'Get the router online', '#/routers'],
          [stats.packages > 0, 'Have a package on the portal', '#/packages'], [stats.total > 0, 'Connect your first device', '#/help'],
        ];
        return `<div class="stats">${stat('Users online', stats.active)}${stat('Routers online', `${stats.online} / ${stats.routers}`)}
          ${stat('Customers', stats.customers, 'devices seen')}${stat('Connections', stats.total, 'all time')}${stat('Unused vouchers', stats.vouchers)}</div>
          <div class="grid2">${panel('Connections, last 7 days', chart(days))}
          ${panel('Setup checklist', steps.map(([done, text, link]) => `<div class="check">${done ? badge('done', 'on') : badge('to do', 'warn')}<a href="${link}">${text}</a></div>`).join(''))}</div>
          ${panel('Latest connections', table(sessionHead, sessionRows(recent), 'Nobody has connected yet.'))}`;
      },
      actions: { kick },
    },
    active: {
      group: 'Network', title: 'Users', icon: 'wifi', live: true,
      async render() {
        const { sessions } = await call('/sessions');
        const online = sessions.filter((s) => ['active', 'pending'].includes(s.status));
        return panel(`Online now (${online.length})`, table(sessionHead, sessionRows(online), 'Nobody is online.'))
          + panel('History', table(sessionHead, sessionRows(sessions.filter((s) => !online.includes(s))), 'No past connections.'), searchBox);
      },
      actions: { kick },
    },
    routers: {
      group: 'Network', title: 'Routers', icon: 'router', live: true,
      async render() {
        const { routers } = await call('/routers');
        const cards = routers.map((r) => `<div class="card"><div class="head"><h2>${esc(r.name)} ${r.online ? badge('online', 'on') : badge('offline', 'off')}</h2>
          <span>${actionButton('Delete', 'remove', { id: r.id }, true)}</span></div>
          <p class="muted">${r.hotspotPort ? `Hotspot port: ${esc(r.hotspotPort)}` : 'Uses the existing hotspot'} · Last seen: ${when(r.lastSeen)}</p>
          <p class="muted">Paste into the MikroTik terminal (Winbox → New Terminal). Keep it private.</p><pre>${esc(r.command)}</pre>
          ${actionButton('Copy command', 'copy', { text: r.command })} <a href="${esc(r.portalPath)}" target="_blank" rel="noopener">Preview captive portal</a></div>`).join('');
        return `<div class="head"><p class="muted">Link each MikroTik once. It checks in every few seconds.</p><button data-do="add">Add router</button></div>
          ${cards || '<div class="card empty">No routers yet. Add your first one.</div>'}`;
      },
      actions: {
        add: () => modal('Add router', [
          { name: 'name', label: 'Router name', required: true, maxlength: 40, wide: true },
          { name: 'hotspotPort', label: 'Hotspot port', value: 'wlan1', wide: true, hint: 'Leave blank if the router already has a hotspot. Never choose the port you manage the router through.' },
        ], 'Add router', async (body) => { await call('/routers', { method: 'POST', body }); reload(); }),
        async copy({ text }) { await copy(text); toast('Command copied'); },
        async remove({ id }) { if (confirm('Delete this router and its connection history?')) { await call(`/routers/${id}`, { method: 'DELETE' }); reload(); } },
      },
    },
    packages: {
      group: 'Sales', title: 'Packages', icon: 'box',
      async render() {
        ({ packages } = await call('/packages'));
        return panel('Packages', table(['Name', 'Price', 'Duration', 'Speed', 'Portal', ''],
          packages.map((p) => [...packageCells(p, cur()), actionButton('Edit', 'edit', { id: p._id }) + actionButton('Delete', 'remove', { id: p._id }, true)]),
          'No packages yet.'), '<button data-do="add">New package</button>');
      },
      actions: {
        add: () => savePackage(),
        edit: ({ id }) => savePackage(packages.find((p) => p._id === id)),
        async remove({ id }) { if (confirm('Delete this package and its unused vouchers?')) { await call(`/packages/${id}`, { method: 'DELETE' }); reload(); } },
      },
    },
    vouchers: {
      group: 'Sales', title: 'Vouchers', icon: 'ticket',
      async render() {
        const data = await call('/vouchers');
        voucherPackages = data.packages;
        const unused = data.vouchers.filter((v) => v.status === 'unused');
        return panel(`Unused codes (${unused.length})`, unused.length
          ? `<div class="tickets">${unused.map((v) => `<div class="ticket"><span class="muted">${esc(me().name)}</span><b>${esc(v.code)}</b><span class="muted">${esc(v.packageName)}</span>
              <div class="no-print">${actionButton('Delete', 'remove', { id: v._id }, true)}</div></div>`).join('')}</div>`
          : '<div class="empty">No unused vouchers.</div>',
        '<span class="no-print"><button class="ghost" data-do="print">Print</button> <button data-do="add">Generate vouchers</button></span>')
          + `<div class="no-print">${panel('Used codes', table(['Code', 'Package', 'Device', 'Used'],
            data.vouchers.filter((v) => v.status === 'used').map((v) => [esc(v.code), esc(v.packageName), esc(v.mac), when(v.usedAt)]), 'No voucher has been used yet.'), searchBox)}</div>`;
      },
      actions: {
        add: () => (voucherPackages.length ? modal('Generate vouchers', [
          { name: 'package', label: 'Package', options: voucherPackages.map((p) => [p.id, p.name]), wide: true },
          { name: 'count', label: 'How many (1-200)', type: 'number', value: 10, min: 1, max: 200, wide: true },
        ], 'Generate', async (body) => { await call('/vouchers', { method: 'POST', body: { ...body, count: Number(body.count) } }); reload(); }) : toast('Create a package first', true)),
        print: () => window.print(),
        async remove({ id }) { await call(`/vouchers/${id}`, { method: 'DELETE' }); reload(); },
      },
    },
    customers: {
      group: 'Sales', title: 'Customers', icon: 'users',
      async render() {
        const { customers } = await call('/customers');
        return panel('Customers (by device)', table(['Device', 'Visits', 'Last package', 'First seen', 'Last seen', 'Status', ''], customers.map((c) => [
          esc(c.mac), c.visits, esc(c.lastPackage || '-'), when(c.firstSeen), when(c.lastSeen),
          c.blocked ? badge('blocked', 'off') : c.online ? badge('online', 'on') : badge('offline'),
          c.blocked ? actionButton('Unblock', 'unblock', { mac: c.mac }) : actionButton('Block', 'block', { mac: c.mac }, true),
        ]), 'No customers yet.'), `<span>${searchBox}</span><button class="ghost" data-do="blockMac">Block a device</button>`);
      },
      actions: {
        block: ({ mac }) => confirm(`Block ${mac}?`) && block(mac, true),
        unblock: ({ mac }) => block(mac, false),
        blockMac: () => modal('Block a device', [{ name: 'mac', label: 'MAC address', placeholder: 'AA:BB:CC:11:22:33', required: true, wide: true }], 'Block', ({ mac }) => block(mac, true)),
      },
    },
    portal: {
      group: 'Account', title: 'Captive portal', icon: 'screen',
      async render() {
        const { portal, phone } = me();
        const { routers } = await call('/routers');
        return `<form class="card" data-form="portal"><h2>Portal design</h2><div class="fields">
          ${field({ name: 'welcome', label: 'Welcome message', value: portal.welcome, maxlength: 160, wide: true })}
          ${field({ name: 'color', label: 'Brand colour', type: 'color', value: portal.color })}
          ${field({ name: 'showVoucher', label: 'Show the voucher box', type: 'checkbox', value: portal.showVoucher })}</div>
          <button>Save design</button></form>
          ${panel('Preview', `<p class="muted">Support phone shown to customers: ${esc(phone || 'not set')} (change it in Settings).</p>
            ${routers.length ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(routers[0].portalPath)}">Open captive portal preview</a>` : 'Add a router to preview the portal.'}`)}`;
      },
      forms: { async portal(body) { await call('/portal', { method: 'PUT', body }); toast('Portal updated'); reload(true); } },
    },
    settings: {
      group: 'Account', title: 'Settings', icon: 'gear',
      async render() {
        const m = me();
        return `<div class="grid2"><form class="card" data-form="profile"><h2>Business profile</h2>
          ${field({ name: 'name', label: 'Business name', value: m.name, required: true, maxlength: 60 })}
          ${field({ name: 'phone', label: 'Support phone', value: m.phone, maxlength: 30 })}
          ${field({ name: 'email', label: 'Email', type: 'email', value: m.email, maxlength: 80 })}
          ${field({ name: 'currency', label: 'Currency', value: m.currency, maxlength: 3, required: true })}<button>Save profile</button></form>
          <form class="card" data-form="password"><h2>Password</h2><p class="muted">Username: <b>${esc(m.username)}</b></p>
          ${m.asAdmin ? '<p>Reset this password from the admin ISPs page.</p>' : `${field({ name: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' })}
          ${field({ name: 'next', label: 'New password', type: 'password', minlength: 6, required: true, autocomplete: 'new-password' })}<button>Change password</button>`}</form></div>`;
      },
      forms: {
        async profile(body) { await call('/profile', { method: 'PUT', body }); toast('Profile saved'); reload(true); },
        async password(body, form) { await call('/password', { method: 'PUT', body }); form.reset(); toast('Password changed'); },
      },
    },
    activity: { group: 'Account', title: 'Activity', icon: 'list', async render() { return panel('Activity log', logTable((await call('/logs')).logs), searchBox); } },
    help: { group: 'Account', title: 'Help', icon: 'help', async render() { return ISP_HELP; } },
  };
};
