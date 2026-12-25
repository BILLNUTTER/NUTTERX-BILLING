// ISP dashboard views. Each view returns HTML; "actions" handle buttons; "forms" handle inline forms.
const topic = (title, body) => `<details><summary>${title}</summary>${body}</details>`;
const ISP_HELP = `<h2>How to</h2>
${topic('Connect my router', '<p>Routers → <b>Add router</b>. Copy the command and paste it in Winbox → New Terminal. Port choices appear when the router connects.</p>')}
${topic('Choose ports', '<p>Tick <b>Hotspot</b> for WiFi customers and <b>PPPoE</b> for home cables. Ports you leave unticked have normal internet. Do not tick the port you manage the router from.</p>')}
${topic('Create a package', '<p>Packages → pick Hotspot or PPPoE → New package. Price 0 means free. Speed is upload/download, for example 3M/5M.</p>')}
${topic('Sell to a WiFi customer', '<p>Vouchers → Generate → Print. Give the customer a code when they pay. They enter it on the WiFi page.</p>')}
${topic('Add a home customer', '<p>Clients → PPPoE tab → New PPPoE client. Type the same username and password into their home router. Press <b>Renew</b> when they pay.</p>')}
${topic('Change how the WiFi page looks', '<p>Captive portal → tap a design to preview it → <b>Use this design</b>.</p>')}
<h2 style="margin-top:22px">Something is wrong</h2>
${topic('Router shows offline', '<p>Check the router has power and internet. It comes back online by itself.</p>')}
${topic('Customer paid but has no internet', '<p>Ask them to rejoin the WiFi and press <b>No internet? Reconnect</b>. Check the voucher under Vouchers → Used codes.</p>')}
${topic('Speed limit not working', '<p>Limits apply to new connections. Disconnect the client under Active clients and let them connect again.</p>')}
${topic('A port shows "not applied"', '<p>That port has the billing computer or the internet cable on it. Choose a different port.</p>')}`;

let onPortalReady;
addEventListener('message', (e) => { if (e.origin === location.origin && e.data === 'portal-ready') onPortalReady?.(); });

