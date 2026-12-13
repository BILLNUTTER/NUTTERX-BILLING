// NUTTERX admin dashboard views
const ADMIN_HELP = `
<div class="card"><h2>Admin guide</h2>
<p><b>ISPs:</b> create accounts, suspend them, reset passwords, or use <b>Open dashboard</b> to manage an ISP's account yourself.</p>
<p><b>Packages:</b> add a package to one ISP, or to all ISPs at once. Each ISP gets its own copy.</p>
<p><b>Suspending an ISP</b> stops its captive portal and router check-ins. Users already online stay on until their time ends.</p>
<p><b>Login details</b> for this portal are set in the <code>.env</code> file on the server. Restart after changing them.</p></div>`;

const staffViews = (call, reload) => {
  let isps = [];
  let packages = [];
  let ispNames = [];
  const find = (id) => isps.find((i) => i._id === id);
  const patch = async (id, body, message) => { await call(`/isps/${id}`, { method: 'PATCH', body }); toast(message); reload(); };
  const savePackage = (p) => {
    const extra = p ? [] : [{ name: 'isp', label: 'Add to', wide: true, options: [['all', 'All ISPs'], ...ispNames.map((i) => [i.id, i.name])] }];
    modal(p ? `Edit package (${p.ispName})` : 'New package', packageFields(p, extra), 'Save package', async (body) => {
      await call(p ? `/packages/${p._id}` : '/packages', { method: p ? 'PUT' : 'POST', body });
      toast('Package saved');
      reload();
    });
  };

  return {
    overview: {
      group: 'Main', title: 'Overview', icon: 'home', live: true,
      async render() {
        const { stats, chart: days, logs } = await call('/overview');
        return `<div class="stats">${stat('ISPs', stats.isps, `${stats.activeIsps} active`)}${stat('Routers online', `${stats.online} / ${stats.routers}`)}
          ${stat('Users online', stats.activeUsers)}${stat('Connections', stats.sessions, 'all time')}${stat('Packages', stats.packages)}</div>
          <div class="grid2">${panel('Connections, last 7 days', chart(days))}${panel('Recent activity', logTable(logs, true))}</div>`;
      },
    },
    isps: {
      group: 'Manage', title: 'ISPs', icon: 'building',
      async render() {
        ({ isps } = await call('/isps'));
        return panel('ISP accounts', table(['Business', 'Username', 'Phone', 'Routers', 'Online', 'Status', ''], isps.map((i) => [
          `<b>${esc(i.name)}</b>`, esc(i.username), esc(i.phone || '-'), i.routers, i.online,
          i.active ? badge('active', 'on') : badge('suspended', 'off'),
          actionButton('Open dashboard', 'open', { id: i._id }) + actionButton('Edit', 'edit', { id: i._id })
            + actionButton(i.active ? 'Suspend' : 'Activate', 'toggle', { id: i._id }) + actionButton('Delete', 'remove', { id: i._id }, true),
        ]), 'No ISPs yet. Create the first one.'), `<span>${searchBox}</span><button data-do="add">New ISP</button>`);
      },
      actions: {
        add: () => modal('New ISP', [
          { name: 'name', label: 'Business name', required: true, wide: true },
          { name: 'username', label: 'Username', required: true, autocomplete: 'off' },
          { name: 'password', label: 'Password', type: 'password', minlength: 6, required: true, autocomplete: 'new-password' },
          { name: 'phone', label: 'Phone' }, { name: 'email', label: 'Email', type: 'email' },
        ], 'Create ISP', async (body) => { await call('/isps', { method: 'POST', body }); toast('ISP created'); reload(); }),
        edit: ({ id }) => modal('Edit ISP', [
          { name: 'name', label: 'Business name', value: find(id).name, required: true, wide: true },
          { name: 'phone', label: 'Phone', value: find(id).phone }, { name: 'email', label: 'Email', type: 'email', value: find(id).email },
          { name: 'password', label: 'New password (leave blank to keep)', type: 'password', autocomplete: 'new-password', wide: true },
        ], 'Save', (body) => patch(id, body, 'ISP updated')),
        async open({ id }) {
          const { token } = await call(`/isps/${id}/login`, { method: 'POST' });
          sessionStorage.setItem('nx-isp-token', token);
          location.assign('/isp');
        },
        toggle: ({ id }) => patch(id, { active: !find(id).active }, 'Status changed'),
        async remove({ id }) {
          if (confirm(`Delete ${find(id).name} with all routers, packages, vouchers and records?`)) { await call(`/isps/${id}`, { method: 'DELETE' }); reload(); }
        },
      },
    },
    packages: {
      group: 'Manage', title: 'Packages', icon: 'box',
      async render() {
        const data = await call('/packages');
        ({ packages, isps: ispNames } = data);
        return panel('All packages', table(['ISP', 'Name', 'Type', 'Price', 'Duration', 'Speed', 'Status', ''], packages.map((p) => [
          esc(p.ispName), ...packageCells(p, ''), actionButton('Edit', 'edit', { id: p._id }) + actionButton('Delete', 'remove', { id: p._id }, true),
        ]), 'No packages yet.'), `<span>${searchBox}</span><button data-do="add">New package</button>`);
      },
      actions: {
        add: () => savePackage(),
        edit: ({ id }) => savePackage(packages.find((p) => p._id === id)),
        async remove({ id }) { if (confirm('Delete this package and its unused vouchers?')) { await call(`/packages/${id}`, { method: 'DELETE' }); reload(); } },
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
    help: { group: 'System', title: 'Help', icon: 'help', async render() { return ADMIN_HELP; } },
  };
};
