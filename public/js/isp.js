// ISP dashboard views. Each view returns HTML; "actions" handle buttons; "forms" handle inline forms.
const ISP_HELP = `
<div class="card"><h2>Getting started</h2><ol>
<li><b>Packages:</b> create what you sell. A free test package is already there.</li>
<li><b>Routers:</b> add your MikroTik and paste the command into Winbox → New Terminal. Then tick the ports for Hotspot and PPPoE.</li>
<li><b>Home clients:</b> create a PPPoE package, then add the customer under PPPoE clients.</li>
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
  let clientData;
  const routerUi = { id: undefined, editing: false, showScript: false }; // what the router page is showing

  const routerState = (r) => (!r.online ? badge(r.lastSeen ? 'offline' : 'waiting', r.lastSeen ? 'off' : 'warn') : badge('online', 'on'))
    + (r.configStatus === 'new' && r.lastSeen ? ` ${badge('needs port setup', 'warn')}` : r.configStatus === 'applying' ? ` ${badge('applying', 'warn')}` : r.configStatus === 'failed' ? ` ${badge('setup failed', 'off')}` : '');
  const commandBox = (r) => `<p class="muted">Paste into the MikroTik terminal (Winbox → New Terminal). Keep it private.</p><pre>${esc(r.command)}</pre>
    ${actionButton('Copy command', 'copy', { text: r.command })}`;

  async function routerList() {
    const { routers } = await call('/routers');
    const cards = routers.map((r) => `<div class="card"><div class="head"><h2>${esc(r.name)} ${routerState(r)}</h2>
      <a class="btn" href="#/routers/${r.id}">${r.configStatus === 'new' ? 'Set up' : 'Manage'}</a></div>
      <p class="muted">${esc(r.info?.board || 'Model not known yet')} · Billing ports: ${esc(r.ports.map((p) => p.name).join(', ') || 'none')} · Last seen: ${when(r.lastSeen)}</p></div>`).join('');
    return `<div class="head"><p class="muted">Link each MikroTik once, then choose its ports here.</p><button data-do="add">Add router</button></div>
      ${cards || '<div class="card empty">No routers yet. Add your first one.</div>'}`;
  }

  function portForm(view, r) {
    view.live = false; // do not redraw while ports are being ticked
    const chosen = new Map(r.ports.map((p) => [p.name, p]));
    const rows = r.interfaces.map((i) => {
      const port = chosen.get(i.name) || {};
      const box = (use, label) => `<input type="checkbox" data-use="${use}" aria-label="${label} on ${esc(i.name)}" ${port[use] ? 'checked' : ''} ${i.wan ? 'disabled' : ''}>`;
      return `<tr data-port="${esc(i.name)}"><td><b>${esc(i.name)}</b></td><td>${i.type === 'ether' ? 'Cable port' : 'Wireless'}</td>
        <td>${i.wan ? badge('internet (WAN)', 'warn') : i.running ? badge('in use', 'on') : badge('nothing connected')}</td>
        <td>${box('hotspot', 'Hotspot')}</td><td>${box('pppoe', 'PPPoE')}</td></tr>`;
    }).join('');
    return `<form class="card" data-form="ports" data-id="${r.id}"><h2>Choose your billing ports</h2>
      <p class="muted"><b>Hotspot</b>: devices see the captive portal. <b>PPPoE</b>: home customers sign in with a username and password. A port with neither tick keeps open internet.</p>
      <div class="table"><table><thead><tr><th>Port</th><th>Type</th><th>Cable / link</th><th>Hotspot</th><th>PPPoE</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted">Leave the port you manage the router through unticked. The port with the billing server is never moved.</p>
      <button>Save and apply</button> ${r.configStatus === 'new' ? '' : '<button type="button" class="ghost" data-do="cancel">Cancel</button>'}</form>`;
  }

  async function routerPage(view, id) {
    const { router: r, users, clients } = await call(`/routers/${id}`);
    const header = `<div class="head"><h2><a href="#/routers">← Routers</a> / ${esc(r.name)} ${routerState(r)}</h2></div>`;
    if (!r.lastSeen) return `${header}<div class="card"><h2>Link this router</h2>${commandBox(r)}
      <p class="muted"><span class="badge warn">waiting</span> This page moves to port setup as soon as the router connects.</p></div>${actionButton('Delete router', 'remove', { id }, true)}`;
    if (!r.interfaces.length) return `${header}<div class="card center"><div class="spin"></div><p>Reading the router's ports…</p>
      <p class="muted">If this stays for more than a minute, check that the router is online.</p></div>`;
    if (routerUi.editing || r.configStatus === 'new') return header + portForm(view, r);

    const chosen = new Map(r.ports.map((p) => [p.name, p]));
    const portRows = r.interfaces.map((i) => {
      const p = chosen.get(i.name);
      const applied = !p || (p.hotspot ? i.bridge === 'nx-hotspot' : i.bridge === 'nx-pppoe');
      const use = [p?.hotspot && 'Hotspot', p?.pppoe && 'PPPoE'].filter(Boolean).join(' + ');
      return [`<b>${esc(i.name)}</b>`, i.wan ? badge('WAN', 'warn') : p ? badge(use, 'on') : badge('open internet'),
        i.running ? badge('in use', 'on') : badge('nothing connected'),
        applied || r.configStatus === 'applying' ? '' : badge('not applied', 'warn')];
    });
    return `${header}
      ${r.configStatus === 'applying' ? '<div class="card"><span class="badge warn">applying</span> Sending your port choices to the router. This takes up to a minute.</div>' : ''}
      ${r.configStatus === 'failed' ? '<div class="card"><span class="badge off">setup failed</span> The router reported an error. Check <code>/log print</code> on the router, then change the ports or re-provision.</div>' : ''}
      <div class="stats">${stat('Hotspot users online', users)}${stat('PPPoE clients', clients, `${r.pppOnline.length} online`)}
      ${stat('CPU load', r.info?.cpu ? `${r.info.cpu}%` : '-')}${stat('Uptime', r.info?.uptime || '-')}</div>
      ${panel('Ports', table(['Port', 'Used for', 'Cable / link', ''], portRows, 'No ports reported.'), `<button data-do="ports">Change ports</button>`)}
      ${panel('Router', `<p class="muted">Model: ${esc(r.info?.board || '-')} · RouterOS: ${esc(r.info?.version || '-')} · Last seen: ${when(r.lastSeen)}</p>
        <a class="btn ghost" href="${esc(r.portalPath)}" target="_blank" rel="noopener">Preview captive portal</a>
        ${actionButton(routerUi.showScript ? 'Hide script' : 'Re-provision', 'script')} ${actionButton('Delete router', 'remove', { id }, true)}
        ${routerUi.showScript ? `<div style="margin-top:14px">${commandBox(r)}<p class="muted">Use this after resetting the router. Then use <b>Change ports → Save and apply</b>.</p></div>` : ''}`)}`;
  }

  function clientForm(c) {
    const { packages: plans, routers } = clientData;
    if (!c && !plans.length) return toast('Create a PPPoE package first (Packages → New package)', true);
    if (!c && !routers.length) return toast('Add a router first', true);
    const local = (d) => new Date(new Date(d) - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    modal(c ? `Edit ${c.name}` : 'New PPPoE client', [
      { name: 'name', label: 'Customer name', value: c?.name, required: true, wide: true },
      { name: 'phone', label: 'Phone', value: c?.phone }, { name: 'location', label: 'Location / house', value: c?.location },
      ...(c ? [] : [{ name: 'username', label: 'PPPoE username', required: true, autocomplete: 'off' }]),
      { name: 'password', label: 'PPPoE password', value: c?.password, required: true, autocomplete: 'off' },
      { name: 'package', label: 'Package', value: c?.package, options: plans.map((p) => [p.id, `${p.name} (${money(p.price, me().currency)})`]) },
      ...(c ? [{ name: 'expiresAt', label: 'Expires', type: 'datetime-local', value: local(c.expiresAt) }]
        : [{ name: 'router', label: 'Router', options: routers.map((r) => [r.id, r.name]) }]),
    ], 'Save client', async (body) => {
      if (body.expiresAt) body.expiresAt = new Date(body.expiresAt).toISOString();
      await call(c ? `/clients/${c._id}` : '/clients', { method: c ? 'PUT' : 'POST', body });
      toast('Client saved');
      reload();
    });
  }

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
          ${stat('Customers', stats.customers, 'devices seen')}${stat('PPPoE clients', stats.clients)}${stat('Connections', stats.total, 'all time')}${stat('Unused vouchers', stats.vouchers)}</div>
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
      async render(id) {
        this.live = true;
        if (id !== routerUi.id) Object.assign(routerUi, { id, editing: false, showScript: false });
        return id ? routerPage(this, id) : routerList();
      },
      actions: {
        add: () => modal('Add router', [{ name: 'name', label: 'Router name', required: true, maxlength: 40, wide: true }], 'Add router',
          async (body) => { const { id } = await call('/routers', { method: 'POST', body }); location.hash = `#/routers/${id}`; }),
        async copy({ text }) { await copy(text); toast('Command copied'); },
        ports() { routerUi.editing = true; reload(); },
        cancel() { routerUi.editing = false; reload(); },
        script() { routerUi.showScript = !routerUi.showScript; reload(); },
        async remove({ id }) {
          if (!confirm('Delete this router and its connection history?')) return;
          await call(`/routers/${id}`, { method: 'DELETE' });
          location.hash = '#/routers';
        },
      },
      forms: {
        async ports(body, form) {
          const ports = [...form.querySelectorAll('[data-port]')].map((row) => ({
            name: row.dataset.port, hotspot: $('[data-use=hotspot]', row).checked, pppoe: $('[data-use=pppoe]', row).checked,
          }));
          if (!confirm('Apply these ports now? Devices on the changed ports will disconnect for a moment.')) return;
          await call(`/routers/${form.dataset.id}/ports`, { method: 'PUT', body: { ports } });
          routerUi.editing = false;
          toast('Sending to the router…');
          reload();
        },
      },
    },
    clients: {
      group: 'Network', title: 'PPPoE clients', icon: 'users', live: true,
      async render() {
        const data = await call('/clients');
        clientData = data;
        const state = (c) => (c.suspended ? badge('suspended', 'off') : c.expired ? badge('expired', 'off') : badge('active', 'on'));
        const link = (c) => (c.sync === 'ok' ? (c.online ? badge('online', 'on') : badge('offline')) : c.sync === 'failed' ? badge('router error', 'off') : badge('sending', 'warn'));
        return panel('Home clients (PPPoE)', table(['Customer', 'Username', 'Package', 'Router', 'Account', 'Connection', 'Expires', ''], data.clients.map((c) => [
          `<b>${esc(c.name)}</b><br><span class="muted">${esc([c.phone, c.location].filter(Boolean).join(' · '))}</span>`,
          esc(c.username), esc(c.packageName), esc(c.routerName), state(c), link(c), when(c.expiresAt),
          actionButton('Renew', 'renew', { id: c._id }) + actionButton('Edit', 'edit', { id: c._id })
            + actionButton(c.suspended ? 'Resume' : 'Suspend', 'suspend', { id: c._id, value: !c.suspended })
            + actionButton('Delete', 'remove', { id: c._id }, true),
        ]), 'No home clients yet.'), `<span>${searchBox}</span><button data-do="add">New client</button>`)
          + '<div class="card muted">The customer\'s home router dials PPPoE with this username and password, through a port you ticked for PPPoE.</div>';
      },
      actions: {
        add: () => clientForm(),
        edit: ({ id }) => clientForm(clientData.clients.find((c) => c._id === id)),
        async renew({ id }) {
          const c = clientData.clients.find((x) => x._id === id);
          if (!confirm(`Renew ${c.name} for one more period of ${c.packageName}?`)) return;
          await call(`/clients/${id}/renew`, { method: 'POST' });
          toast('Renewed');
          reload();
        },
        async suspend({ id, value }) { await call(`/clients/${id}/suspend`, { method: 'POST', body: { suspended: value === 'true' } }); reload(); },
        async remove({ id }) { if (confirm('Delete this client and remove the login from the router?')) { await call(`/clients/${id}`, { method: 'DELETE' }); reload(); } },
      },
    },
    packages: {
      group: 'Sales', title: 'Packages', icon: 'box',
      async render() {
        ({ packages } = await call('/packages'));
        return panel('Packages', table(['Name', 'Type', 'Price', 'Duration', 'Speed', 'Status', ''],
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