const ispViews = (call, me, reload, repaint) => {
  const cur = () => me().currency;
  let tab = 'hotspot';
  const savePackage = (p) => packageForm(p, tab, async (body) => {
    await call(p ? `/packages/${p._id}` : '/packages', { method: p ? 'PUT' : 'POST', body });
    toast('Package saved');
    reload();
  });
  const linkCard = () => `<div class="card signin"><div><span class="muted">Your sign-in link</span><a href="${esc(me().link)}">${esc(me().link)}</a></div>
    ${actionButton('Copy link', 'copy', { text: me().link })}</div>`;
  const copyLink = async ({ text }) => { await copy(text); toast('Copied'); };
  const userLink = (kind, id, text) => `<a href="#/user/${kind}/${id}">${esc(text)}</a>`;
  // Edit a user: package and expiry. Adding time is a quick way to set the expiry.
  let hotspotPackages = [];
  let profileUser = null;
  let profileFields = {};
  function editForm({ title, path, method = 'PUT', ends, packages: list, current, extra = [] }) {
    const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const from = () => Math.max(Date.now(), new Date(ends || 0).getTime());
    modal(title, [
      ...extra,
      ...(list ? [{ name: 'package', label: 'Package', value: current, wide: true, options: list.map((p) => [p.id, p.name]) }] : []),
      { name: 'add', label: 'Add time', value: '', wide: true, options: [['', 'No change'], ['60', '1 hour'], ['180', '3 hours'], ['360', '6 hours'], ['1440', '1 day'], ['4320', '3 days'], ['10080', '1 week'], ['43200', '30 days']] },
      { name: 'expiresAt', label: 'Expires', type: 'datetime-local', value: ends ? local(new Date(ends).getTime()) : '', wide: true, hint: 'Pick the date yourself, or add time above' },
    ], 'Save changes', async (body) => {
      const { add, ...rest } = body;
      await call(path, { method, body: { ...rest, expiresAt: rest.expiresAt ? new Date(rest.expiresAt).toISOString() : '' } });
      toast('Saved');
      reload();
    }, (form) => {
      form.elements.add.addEventListener('change', () => {
        if (form.elements.add.value) form.elements.expiresAt.value = local(from() + form.elements.add.value * 60000);
      });
    });
  }
  const editSession = ({ id, ends, pkg }) => editForm({ title: 'Edit user', path: `/sessions/${id}`, ends, packages: hotspotPackages, current: pkg });
  const suspendUser = async ({ mac, on }) => {
    await call('/customers/block', { method: 'POST', body: { mac, block: on === 'true' } });
    toast(on === 'true' ? 'User suspended' : 'User resumed');
    reload();
  };
  const removeUser = async ({ mac }) => {
    if (!(await ask('Delete this user? They are disconnected and their history is removed.', 'Delete user', true))) return;
    await call('/customers/delete', { method: 'POST', body: { mac } });
    toast('User deleted');
    if (where().startsWith('/user/')) nav('/clients'); else reload();
  };
  const clientSuspend = async ({ id, value }) => { await call(`/clients/${id}/suspend`, { method: 'POST', body: { suspended: value === 'true' } }); reload(); };
  const clientRemove = async ({ id }) => {
    if (!(await ask('Delete this home client and remove the login from the router?', 'Delete client', true))) return;
    await call(`/clients/${id}`, { method: 'DELETE' });
    toast('Client deleted');
    if (where().startsWith('/user/')) nav('/clients'); else reload();
  };
  // one handler for the Suspend button of a hotspot device (mac) or a home client (id)
  const suspendAny = (d) => (d.mac ? suspendUser(d) : clientSuspend(d));
  let clientTab = 'hotspot';
  const sessionRows = (sessions) => sessions.map((s) => [
    userLink('hotspot', s._id, s.person || s.mac), esc(s.ip), esc(s.packageName || '-'), esc(s.routerName), statusBadge(s.status === 'active' && s.online === false ? 'offline' : s.status), when(s.expiresAt),
    actionButton('Edit', 'edit', { id: s._id, ends: s.expiresAt || '', pkg: s.package || '' })
      + actionButton(s.blocked ? 'Resume' : 'Suspend', 'suspend', { mac: s.mac, on: !s.blocked })
      + actionButton('Delete', 'removeUser', { mac: s.mac }, true),
  ]);
  const sessionHead = ['Client', 'IP', 'Package', 'Router', 'Status', 'Ends', ''];
  const kick = async ({ id }) => { await call(`/sessions/${id}/disconnect`, { method: 'POST' }); toast('Disconnected'); await reload(); };
  const block = async (mac, on) => { await call('/customers/block', { method: 'POST', body: { mac, block: on } }); toast(on ? 'Device blocked' : 'Device unblocked'); reload(); };

  let packages = [];
  let voucherPackages = [];
  let clientData;
  let hotspotClients = [];
  const ui = new Map(); // per router: showing the script
  const uiOf = (id) => { if (!ui.has(id)) ui.set(id, { showScript: false }); return ui.get(id); };
  let days = 7;
  let aRange = 'today'; let aKind = 'all'; let aBucket = 'auto'; let aFrom = ''; let aTo = '';
  let routerData = [];
  let design = {};
  // send the choices to the preview frame
  const sendPreview = () => {
    const frame = $('.preview iframe');
    const form = $('[data-form=portal]');
    if (!frame || !form) return;
    const { name, phone, currency } = me();
    const shown = (packages || []).filter((p) => p.active && p.type !== 'pppoe').sort((a, b) => a.price - b.price).map((p) => ({ ...p, id: p._id }));
    frame.contentWindow.postMessage({ isp: name, phone, currency, portal: { ...formData(form), theme: design.theme }, packages: shown }, location.origin);
  };
  onPortalReady = sendPreview;
  let routerFilter = '';

  const routerState = (r) => (!r.online ? badge(r.lastSeen ? 'offline' : 'waiting', r.lastSeen ? 'off' : 'warn') : badge('online', 'on'))
    + (r.configStatus === 'new' && r.lastSeen ? ` ${badge('needs port setup', 'warn')}` : r.configStatus === 'applying' ? ` ${badge('applying', 'warn')}` : r.configStatus === 'failed' ? ` ${badge('setup failed', 'off')}` : '');
  const commandBox = (r) => `<p class="muted">Paste into the MikroTik terminal (Winbox → New Terminal). Keep it private.</p><pre>${esc(r.command)}</pre>
    ${actionButton('Copy command', 'copy', { text: r.command })}`;

  function portForm(r) {
    const chosen = new Map(r.ports.map((p) => [p.name, p]));
    const rows = r.interfaces.map((i) => {
      const port = chosen.get(i.name) || {};
      const box = (use, label, disabled) => `<input type="checkbox" data-use="${use}" aria-label="${label} on ${esc(i.name)}" ${port[use] ? 'checked' : ''} ${disabled ? 'disabled' : ''}>`;
      return `<tr data-port="${esc(i.name)}"><td><b>${esc(i.name)}</b></td><td>${i.type === 'ether' ? 'Cable port' : 'Wireless'}</td>
        <td>${i.wan ? badge('internet (WAN)', 'warn') : i.running ? badge('in use', 'on') : badge('nothing connected')}</td>
        <td>${box('hotspot', 'Hotspot', i.wan)}</td><td>${box('pppoe', 'PPPoE', i.wan || i.type !== 'ether')}</td></tr>`;
    }).join('');
    return `<form data-form="ports" data-id="${r.id}">
      <p class="muted"><b>Hotspot</b>: devices see the captive portal. <b>PPPoE</b>: home customers sign in (cable ports only). A port with neither tick keeps open internet.</p>
      <div class="table"><table><thead><tr><th>Port</th><th>Type</th><th>Cable / link</th><th>Hotspot</th><th>PPPoE</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted">Leave the port you manage the router through unticked. The port with the billing server is never moved.</p>
      <button>Save and apply</button></form>`;
  }

  function remoteBox(r) {
    const local = r.lanIps.length ? `On the router's own network: <code>${esc(r.lanIps[0])}</code>` : '';
    let away;
    if (r.remote.address) away = `From anywhere: <code>${esc(r.remote.address)}</code> ${actionButton('Copy', 'copy', { text: r.remote.address })}
      ${r.remote.ready ? '' : `${badge('setting up', 'warn')} <span class="muted">waiting for the router</span>`}`;
    else if (r.remote.available) away = actionButton('Enable remote Winbox', 'remote', { id: r.id });
    else away = '<span class="muted">Remote Winbox is not set up on this system yet. Ask NUTTERX.</span>';
    return `<p>${away}</p><p class="muted">${local} · Sign in with your router's own username and password. Use a strong password.</p>`;
  }

  // Routers page: only how the router is doing
  function routerCard(r) {
    const body = !r.lastSeen
      ? `${commandBox(r)}<p class="muted">${badge('waiting', 'warn')} Paste the script on the router. You are taken to the router settings as soon as it connects.</p>`
      : `${r.configStatus === 'applying' ? `<p>${badge('applying', 'warn')} Sending your settings to the router. This takes up to a minute.</p>` : ''}
        ${r.configStatus === 'failed' ? `<p>${badge('setup failed', 'off')} Check <code>/log print</code> on the router, then open the router settings and save again.</p>` : ''}
        <div class="stats">${stat('Hotspot users online', r.users)}${stat('PPPoE clients', r.clients, `${r.pppOnline.length} online`)}
          ${stat('CPU load', r.online && r.info?.cpu ? `${r.info.cpu}%` : '-')}${r.online ? statLive('Uptime', r.info?.bootAt) : stat('Uptime', '-')}</div>`;
    return `<div class="card" data-router="${r.id}"><div class="head"><h2>${esc(r.name)} ${routerState(r)}</h2>
      <span><a class="btn ghost" href="#/routersettings/${r.id}">Change router settings</a></span></div>
      <p class="muted">${esc(r.info?.board || 'Model not known yet')}${r.info?.version ? ` · RouterOS ${esc(r.info.version)}` : ''} · Last seen: ${when(r.lastSeen)}</p>${body}
      ${r.lastSeen ? `<hr>${actionButton('Router analytics', 'analytics', { id: r.id })}` : ''}</div>`;
  }

  // Router settings page: ports, sharing, remote access, linking script, delete
  let settingsId = '';
  function settingsPage(r) {
    const state = uiOf(r.id);
    let ports;
    if (!r.lastSeen) ports = `<p class="muted">The router has not connected yet. Paste this script on it. The port settings appear here as soon as it connects.</p>${commandBox(r)}`;
    else if (!r.interfaces.length) ports = '<div class="center"><div class="spin"></div><p>Reading the router\'s ports…</p></div>';
    else ports = `${r.configStatus === 'applying' ? `<p>${badge('applying', 'warn')} Sending your choices to the router. This takes up to a minute.</p>` : ''}
      ${r.configStatus === 'failed' ? `<p>${badge('setup failed', 'off')} Check <code>/log print</code> on the router, then save again.</p>` : ''}${portForm(r)}`;
    return `<div class="head"><h2><a href="#/routers">← Back</a> / ${esc(r.name)} settings ${routerState(r)}</h2></div>
      ${panel('Ports', ports)}
      ${r.lastSeen ? panel('Hotspot sharing', `<label><input type="checkbox" data-change="sharing" data-id="${r.id}" ${r.allowSharing ? 'checked' : ''}>Allow hotspot users to share their connection with other devices</label>
        ${r.allowSharing ? '' : `<p>${{ on: `${badge('blocking', 'on')} The router confirms the block is in place.`,
          partial: `${badge('partly blocked', 'warn')} The router only accepted some of the rules.`,
          waiting: `${badge('waiting', 'warn')} Waiting for the router to confirm.` }[r.shareBlock]}</p>`}
        <p class="muted">Untick to stop phones from sharing over their own hotspot. Sharing apps that work as a proxy (such as NetShare or Every Proxy) look like the phone itself and cannot be blocked this way.</p>`) : ''}
      ${r.lastSeen ? panel('Winbox access', remoteBox(r)) : ''}
      ${panel('Captive portal and linking', `${r.lastSeen ? `<a class="btn ghost" href="${esc(r.portalPath)}" target="_blank" rel="noopener">Preview captive portal</a>
        ${actionButton(state.showScript ? 'Hide script' : 'Re-provision', 'script', { id: r.id })}` : ''}
        ${actionButton('Delete router', 'remove', { id: r.id }, true)}
        ${r.lastSeen && state.showScript ? `<div style="margin-top:14px">${commandBox(r)}<p class="muted">Use this after resetting the router, then save the ports again.</p></div>` : ''}`)}`;
  }
  const routerActions = {
    async copy({ text }) { await copy(text); toast('Copied'); },
    script({ id }) { uiOf(id).showScript = !uiOf(id).showScript; repaint(); },
    async remote({ id }) { await call(`/routers/${id}/remote`, { method: 'POST' }); toast('Setting up remote access…'); reload(); },
    async remove({ id }) {
      if (!(await ask('Delete this router and its connection history?', 'Delete router', true))) return;
      await call(`/routers/${id}`, { method: 'DELETE' });
      if (where().startsWith('/routersettings')) nav('/routers'); else reload();
    },
  };
  const routerChanges = {
    async sharing({ id }, box) {
      const allow = box.checked; // shown at once; put back if saving fails
      Object.assign(routerData.find((r) => r.id === id), { allowSharing: allow, shareBlock: 'waiting' });
      toast(allow ? 'Sharing allowed' : 'Sharing blocked');
      try { await call(`/routers/${id}/sharing`, { method: 'PUT', body: { allow } }); }
      catch (err) { routerData.find((r) => r.id === id).allowSharing = !allow; box.checked = !allow; throw err; }
      box.blur();
    },
  };
  const waiting = new Set(); // routers that were still waiting for the script

  function clientForm(c) {
    const { packages: plans, routers } = clientData;
    if (!c && !plans.length) return toast('Create a PPPoE package first (Packages → New package)', true);
    if (!c && !routers.length) return toast('Add a router first', true);
    const local = (d) => new Date(new Date(d) - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    modal(c ? `Edit ${c.name}` : 'New PPPoE client', [
      { name: 'name', label: 'Customer name', value: c?.name, required: true, wide: true },
      { name: 'phone', label: 'Phone', value: c?.phone }, { name: 'location', label: 'Location / house', value: c?.location },
      { name: 'username', label: 'PPPoE username', value: c?.username, required: true, autocomplete: 'off' },
      { name: 'password', label: 'PPPoE password', value: c?.password, required: true, autocomplete: 'off' },
      { name: 'package', label: 'Package', value: c?.package, options: plans.map((p) => [p.id, `${p.name} (${money(p.price, me().currency)})`]) },
      ...(c ? [{ name: 'add', label: 'Add time', value: '', options: [['', 'No change'], ['1440', '1 day'], ['10080', '1 week'], ['43200', '30 days'], ['86400', '60 days']] },
          { name: 'expiresAt', label: 'Expires', type: 'datetime-local', value: local(c.expiresAt) }]
        : [{ name: 'router', label: 'Router', options: routers.map((r) => [r.id, r.name]) }]),
    ], 'Save client', async (body) => {
      delete body.add;
      if (body.expiresAt) body.expiresAt = new Date(body.expiresAt).toISOString();
      await call(c ? `/clients/${c._id}` : '/clients', { method: c ? 'PUT' : 'POST', body });
      toast('Client saved');
      reload();
    }, (form) => {
      form.elements.add?.addEventListener('change', () => {
        if (!form.elements.add.value) return;
        const base = Math.max(Date.now(), new Date(c.expiresAt || 0).getTime());
        const ms = base + form.elements.add.value * 60000;
        form.elements.expiresAt.value = new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      });
    });
  }

  return {
    overview: {
      group: 'Main', title: 'Overview', icon: 'home', live: true, every: 4000,
      async render() {
        const midnight = new Date().setHours(0, 0, 0, 0);
        const { stats, recent, today, online, traffic } = await call(`/overview?since=${midnight}`);
        if (!hotspotPackages.length) call('/sessions').then((d) => { hotspotPackages = d.packages || []; }).catch(() => {});
        const steps = [
          [stats.routers > 0, 'Add a MikroTik router', '#/routers'], [stats.online > 0, 'Get the router online', '#/routers'],
          [stats.packages > 0, 'Have a package on the portal', '#/packages'], [stats.total > 0, 'Connect your first device', '#/help'],
        ];
        const g = Season.greeting(me().name);
        const known = stats.customers + stats.clients;
        const live = online.hotspot + online.pppoe;
        const pct = known ? Math.min(100, Math.round((live / known) * 100)) : 0;
        const cur = me().currency || 'KES';
        const offline = stats.routers - stats.online;
        const card = (href, label, value, hint) => `<a class="card statlink" href="${href}"><span class="muted">${esc(label)}</span><strong>${esc(value)}</strong><span class="muted">${esc(hint)}</span></a>`;
        return `<div class="hello ${g.key ? `occ-${g.key}` : ''}">
            ${g.lights ? '<div class="lights" aria-hidden="true">' + Array.from({ length: 24 }, (_, i) => `<i style="--i:${i}"></i>`).join('') + '</div>' : ''}
            <h2>${esc(g.hello)}${g.icons ? ` <span class="icons">${esc(g.icons)}</span>` : ''}</h2>
            <p>${g.headline ? `<b>${esc(g.headline)}</b> ` : ''}${esc(g.sub)}</p></div>
          <div class="stats three">${card('#/analytics', 'Revenue today', money(today.revenue, cur), `Hotspot ${money(today.hotspot, cur)} · PPPoE ${money(today.pppoe, cur)}`)}
          ${card('#/active', 'Clients online', `${pct}%`, `${online.hotspot} hotspot · ${online.pppoe} PPPoE online`)}
          ${card('#/routers', 'Routers online', `${stats.online} / ${stats.routers}`, !stats.routers ? 'Add your first router' : offline ? `${offline} offline` : 'All online')}</div>
          ${panel('Live traffic', liveGraph(traffic, 'Waiting for traffic readings. They arrive every few seconds while this page is open and clients are online.'), '<span class="muted">all routers together</span>')}
          ${panel('Setup checklist', steps.map(([done, text, link]) => `<div class="check">${done ? badge('done', 'on') : badge('to do', 'warn')}<a href="${link}">${text}</a></div>`).join(''))}
          ${panel('Latest connections', table(sessionHead, sessionRows(recent), 'Nobody has connected yet.'))}`;
      },
      actions: { kick, removeUser, edit: editSession, suspend: suspendUser, copy: copyLink },
    },
    active: {
      group: 'Network', title: 'Active clients', icon: 'wifi', live: true,
      async render() {
        const [{ sessions, packages: list }, pppoe] = await Promise.all([call('/sessions'), call('/clients')]);
        hotspotPackages = list || [];
        clientData = pppoe;
        const online = sessions.filter((s) => s.status === 'pending' || (s.status === 'active' && s.online));
        const homes = pppoe.clients.filter((c) => c.online && !c.suspended);
        const rows = [
          ...online.map((s) => [userLink('hotspot', s._id, s.person || s.mac), badge('Hotspot'), esc(s.ip), esc(s.packageName || '-'), esc(s.routerName), statusBadge(s.status), s.status === 'active' && s.online ? uptime(s.startedAt) : '-', when(s.expiresAt),
            actionButton('Edit', 'edit', { id: s._id, ends: s.expiresAt || '', pkg: s.package || '' })
              + actionButton(s.blocked ? 'Resume' : 'Suspend', 'suspend', { mac: s.mac, on: !s.blocked })
              + actionButton('Delete', 'removeUser', { mac: s.mac }, true)]),
          ...homes.map((c) => [userLink('pppoe', c._id, c.name), badge('PPPoE', 'on'), esc(c.username), esc(c.packageName), esc(c.routerName), badge('online', 'on'), uptime(c.onlineSince), when(c.expiresAt),
            actionButton('Suspend', 'suspend', { id: c._id, value: true }) + actionButton('Delete', 'removeClient', { id: c._id }, true)]),
        ];
        const history = sessions.filter((s) => !online.includes(s));
        return `<div class="stats">${stat('Online now', rows.length)}${stat('Hotspot', online.length, 'WiFi devices')}${stat('PPPoE', homes.length, 'home clients')}</div>`
          + panel(`Online now (${rows.length})`, table(['Client', 'Type', 'IP / login', 'Package', 'Router', 'Status', 'Uptime', 'Ends', ''], rows, 'Nobody is online.'), searchBox)
          + panel('Past hotspot connections', table(sessionHead, sessionRows(history), 'No past connections.'), searchBox);
      },
      actions: { kick, removeUser, edit: editSession, suspend: suspendAny, removeClient: clientRemove },
    },
    clients: {
      group: 'Network', title: 'Clients', icon: 'users', live: true,
      async render() {
        const [c, h] = await Promise.all([call('/clients'), call('/customers')]);
        clientData = c;
        hotspotClients = h.customers;
        hotspotPackages = h.packages || hotspotPackages;
        return this.local();
      },
      local() {
        const tabs = `<div class="tabs" role="tablist">${[['hotspot', 'Hotspot', hotspotClients.length], ['pppoe', 'PPPoE', clientData.clients.length]].map(([v, label, n]) =>
          `<button role="tab" aria-selected="${clientTab === v}" data-do="tab" data-type="${v}">${label} (${n})</button>`).join('')}</div>`;
        if (clientTab === 'hotspot') {
          return tabs + panel('Hotspot clients (WiFi)', table(['Client', 'IP', 'Visits', 'Last package', 'Last seen', 'Status', ''], hotspotClients.map((c) => [
            `${c.id ? userLink('hotspot', c.id, c.person || c.mac) : esc(c.person || c.mac)}${c.macs.length > 1 ? ` <span class="muted">+${c.macs.length - 1}</span>` : ''}`, esc(c.ip || '-'), c.visits, esc(c.lastPackage || '-'), when(c.lastSeen),
            c.blocked ? badge('blocked', 'off') : c.online ? badge('online', 'on') : badge('offline'),
            (c.id ? actionButton('Edit', 'editHotspot', { id: c.id, ends: c.ends || '', pkg: c.pkg || '' }) : '')
              + (c.blocked ? actionButton('Resume', 'unblock', { mac: c.macs.join(',') }) : actionButton('Suspend', 'block', { mac: c.macs.join(',') }, true))
              + (c.visits ? actionButton('Delete', 'removeUser', { mac: c.macs.join(',') }, true) : ''),
          ]), 'No hotspot clients yet. They appear here when a device connects to your WiFi.'), `<span>${searchBox}</span><button class="ghost" data-do="blockMac">Block a device</button>`);
        }
        const state = (c) => (c.suspended ? badge('suspended', 'off') : c.expired ? badge('expired', 'off') : badge('active', 'on'));
        const link = (c) => (c.sync === 'ok' ? (c.online ? badge('online', 'on') : badge('offline')) : c.sync === 'failed' ? badge('router error', 'off') : badge('sending', 'warn'));
        return tabs + panel('Home clients (PPPoE)', table(['Client', 'Username', 'Package', 'Router', 'Account', 'Connection', 'Expires', ''], clientData.clients.map((c) => [
          `<b>${userLink('pppoe', c._id, c.name)}</b><br><span class="muted">${esc([c.phone, c.location].filter(Boolean).join(' · '))}</span>`,
          esc(c.username), esc(c.packageName), esc(c.routerName), state(c), link(c), when(c.expiresAt),
          actionButton('Edit', 'edit', { id: c._id })
            + actionButton(c.suspended ? 'Resume' : 'Suspend', 'suspend', { id: c._id, value: !c.suspended })
            + actionButton('Delete', 'removeClient', { id: c._id }, true),
        ]), 'No home clients yet.'), `<span>${searchBox}</span><button data-do="add">New PPPoE client</button>`)
          + '<div class="card muted">The client\'s home router dials PPPoE with this username and password, through a port you ticked for PPPoE.</div>';
      },
      actions: {
        tab: ({ type }) => { clientTab = type; repaint(); },
        editHotspot: editSession,
        add: () => clientForm(),
        edit: ({ id }) => clientForm(clientData.clients.find((c) => c._id === id)),
        suspend: clientSuspend,
        removeClient: clientRemove,
        async block({ mac }) { if (await ask(`Block ${mac.split(',')[0]}?`, 'Block', true)) await block(mac, true); },
        unblock: ({ mac }) => block(mac, false),
        removeUser,
        blockMac: () => modal('Block a device', [{ name: 'mac', label: 'MAC address', placeholder: 'AA:BB:CC:11:22:33', required: true, wide: true }], 'Block', ({ mac }) => block(mac, true)),
      },
    },
    routers: {
      group: 'Network', title: 'Routers', icon: 'router', live: true,
      async render() {
        ({ routers: routerData } = await call('/routers'));
        if (!peeking) {
          // the script was just accepted: go straight to the settings
          let go;
          for (const r of routerData) {
            if (!r.lastSeen) waiting.add(r.id);
            else if (waiting.delete(r.id) && r.configStatus === 'new') go = r.id;
          }
          if (go) { nav(`/routersettings/${go}`); toast('Router linked. Choose its ports.'); }
        }
        return this.local();
      },
      local: () => `<div class="head"><p class="muted">How each router is doing. Ports and other settings are under Change router settings.</p><button data-do="add">Add router</button></div>
        ${routerData.map(routerCard).join('') || '<div class="card empty">No routers yet. Add your first one.</div>'}`,
      actions: {
        add: () => modal('Add router', [{ name: 'name', label: 'Router name', required: true, maxlength: 40, wide: true }], 'Add router',
          async (body) => { await call('/routers', { method: 'POST', body }); reload(); }),
        analytics({ id }) { routerFilter = id; nav('/analytics'); },
        copy: routerActions.copy,
      },
    },
    routersettings: {
      hidden: true, parent: 'routers', title: 'Router settings', live: true,
      async render(id) {
        settingsId = id;
        ({ routers: routerData } = await call('/routers'));
        return this.local();
      },
      local() {
        const r = routerData.find((x) => x.id === settingsId);
        return r ? settingsPage(r) : '<div class="card empty">Router not found. <a href="#/routers">Back to routers</a></div>';
      },
      actions: routerActions,
      changes: routerChanges,
      forms: {
        async ports(body, form) {
          const ports = [...form.querySelectorAll('[data-port]')].map((row) => ({
            name: row.dataset.port, hotspot: $('[data-use=hotspot]', row).checked, pppoe: $('[data-use=pppoe]', row).checked,
          }));
          if (!(await ask('Apply these ports now? Devices on the changed ports will disconnect for a moment.', 'Apply ports'))) return;
          await call(`/routers/${form.dataset.id}/ports`, { method: 'PUT', body: { ports } });
          toast('Sending to the router…');
          nav('/routers');
        },
      },
    },
    user: {
      hidden: true, parent: 'clients', title: 'User profile', live: true,
      actions: {
        removeUser,
        suspend: suspendAny,
        removeClient: clientRemove,
        async edit({ id, kind, ends, pkg }) {
          if (kind !== 'pppoe') return editSession({ id, ends, pkg });
          clientData = await call('/clients');
          clientForm(clientData.clients.find((c) => c._id === profileUser.id));
        },
        // one detail at a time: the value turns into a box, save changes just that
        inline({ key }) {
          const f = profileFields[key];
          const cell = $(`#view .val[data-row="${key}"]`);
          if (!f || !cell) return;
          const input = f.options
            ? `<select name="value">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(f.value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
            : `<input name="value" type="${f.type || 'text'}" value="${esc(f.value)}" autocomplete="off" ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} aria-label="${esc(f.label)}">`;
          cell.innerHTML = `<form class="inline" data-form="field" data-key="${key}">${input}<button>Save</button><button type="button" class="ghost" data-do="cancelInline">Cancel</button></form>`;
          cell.querySelector('input,select').focus();
        },
        cancelInline: () => reload(),
      },
      forms: {
        async field({ value }, form) {
          const f = profileFields[form.dataset.key];
          await call(f.path, { method: 'PUT', body: f.body(value.trim()) });
          toast(`${f.label} saved`);
          reload();
        },
      },
      async render(kind, id) {
        const { user: u, live, totals, days: rows, history } = await call(`/profile-of/${kind}/${id}`);
        profileUser = u;
        const hot = u.kind === 'hotspot';
        clientTab = hot ? 'hotspot' : 'pppoe'; // Back returns to the right tab
        let plans;
        if (hot) { if (!hotspotPackages.length) hotspotPackages = (await call('/sessions')).packages || []; plans = hotspotPackages; }
        else plans = (await call('/clients')).packages;
        const local = (d) => (d ? new Date(new Date(d) - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
        const iso = (v) => { if (!v) throw new Error('Pick a date and time'); return new Date(v).toISOString(); };
        const base = hot ? `/profile-of/hotspot/${u.id}` : `/clients/${u.id}`;
        const sessionPath = `/sessions/${u.id}`;
        profileFields = {};
        // a row with its own Edit button
        const row = (key, label, value, shown, def) => {
          profileFields[key] = { label, value, ...def };
          return [esc(label), `<span class="val" data-row="${key}">${shown}</span>`, actionButton('Edit', 'inline', { key })];
        };
        const rowsFor = (list) => list.map(([key, label, value, shown, def]) => row(key, label, value, shown, def));
        const plain = (v) => (v ? esc(v) : '<span class="muted">Not set</span>');
        const detail = (key, label, value, extra = {}) => [key, label, value, plain(value), { path: base, body: (v) => ({ [key]: v }), ...extra }];
        let customer;
        let account;
        let device = '';
        if (hot) {
          customer = rowsFor([
            detail('name', 'Name', u.signIn.name, { maxlength: 60 }),
            ['username', 'Username', u.signIn.username, `<b>${esc(u.signIn.username)}</b>`, { path: base, body: (v) => ({ username: v }), maxlength: 20 }],
            ['pin', 'Password', u.signIn.pin, `<b>${esc(u.signIn.pin)}</b>`, { path: base, body: (v) => ({ pin: v }), maxlength: 12 }],
          ]);
          device = panel('Device info', `${table(['', ''], [
            ['Device name', u.deviceName ? esc(u.deviceName) : '<span class="muted">Not known yet. Shown once the router has seen the device.</span>'],
            ['Device address (MAC)', esc(u.macs.join(', '))], ['IP', esc(u.ip || '-')], ['Router', esc(u.router)]], '')}
            <p class="muted">The name comes from the device itself, as the router saw it. The name you type above is shown instead when you set one.</p>`);
          account = rowsFor([
            ['package', 'Package', u.packageId, esc(u.packageName || '-'), { path: sessionPath, body: (v) => ({ package: v }), options: plans.map((p) => [p.id, p.name]) }],
            ['expiresAt', 'Ends', local(u.expiresAt), esc(when(u.expiresAt)), { path: sessionPath, body: (v) => ({ expiresAt: iso(v) }), type: 'datetime-local' }],
          ]);
          account.push(['Started', esc(when(u.startedAt)), '']);
        } else {
          const c = u.client;
          customer = rowsFor([
            detail('name', 'Name', c.name, { maxlength: 60 }), detail('phone', 'Phone', c.phone, { maxlength: 30 }), detail('location', 'Location', c.location, { maxlength: 80 }),
            ['username', 'PPPoE username', c.username, `<b>${esc(c.username)}</b>`, { path: base, body: (v) => ({ username: v }), maxlength: 32 }],
            ['password', 'PPPoE password', c.password, `<b>${esc(c.password)}</b>`, { path: base, body: (v) => ({ password: v }), maxlength: 32 }],
          ]);
          account = rowsFor([
            ['package', 'Package', u.packageId, esc(u.packageName || '-'), { path: base, body: (v) => ({ package: v }), options: plans.map((p) => [p.id, p.name]) }],
            ['expiresAt', 'Ends', local(u.expiresAt), esc(when(u.expiresAt)), { path: base, body: (v) => ({ expiresAt: iso(v) }), type: 'datetime-local' }],
          ]);
          account.push(['Router', esc(u.router), ''], ['Added', esc(when(c.createdAt)), '']);
        }
        const name = u.person || (hot ? u.title : u.client.name);
        return `<div class="head"><h2><a href="#/clients">← Back</a> / ${esc(name)}
            ${u.online ? badge('online', 'on') : badge('offline')} ${statusBadge(u.status)}</h2>
            ${hot ? `<span><button class="ghost" data-do="suspend" data-mac="${esc(u.macs.join(','))}" data-on="${!u.blocked}">${u.blocked ? 'Resume' : 'Suspend'}</button>
            <button class="ghost danger" data-do="removeUser" data-mac="${esc(u.macs.join(','))}">Delete</button></span>`
            : `<span><button data-do="suspend" data-id="${u.id}" data-value="${u.status !== 'suspended'}" class="ghost">${u.status === 'suspended' ? 'Resume' : 'Suspend'}</button>
            <button class="ghost danger" data-do="removeClient" data-id="${u.id}">Delete</button></span>`}</div>
          <div class="stats">${stat('Downloaded', bytes(totals.down))}${stat('Uploaded', bytes(totals.up))}${stat('Time online', hours(totals.seconds))}</div>
          ${panel('Live usage', liveGraph(live))}
          ${panel('Customer', `${table(['', '', ''], customer, '')}
            ${hot ? '<p class="muted">The customer enters the username and password on the WiFi page of a new device. Press Edit beside any detail to change just that one.</p>' : '<p class="muted">Press Edit beside any detail to change just that one.</p>'}`)}
          ${device}
          ${panel('Package and time', table(['', '', ''], account, ''))}
          ${panel('Usage by day', table(['Day', 'Package', 'Download', 'Upload', 'Time'],
            rows.map((r) => [esc(r.day), esc(r.packageName || '-'), bytes(r.down), bytes(r.up), hours(r.seconds)]), 'No usage recorded yet.'))}
          ${hot ? panel('Connections', table(['Package', 'Status', 'Started', 'Ends'],
            history.map((h) => [esc(h.packageName || '-'), statusBadge(h.status), when(h.startedAt), when(h.expiresAt)]), 'None.')) : ''}`;
      },
    },
    packages: {
      group: 'Sales', title: 'Packages', icon: 'box',
      async render() {
        ({ packages } = await call('/packages'));
        return this.local();
      },
      local() {
        const list = packages.filter((p) => (p.type || 'hotspot') === tab);
        const tabs = `<div class="tabs" role="tablist">${[['hotspot', 'Hotspot'], ['pppoe', 'PPPoE']].map(([v, label]) =>
          `<button role="tab" aria-selected="${tab === v}" data-do="tab" data-type="${v}">${label} (${packages.filter((p) => (p.type || 'hotspot') === v).length})</button>`).join('')}</div>`;
        return tabs + panel(tab === 'pppoe' ? 'PPPoE packages (home)' : 'Hotspot packages (WiFi)', table([...packageHead(tab), ''],
          list.map((p) => [...packageCells(p, cur()), actionButton('Edit', 'edit', { id: p._id }) + actionButton('Delete', 'remove', { id: p._id }, true)]),
          'No packages here yet.'), `<button data-do="add">New ${tab === 'pppoe' ? 'PPPoE' : 'hotspot'} package</button>`);
      },
      actions: {
        tab: ({ type }) => { tab = type; repaint(); },
        add: () => savePackage(),
        edit: ({ id }) => savePackage(packages.find((p) => p._id === id)),
        async remove({ id }) { if (await ask('Delete this package and its unused vouchers?', 'Delete package', true)) { await call(`/packages/${id}`, { method: 'DELETE' }); reload(); } },
      },
    },
    vouchers: {
      group: 'Sales', title: 'Vouchers', icon: 'ticket',
      async render() {
        const data = await call('/vouchers');
        voucherPackages = data.packages;
        const unused = data.vouchers.filter((v) => v.status === 'unused');
        const used = data.vouchers.filter((v) => v.status === 'used');
        return panel(`Unused codes (${unused.length})`, unused.length
          ? `<div class="tickets">${unused.map((v) => `<div class="ticket"><span class="muted">${esc(me().name)}</span><b>${esc(v.code)}</b><span class="muted">${esc(v.packageName)}</span>
              <div class="no-print">${actionButton('Delete', 'remove', { id: v._id }, true)}</div></div>`).join('')}</div>`
          : '<div class="empty">No unused vouchers.</div>',
        '<span class="no-print"><button class="ghost" data-do="print">Print</button> <button data-do="add">Generate vouchers</button></span>')
          + `<div class="no-print">${panel('Used codes', table(['Code', 'Package', 'Device', 'Used', 'Status', ''],
            used.map((v) => [esc(v.code), esc(v.packageName), esc(v.mac), when(v.usedAt), v.inUse ? badge('in use', 'on') : badge('expired'),
              actionButton('Delete', 'removeUsed', { id: v._id }, true)]), 'No voucher has been used yet.'),
          `<span>${searchBox}</span>${used.some((v) => !v.inUse) ? '<button class="ghost danger" data-do="clear">Delete all expired</button>' : ''}`)}</div>`;
      },
      actions: {
        add: () => (voucherPackages.length ? modal('Generate vouchers', [
          { name: 'package', label: 'Package', options: voucherPackages.map((p) => [p.id, p.name]), wide: true },
          { name: 'count', label: 'How many (1-200)', type: 'number', value: 10, min: 1, max: 200, wide: true },
        ], 'Generate', async (body) => { await call('/vouchers', { method: 'POST', body: { ...body, count: Number(body.count) } }); reload(); }) : toast('Create a package first', true)),
        print: () => window.print(),
        async remove({ id }) { await call(`/vouchers/${id}`, { method: 'DELETE' }); reload(); },
        async removeUsed({ id }) {
          if (!(await ask('Delete this used voucher? A customer who is online with it stays connected until the package ends.', 'Delete', true))) return;
          await call(`/vouchers/${id}`, { method: 'DELETE' });
          reload();
        },
        async clear() {
          if (!(await ask('Delete all expired vouchers?', 'Delete expired', true))) return;
          const { deleted } = await call('/vouchers', { method: 'DELETE' });
          toast(`${deleted} expired vouchers deleted`);
          reload();
        },
      },
    },
    analytics: {
      group: 'Insights', title: 'Analytics', icon: 'chart',
      async render() {
        const q = new URLSearchParams({ range: aRange, kind: aKind, bucket: aBucket, router: routerFilter, since: String(new Date().setHours(0, 0, 0, 0)) });
        if (aRange === 'custom' && aFrom && aTo) { q.set('from', aFrom); q.set('to', aTo); }
        const d = await call(`/analytics?${q}`);
        if (aRange === 'custom' && !aFrom) { aFrom = d.from; aTo = d.to; }
        const pick = (name, value, options) => `<select data-change="${name}" aria-label="${name}">${options.map(([v, t]) => `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
        const m = (n) => money(n, cur());
        const keys = aKind === 'all' ? ['hotspot', 'pppoe'] : [aKind];
        const t = d.totals;
        const lifeRows = [['Active', d.lifecycle.active, 'var(--accent)'], ['Expiring in 3 days', d.lifecycle.expiring, '#f59e0b'], ['Expired', d.lifecycle.lapsed, '#94a3b8'], ['Suspended', d.lifecycle.suspended, '#ef4444']];
        const lifeTotal = lifeRows.reduce((n, r) => n + r[1], 0);
        const when2 = `${d.from} to ${d.to}`;
        return `<div class="filters">
            ${pick('kind', aKind, [['all', 'Hotspot and PPPoE'], ['hotspot', 'Hotspot only'], ['pppoe', 'PPPoE only']])}
            ${pick('range', aRange, [['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['year', 'Last year'], ['custom', 'Custom dates']])}
            ${pick('bucket', aBucket, [['auto', 'Trend: automatic'], ...(aRange === 'today' ? [['hour', 'Trend: by hour']] : []), ['day', 'Trend: by day'], ['week', 'Trend: by week'], ['month', 'Trend: by month']])}
            ${pick('router', routerFilter, [['', 'All routers'], ...d.routers.map((r) => [r.id, r.name])])}
            ${aRange === 'custom' ? `<input type="date" data-change="from" value="${esc(aFrom)}" aria-label="From"><input type="date" data-change="to" value="${esc(aTo)}" aria-label="To">` : ''}</div>
          <div class="stats">${stat('Total revenue', m(t.revenue), when2)}${stat('Data transferred', bytes(t.data), `${bytes(t.down)} down, ${bytes(t.up)} up`)}
            ${stat('Payments', t.payments)}${stat('Renewal rate', `${d.renewal.rate}%`, `${d.renewal.returning} of ${d.renewal.buyers} buyers`)}${stat('New clients', d.lifecycle.newOnes)}</div>
          ${panel('Payment trend', barChart(d.trend, keys, m), `<span class="muted">by ${d.bucket}</span>`)}
          <div class="grid2">
            ${panel('Revenue mix', ring([{ name: `Hotspot ${m(t.hotspot)}`, value: t.hotspot, color: SERIES.hotspot.color }, { name: `PPPoE ${m(t.pppoe)}`, value: t.pppoe, color: SERIES.pppoe.color }], m(t.revenue), 'collected'))}
            ${panel('Renewal rate', ring([{ name: 'Returning clients', value: d.renewal.returning, color: 'var(--accent)' }, { name: 'First-time clients', value: d.renewal.buyers - d.renewal.returning, color: '#cbd5e1' }], `${d.renewal.rate}%`, 'renewed'))}
          </div>
          ${panel('Client lifecycle', lifeTotal
            ? `<div class="seg">${lifeRows.map(([n, v, c]) => (v ? `<i style="flex:${v};background:${c}" data-tip="${esc(JSON.stringify({ label: n, rows: [['Clients', c, `${v} (${Math.round((v / lifeTotal) * 100)}%)`]] }))}"></i>` : '')).join('')}</div><div class="legend wide">${lifeRows.map(([n, v, c]) => `<span><b style="background:${c}"></b>${n}<em>${v}</em></span>`).join('')}</div>`
            : '<p class="empty">No clients yet.</p>', `<span class="muted">right now</span>`)}
          <div class="grid2">
            ${panel(`Top packages, ${d.monthName}`, rankBars(d.topPackages.map((x) => ({ name: x.name, value: x.amount, text: `${m(x.amount)} · ${x.sales} sold` }))))}
            ${panel('Top clients', rankBars(d.topCustomers.map((x) => ({ name: x.name, value: x.amount, text: `${m(x.amount)} · ${x.sales} payments` })), '#4f7cf0'))}
          </div>
          <div class="grid2">
            ${panel('New clients each month', barChart(d.fresh, keys, (n) => String(Math.round(n))), '<span class="muted">last 12 months</span>')}
            ${panel('Top downloaders', rankBars(d.topDownloaders.map((x) => ({ name: x.name, value: x.down, text: `${bytes(x.down)} down · ${bytes(x.up)} up` })), '#f59e0b'))}
          </div>
          ${panel('MikroTik performance', d.health.length ? `<div class="health">${d.health.map((r) => `<div class="hcard">
              <div class="head"><b>${esc(r.name)}</b>${r.online ? badge('online', 'on') : badge('offline', 'off')}</div>
              <small class="muted">${esc([r.board, r.version && `RouterOS ${r.version}`].filter(Boolean).join(' · ') || 'Model not known yet')}</small>
              <div class="cpu"><span>CPU load</span><b>${r.online ? `${r.cpu}%` : '-'}</b></div><div class="track"><i style="width:${r.online ? Math.max(2, r.cpu) : 0}%;background:${r.cpu > 80 ? '#ef4444' : r.cpu > 50 ? '#f59e0b' : 'var(--accent)'}"></i></div>
              <dl><div><dt>Uptime</dt><dd>${r.online ? uptime(r.bootAt) : '-'}</dd></div><div><dt>Hotspot online</dt><dd>${r.hotspotOnline}</dd></div><div><dt>PPPoE online</dt><dd>${r.pppoeOnline}</dd></div>
              <div><dt>Data in period</dt><dd>${bytes(r.down + r.up)}</dd></div></dl></div>`).join('')}</div>` : '<p class="empty">No routers yet.</p>')}`;
      },
      changes: {
        kind(_, el) { aKind = el.value; reload(); },
        range(_, el) { aRange = el.value; if (aRange === 'custom') { aFrom = ''; aTo = ''; } reload(); },
        bucket(_, el) { aBucket = el.value; reload(); },
        router(_, el) { routerFilter = el.value; reload(); },
        from(_, el) { aFrom = el.value; if (aTo) reload(); },
        to(_, el) { aTo = el.value; if (aFrom) reload(); },
      },
    },
    subscription: {
      group: 'Account', title: 'My subscription', icon: 'card',
      async render() {
        const b = await call('/subscription');
        const amount = (n) => money(n, b.currency);
        return `<div class="stats">${stat('Package', b.plan?.name || 'Not assigned')}${stat(`Due for ${b.month}`, amount(b.due))}${stat('Paid this month', amount(b.paid))}${stat('Balance', amount(b.balance))}</div>
          ${panel('How this month is worked out', (b.plan?.description ? `<p class="muted">${esc(b.plan.description)}</p>` : '') + table(['Item', 'Amount'], b.lines.map((l) => [esc(l.label), esc(amount(l.amount))]), 'Nothing is due yet.'))}
          ${panel('Payments received', table(['Date', 'Amount', 'Note'], b.payments.map((p) => [when(p.createdAt), esc(amount(p.amount)), esc(p.note)]), 'No payments recorded yet.'))}
          <p class="muted">Pay NUTTERX directly for now. Your payment appears here once it is recorded.</p>`;
      },
    },
    portal: {
      group: 'Account', title: 'Captive portal', icon: 'screen',
      async render() {
        const { portal } = me();
        ({ packages } = await call('/packages'));
        if (!$('[data-form=portal][data-dirty]')) design = { ...portal };
        const thumb = (t) => `<button type="button" class="design" data-do="pick" data-id="${t.id}" aria-pressed="${t.id === design.theme}">
          <div class="thumb pt t-${t.id}" style="--accent:${t.color}"><i></i><div class="mini ${t.layout}">${'<span></span>'.repeat(t.layout === 'list' ? 4 : 6)}</div></div>
          <b>${t.name}</b><small>${t.about}</small></button>`;
        return `<div class="designer"><div>
          <div class="card"><h2>1. Choose a design</h2><div class="gallery">${THEMES.map(thumb).join('')}</div>
            <div class="pickbar"><button type="button" class="ghost" data-do="see">See preview</button><button form="portal-form">Use this design</button></div></div>
          <form class="card" id="portal-form" data-form="portal" data-input="preview"><h2>2. Make it yours</h2><div class="fields">
            ${field({ name: 'title', label: 'Heading', value: portal.title, maxlength: 40, placeholder: me().name })}
            ${field({ name: 'color', label: 'Button colour', type: 'color', value: portal.color })}
            ${field({ name: 'welcome', label: 'Welcome message', value: portal.welcome, maxlength: 160, wide: true })}
            <label class="wide">Instructions, one step per line<textarea name="steps" rows="4" maxlength="720">${esc(portal.steps)}</textarea></label>
            ${field({ name: 'showSteps', label: 'Show the instructions', type: 'checkbox', value: portal.showSteps })}
            ${field({ name: 'showVoucher', label: 'Show the voucher box', type: 'checkbox', value: portal.showVoucher })}</div>
            <button>Use this design</button> <span class="muted">Customers see it after you save.</span></form></div>
          <div class="preview"><p class="muted">Live preview with your packages</p><iframe title="Captive portal preview" src="/portal.html?preview=1"></iframe></div></div>`;
      },
      actions: {
        see: () => $('.preview').scrollIntoView({ behavior: 'smooth' }),
        pick({ id }) {
          const form = $('[data-form=portal]');
          design.theme = id;
          form.elements.color.value = THEMES.find((t) => t.id === id).color;
          form.dataset.dirty = '1';
          document.querySelectorAll('.design').forEach((d) => d.setAttribute('aria-pressed', d.dataset.id === id));
          sendPreview();
        },
      },
      inputs: { preview: () => sendPreview() },
      forms: {
        async portal(body) {
          await call('/portal', { method: 'PUT', body: { ...body, theme: design.theme } });
          toast('Saved. Customers now see this design.');
          await reload(true);
        },
      },
    },
    settings: {
      group: 'Account', title: 'Settings', icon: 'gear',
      async render() {
        const m = me();
        return `${linkCard()}<div class="grid2"><form class="card" data-form="profile"><h2>Business profile</h2>
          ${field({ name: 'name', label: 'Business name', value: m.name, required: true, maxlength: 60 })}
          ${field({ name: 'phone', label: 'Support phone', value: m.phone, maxlength: 30 })}
          ${field({ name: 'email', label: 'Email', type: 'email', value: m.email, maxlength: 80 })}
          ${field({ name: 'currency', label: 'Currency', value: m.currency, maxlength: 3, required: true })}<button>Save profile</button></form>
          <form class="card" data-form="password"><h2>Password</h2><p class="muted">Username: <b>${esc(m.username)}</b></p>
          ${m.asAdmin ? '<p>Reset this password from the admin ISPs page.</p>' : `${field({ name: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' })}
          ${field({ name: 'next', label: 'New password', type: 'password', minlength: 6, required: true, autocomplete: 'new-password' })}<button>Change password</button>`}</form></div>`;
      },
      actions: { copy: copyLink },
      forms: {
        async profile(body) { await call('/profile', { method: 'PUT', body }); toast('Profile saved'); reload(true); },
        async password(body, form) { await call('/password', { method: 'PUT', body }); form.reset(); toast('Password changed'); },
      },
    },
    activity: { group: 'Account', title: 'Activity', icon: 'list', async render() { return panel('Activity log', logTable((await call('/logs')).logs), searchBox); } },
    news: { group: 'Account', title: 'What’s new', icon: 'star', async render() { return releaseNotes('isp'); } },
    help: { group: 'Account', title: 'Help', icon: 'help', async render() { return `${panel('NUTTERX support', `<p class="muted">Questions about your account, router or customers? Message us on WhatsApp.</p>${SUPPORT_BUTTON}`)}${ISP_HELP}`; } },
  };
};
