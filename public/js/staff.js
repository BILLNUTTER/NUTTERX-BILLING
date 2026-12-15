// NUTTERX admin dashboard views
const ADMIN_HELP = `<h2>How to</h2>
<details><summary>Add an ISP</summary><p>ISPs → <b>New ISP</b>. Give them the username, password and their sign-in link from this page.</p></details>
<details><summary>Set your prices</summary><p>Packages → New package: monthly fee, percent of hotspot sales and fee per PPPoE client. Assign one to each ISP.</p></details>
<details><summary>Record a payment</summary><p>ISPs → <b>Billing</b> → enter the amount received.</p></details>
<details><summary>Help an ISP</summary><p>ISPs → <b>Open dashboard</b>. What you do there is not shown in the ISP's activity log.</p></details>
<details><summary>Stop an ISP</summary><p>ISPs → <b>Suspend</b>. Their WiFi page stops working. Users already online finish their time.</p></details>`;

const staffViews = (call, reload) => {
  let isps = [];
  let plans = [];
  let planOptions = [];
  let clients = { pppoe: [], hotspot: [] };
  const find = (id) => isps.find((i) => i._id === id);
  const patch = async (id, body, message) => { await call(`/isps/${id}`, { method: 'PATCH', body }); toast(message); reload(); };
  const planSelect = (value) => ({ name: 'plan', label: 'Billing package', value: value || '', wide: true, options: [['', 'None'], ...planOptions.map((p) => [p.id, p.name])] });
  const savePlan = (p) => modal(p ? 'Edit billing package' : 'New billing package', [
    { name: 'name', label: 'Name', value: p?.name, required: true, maxlength: 40 },
    { name: 'currency', label: 'Currency', value: p?.currency || 'KES', required: true, maxlength: 3 },
    { name: 'monthlyFee', label: 'Monthly fee', type: 'number', value: p?.monthlyFee ?? 0, min: 0, step: 'any' },
    { name: 'hotspotPercent', label: '% of hotspot sales', type: 'number', value: p?.hotspotPercent ?? 0, min: 0, max: 100, step: 'any' },
    { name: 'pppoeFee', label: 'Fee per active PPPoE client', type: 'number', value: p?.pppoeFee ?? 0, min: 0, step: 'any', wide: true },
    { name: 'description', label: 'Description shown to the ISP', value: p?.description, maxlength: 160, wide: true },
    { name: 'isDefault', label: 'Give this to new ISPs automatically', type: 'checkbox', value: p?.isDefault, wide: true },
  ], 'Save', async (body) => { await call(p ? `/plans/${p._id}` : '/plans', { method: p ? 'PUT' : 'POST', body }); toast('Saved'); reload(); });

  return {
    overview: {
      group: 'Main', title: 'Overview', icon: 'home', live: true,
      async render() {
        const { stats, chart: days, logs } = await call('/overview');
        return `<div class="stats">${stat('ISPs', stats.isps, `${stats.activeIsps} active`)}${stat('Routers online', `${stats.online} / ${stats.routers}`)}
          ${stat('Users online', stats.activeUsers)}${stat('Connections', stats.sessions, 'all time')}${stat('Billing packages', stats.packages)}${stat('Billed this month', stats.billed)}${stat('Received this month', stats.received)}</div>
          <div class="grid2">${panel('Connections, last 7 days', chart(days))}${panel('Recent activity', logTable(logs, true))}</div>`;
      },
    },
    isps: {
      group: 'Manage', title: 'ISPs', icon: 'building',
      async render() {
        ({ isps, plans: planOptions } = await call('/isps'));
        return panel('ISP accounts', table(['Business', 'Username', 'Sign-in link', 'Billing package', 'Balance', 'Routers', 'Online', 'Status', ''], isps.map((i) => [
          `<b>${esc(i.name)}</b>`, esc(i.username), `<a href="${esc(i.link)}">${esc(i.link.replace(/^https?:\/\//, ''))}</a> ${actionButton('Copy', 'copy', { text: i.link })}`, esc(i.planName || '-'), esc(money(i.balance, i.currency)), i.routers, i.online,
          i.active ? badge('active', 'on') : badge('suspended', 'off'),
          actionButton('Open dashboard', 'open', { id: i._id }) + actionButton('Billing', 'billing', { id: i._id }) + actionButton('Edit', 'edit', { id: i._id })
            + actionButton(i.active ? 'Suspend' : 'Activate', 'toggle', { id: i._id }) + actionButton('Delete', 'remove', { id: i._id }, true),
        ]), 'No ISPs yet. Create the first one.'), `<span>${searchBox}</span><button data-do="add">New ISP</button>`);
      },
      actions: {
        add: () => modal('New ISP', [
          { name: 'name', label: 'Business name', required: true, wide: true },
          { name: 'username', label: 'Username', required: true, autocomplete: 'off' },
          { name: 'password', label: 'Password', type: 'password', minlength: 6, required: true, autocomplete: 'new-password' },
          { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email', type: 'email' }, planSelect(),
        ], 'Create ISP', async (body) => { await call('/isps', { method: 'POST', body }); toast('ISP created'); reload(); }),
        edit: ({ id }) => modal('Edit ISP', [
          { name: 'name', label: 'Business name', value: find(id).name, required: true, wide: true },
          { name: 'phone', label: 'Phone', value: find(id).phone }, { name: 'email', label: 'Email', type: 'email', value: find(id).email },
          planSelect(find(id).plan),
          { name: 'password', label: 'New password (leave blank to keep)', type: 'password', autocomplete: 'new-password', wide: true },
        ], 'Save', (body) => patch(id, body, 'ISP updated')),
        async billing({ id }) {
          const b = await call(`/isps/${id}/statement`);
          modal(`${find(id).name}: ${b.month}`, [
            { name: 'amount', label: `Record a payment (${b.currency})`, type: 'number', step: 'any', value: b.balance > 0 ? b.balance : '', required: true, wide: true, hint: `Due ${b.due} · Paid ${b.paid} · Balance ${b.balance}${b.plan ? ` · ${b.plan.name}` : ' · no billing package'}` },
            { name: 'note', label: 'Note (receipt number, method)', maxlength: 100, wide: true },
          ], 'Record payment', async (body) => { await call(`/isps/${id}/payments`, { method: 'POST', body }); toast('Payment recorded'); reload(); });
        },
        async copy({ text }) { await copy(text); toast('Copied'); },
        async open({ id }) {
          const { token } = await call(`/isps/${id}/login`, { method: 'POST' });
          const { username } = find(id);
          sessionStorage.setItem(`nx-isp-${username}-token`, token);
          location.assign(`/${username}`);
        },
        toggle: ({ id }) => patch(id, { active: !find(id).active }, 'Status changed'),
        async remove({ id }) {
          if (await ask(`Delete ${find(id).name} with all routers, packages, vouchers and records?`, 'Delete ISP', true)) { await call(`/isps/${id}`, { method: 'DELETE' }); reload(); }
        },
      },
    },
    clients: {
      group: 'Manage', title: 'Clients', icon: 'users',
      async render() {
        clients = await call('/clients');
        return panel('Hotspot customers', table(['ISP', 'Device', 'IP', 'Visits', 'Last package', 'Last seen', 'Status', ''], clients.hotspot.map((c) => [
          esc(c.ispName), `${esc(c.mac)}${c.macs.length > 1 ? ` <span class="muted">+${c.macs.length - 1}</span>` : ''}`, esc(c.ip || '-'), c.visits, esc(c.lastPackage || '-'), when(c.lastSeen),
          c.online ? badge('online', 'on') : badge('offline'), actionButton('Delete', 'removeHotspot', { isp: c.isp, mac: c.macs.join(',') }, true),
        ]), 'No hotspot customers yet.'), searchBox)
          + panel('Home clients (PPPoE)', table(['ISP', 'Name', 'Username', 'Phone', 'Expires', 'Status', ''], clients.pppoe.map((c) => [
            esc(c.ispName), esc(c.name), esc(c.username), esc(c.phone || '-'), when(c.expiresAt),
            c.suspended ? badge('suspended', 'off') : new Date(c.expiresAt) > new Date() ? badge('active', 'on') : badge('expired', 'off'),
            actionButton('Delete', 'removePppoe', { id: c.id }, true),
          ]), 'No home clients yet.'), searchBox);
      },
      actions: {
        async removeHotspot({ isp, mac }) {
          if (!(await ask('Delete this customer? They are disconnected and their history is removed.', 'Delete client', true))) return;
          await call('/customers/delete', { method: 'POST', body: { isp, mac } });
          toast('Client deleted');
          reload();
        },
        async removePppoe({ id }) {
          if (!(await ask('Delete this home client and remove the login from the router?', 'Delete client', true))) return;
          await call(`/clients/${id}`, { method: 'DELETE' });
          toast('Client deleted');
          reload();
        },
      },
    },
    packages: {
      group: 'Manage', title: 'Packages', icon: 'box',
      async render() {
        ({ plans } = await call('/plans'));
        return panel('Billing packages: what ISPs pay for this system', table(['Name', 'Monthly fee', 'Hotspot sales', 'Per PPPoE client', 'ISPs', 'New ISPs', ''], plans.map((p) => [
          `<b>${esc(p.name)}</b><br><span class="muted">${esc(p.description)}</span>`, esc(money(p.monthlyFee, p.currency)), `${p.hotspotPercent}%`,
          esc(money(p.pppoeFee, p.currency)), p.isps, p.isDefault ? badge('default', 'on') : '',
          actionButton('Edit', 'edit', { id: p._id }) + actionButton('Delete', 'remove', { id: p._id }, true),
        ]), 'No billing packages yet. Create one, then assign it to ISPs.'), '<button data-do="add">New package</button>')
          + '<div class="card muted">Amounts are worked out per calendar month. Record payments from ISPs → Billing.</div>';
      },
      actions: {
        add: () => savePlan(),
        edit: ({ id }) => savePlan(plans.find((p) => p._id === id)),
        async remove({ id }) { if (await ask('Delete this billing package?', 'Delete', true)) { await call(`/plans/${id}`, { method: 'DELETE' }); reload(); } },
      },
    },
    routers: {
      group: 'Monitor', title: 'Routers', icon: 'router', live: true,
      async render() {
        const { routers } = await call('/routers');
        return panel('All routers', table(['ISP', 'Router', 'Model', 'Billing ports', 'Status', 'Last seen'], routers.map((r) => [
          esc(r.ispName), esc(r.name), esc(r.board || '-'), esc(r.ports.map((p) => p.name).join(', ') || '-'), r.online ? badge('online', 'on') : badge('offline', 'off'), when(r.lastSeen),
        ]), 'No routers yet. ISPs add them from their dashboard.'), searchBox);
      },
    },
    sessions: {
      group: 'Monitor', title: 'Users', icon: 'wifi', live: true,
      async render() {
        const { sessions } = await call('/sessions');
        return panel('Latest connections', table(['ISP', 'Device', 'IP', 'Package', 'Status', 'Started', 'Ends', ''], sessions.map((s) => [
          esc(s.ispName), esc(s.mac), esc(s.ip), esc(s.packageName || '-'), statusBadge(s.status), when(s.startedAt), when(s.expiresAt),
          ['active', 'pending'].includes(s.status) ? actionButton('Disconnect', 'kick', { id: s._id }, true) : '',
        ]), 'Nobody has connected yet.'), searchBox);
      },
      actions: { async kick({ id }) { await call(`/sessions/${id}/disconnect`, { method: 'POST' }); reload(); } },
    },
    activity: { group: 'System', title: 'Activity', icon: 'list', async render() { return panel('Activity log', logTable((await call('/logs')).logs, true), searchBox); } },
    settings: {
      group: 'System', title: 'System', icon: 'gear',
      async render() {
        const s = await call('/system');
        const rows = [['Version', s.version], ['Server address (PUBLIC_URL)', s.publicUrl], ["This computer's addresses", s.addresses.join(', ') || 'none'],
          ['Database', s.database], ['Node.js', s.node], ['Running for', `${Math.floor(s.uptimeSeconds / 60)} minutes`], ['Free test length for new ISPs', `${s.testMinutes} minutes`]];
        return (s.warnings.length ? panel('Needs attention', s.warnings.map((w) => `<div class="check">${badge('check', 'warn')}<span>${esc(w)}</span></div>`).join('')) : '')
          + panel('System', table(['Setting', 'Value'], rows.map(([k, v]) => [esc(k), esc(v)]), ''))
          + panel('Changing settings', '<p>Settings live in the <code>.env</code> file on the server. Edit it, then restart with <code>npm start</code>.</p><p class="muted">Payment and SMS settings will appear here when those features are added.</p>');
      },
    },
    news: { group: 'System', title: 'What’s new', icon: 'star', async render() { return releaseNotes('admin'); } },
    help: { group: 'System', title: 'Help', icon: 'help', async render() { return ADMIN_HELP; } },
  };
};
