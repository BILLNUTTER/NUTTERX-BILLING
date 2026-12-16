// Builds the RouterOS text sent to MikroTik routers.
// No "?" is used in anything pasted into the terminal, because RouterOS treats it as "help".
const { publicUrl, hub, pollSeconds } = require('./config');

const host = new URL(publicUrl).hostname;
const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

const tunnelIp = (router) => `10.99.${Math.floor(router.tunnelIndex / 250)}.${(router.tunnelIndex % 250) + 2}`;
const winboxAddress = (router) => `${hub.host}:${hub.portBase + router.tunnelIndex}`;

const PORT_NAME = /^[A-Za-z0-9_.+ -]{1,40}$/;

const installCommand = (router) =>
  `/tool fetch url="${publicUrl}/api/router/setup/${router.token}" dst-path=nutterx.rsc; :delay 3s; /import nutterx.rsc`;

// The link script only connects the router to the server. Ports are chosen later in the dashboard.
function setupScript(router) {
  return `# NUTTERX BILLING SYSTEM - link router
/system scheduler remove [find name="nutterx-poll"]
/system script remove [find name="nutterx-poll"]
/system script add name=nutterx-poll source={
  :do {
    :local r [/tool fetch url="${publicUrl}/api/router/poll/${router.token}" output=user as-value]
    :if (($r->"status") = "finished") do={ :local run [:parse ($r->"data")]; $run }
  } on-error={}
}
/system scheduler add name=nutterx-poll interval=${pollSeconds}s on-event="/system script run nutterx-poll"
:log info "NUTTERX router linked"
:put "NUTTERX linked. Go back to the billing system to choose your ports."
`;
}

// Asks the router to describe its ports and who is signed in
const reportScript = (router) => `:do {
:local d ""
:foreach i in=[/interface find] do={
  :local n [/interface get $i name]
  :local b ""
  :local p [/interface bridge port find interface=$n]
  :if ([:len $p] > 0) do={ :set b [/interface bridge port get [:pick $p 0] bridge] }
  :set d ($d . "P|" . $n . "|" . [/interface get $i type] . "|" . $b . "|" . [/interface get $i running] . "\\n")
}
:foreach c in=[/ip dhcp-client find] do={ :set d ($d . "W|" . [/ip dhcp-client get $c interface] . "\\n") }
:foreach c in=[/interface pppoe-client find] do={ :set d ($d . "W|" . [/interface pppoe-client get $c interface] . "\\n") }
:do { :foreach m in=[/interface list member find where list="WAN"] do={ :set d ($d . "W|" . [/interface list member get $m interface] . "\\n") } } on-error={}
:foreach a in=[/ppp active find] do={ :set d ($d . "A|" . [/ppp active get $a name] . "\\n") }
:foreach a in=[/ip address find] do={ :set d ($d . "L|" . [/ip address get $a address] . "|" . [/ip address get $a interface] . "\\n") }
# names that phones and laptops gave themselves when they joined
:do { :foreach l in=[/ip dhcp-server lease find where host-name!=""] do={ :set d ($d . "N|" . [/ip dhcp-server lease get $l mac-address] . "|" . [/ip dhcp-server lease get $l host-name] . "\\n") } } on-error={}
:do { :set d ($d . "S|" . [:len [/ip firewall raw find comment="nutterx-noshare"]] . "|" . [:len [/ip firewall mangle find comment="nutterx-noshare"]] . "\\n") } on-error={}
:set d ($d . "I|" . [/system resource get version] . "|" . [/system resource get board-name] . "|" . [/system resource get uptime] . "|" . [/system resource get cpu-load] . "\\n")
/tool fetch url="${publicUrl}/api/router/report/${router.token}" http-method=post http-data=$d output=none
} on-error={}
`;

// Bytes moved by everyone online, for usage history and live graphs
const usageScript = (router) => `:do {
:local d ""
:foreach a in=[/ip hotspot active find] do={ :set d ($d . "H|" . [/ip hotspot active get $a user] . "|" . [/ip hotspot active get $a bytes-in] . "|" . [/ip hotspot active get $a bytes-out] . "\\n") }
:foreach a in=[/ppp active find] do={
  :local n [/ppp active get $a name]
  :local i [/interface find name=("<pppoe-" . $n . ">")]
  :if ([:len $i] > 0) do={ :set d ($d . "E|" . $n . "|" . [/interface get $i rx-byte] . "|" . [/interface get $i tx-byte] . "\\n") }
}
/tool fetch url="${publicUrl}/api/router/usage/${router.token}" http-method=post http-data=$d output=none
} on-error={}
`;

// Stopping hotspot sharing, two ways, because some phones get around one of them:
//  1. replies reach a device with TTL 1, so it cannot pass them on
//  2. traffic a phone has passed on arrives with TTL 63 (or 127 from a PC) and is dropped
// FastTrack would skip both rules, so it is switched off and open connections are restarted.
const SHARING_REV = 2; // raise when the rules change, so linked routers get them again
const noShare = `comment="nutterx-noshare"`;
const sharingLines = (router) => {
  const clear = `/ip firewall mangle remove [find ${noShare}]
:do { /ip firewall raw remove [find ${noShare}] } on-error={}`;
  if (router.allowSharing !== false || !router.ports.some((p) => p.hotspot)) return clear;
  const drop = (ttl) => `:do { /ip firewall raw add chain=prerouting in-interface=nx-hotspot ttl=equal:${ttl} action=drop ${noShare} } on-error={}`;
  return `${clear}
:do { ${NO_FASTTRACK} } on-error={}
${drop(63)}
${drop(127)}
/ip firewall mangle add chain=postrouting out-interface=nx-hotspot action=change-ttl new-ttl=set:1 passthrough=no ${noShare}
:do { /ip firewall connection remove [find src-address~"^10.5.50."] } on-error={}`;
};

const sharingScript = (router, command) => wrap(router, command, sharingLines(router));

// Remote Winbox: the router keeps a WireGuard tunnel open to the NUTTERX hub
function tunnelScript(router, command) {
  const ack = `/tool fetch url="${publicUrl}/api/router/ack/${router.token}/${command._id}/1" output=none`;
  return `# NUTTERX BILLING SYSTEM - remote Winbox (RouterOS 7)
:if ([:len [/interface wireguard find name="nx-wg"]] = 0) do={ /interface wireguard add name=nx-wg listen-port=13231 comment=nutterx }
/interface wireguard peers remove [find interface=nx-wg]
/interface wireguard peers add interface=nx-wg public-key="${hub.publicKey}" endpoint-address=${hub.host} endpoint-port=${hub.port} allowed-address=10.99.0.1/32 persistent-keepalive=25s
/ip address remove [find comment="nutterx-wg"]
/ip address add address=${tunnelIp(router)}/16 interface=nx-wg comment=nutterx-wg
/ip firewall filter remove [find comment="nutterx-wg"]
:do { /ip firewall filter add chain=input in-interface=nx-wg protocol=tcp dst-port=8291 action=accept comment=nutterx-wg place-before=0 } on-error={ /ip firewall filter add chain=input in-interface=nx-wg protocol=tcp dst-port=8291 action=accept comment=nutterx-wg }
/ip service enable winbox
:local k [/interface wireguard get [find name="nx-wg"] public-key]
/tool fetch url="${publicUrl}/api/router/wgkey/${router.token}" http-method=post http-data=$k output=none
${ack}
`;
}

const PPP_POOL = `:if ([:len [/ip pool find name="nx-ppp-pool"]] = 0) do={ /ip pool add name=nx-ppp-pool ranges=10.20.0.10-10.20.3.250 }`;
const NO_FASTTRACK = `/ip firewall filter disable [find action=fasttrack-connection dynamic=no]`;

// Full port setup, downloaded and imported by the router. Safe to run again.
function applyScript(router, command) {
  const ack = (ok) => `/tool fetch url="${publicUrl}/api/router/ack/${router.token}/${command._id}/${ok}" output=none`;
  const wan = new Set(router.interfaces.filter((i) => i.wan).map((i) => i.name));
  const ports = router.ports.filter((p) => PORT_NAME.test(p.name) && !wan.has(p.name));
  const hotspot = ports.filter((p) => p.hotspot);
  const pppoeOnly = ports.filter((p) => p.pppoe && !p.hotspot);
  const pppoeShared = ports.some((p) => p.pppoe && p.hotspot);
  const chosen = new Set([...hotspot, ...pppoeOnly].map((p) => p.name));
  const opened = router.interfaces.map((i) => i.name).filter((n) => PORT_NAME.test(n) && !chosen.has(n));

  // never move the port the billing server is plugged into
  const findServer = isIp ? `
:do { /ping ${host} count=1 } on-error={}
:do {
  :local mac [/ip arp get [:pick [/ip arp find address=${host}] 0] mac-address]
  :set srv [/interface bridge host get [:pick [/interface bridge host find mac-address=$mac] 0] on-interface]
} on-error={ :do { :set srv [/ip arp get [:pick [/ip arp find address=${host}] 0] interface] } on-error={} }` : '';

  const move = (name, bridge) => `:if ($srv != "${name}") do={
  :if ([:len [/interface bridge port find interface="${name}" bridge="${bridge}"]] = 0) do={
    /interface bridge port remove [find interface="${name}"]
    /interface bridge port add bridge=${bridge} interface="${name}" comment=nutterx
  }
  /interface enable [find name="${name}"]
}`;

  // unticked ports that we had taken go back to the normal network
  const release = opened.map((name) => `:foreach p in=[/interface bridge port find interface="${name}"] do={
  :local b [/interface bridge port get $p bridge]
  :if ($b = "nx-hotspot" || $b = "nx-pppoe") do={
    /interface bridge port remove $p
    :if ($lan != "") do={ /interface bridge port add bridge=$lan interface="${name}" }
  }
}`).join('\n');

  const wall = isIp
    ? `/ip hotspot walled-garden ip add action=accept dst-address=${host} comment=nutterx`
    : `/ip hotspot walled-garden add dst-host="${host}" comment=nutterx
/ip hotspot walled-garden ip add action=accept dst-host="${host}" comment=nutterx`;

  const hotspotPart = hotspot.length ? `
# --- Hotspot with captive portal ---
:if ([:len [/interface bridge find name="nx-hotspot"]] = 0) do={ /interface bridge add name=nx-hotspot comment=nutterx }
${hotspot.map((p) => move(p.name, 'nx-hotspot')).join('\n')}
:if ([:len [/ip address find interface="nx-hotspot"]] = 0) do={ /ip address add address=10.5.50.1/24 interface=nx-hotspot comment=nutterx }
:if ([:len [/ip pool find name="nx-pool"]] = 0) do={ /ip pool add name=nx-pool ranges=10.5.50.10-10.5.50.250 }
:if ([:len [/ip dhcp-server find name="nx-dhcp"]] = 0) do={ /ip dhcp-server add name=nx-dhcp interface=nx-hotspot address-pool=nx-pool disabled=no }
:if ([:len [/ip dhcp-server network find address="10.5.50.0/24"]] = 0) do={ /ip dhcp-server network add address=10.5.50.0/24 gateway=10.5.50.1 dns-server=10.5.50.1 }
/ip dns set allow-remote-requests=yes
:if ([:len [/ip firewall nat find comment="nutterx-nat"]] = 0) do={ /ip firewall nat add chain=srcnat src-address=10.5.50.0/24 action=masquerade comment="nutterx-nat" }
:if ([:len [/ip hotspot profile find name="nx-profile"]] = 0) do={ /ip hotspot profile add name=nx-profile hotspot-address=10.5.50.1 login-by=http-chap,http-pap }
:if ([:len [/ip hotspot find name="nx-server"]] = 0) do={ /ip hotspot add name=nx-server interface=nx-hotspot address-pool=nx-pool profile=nx-profile disabled=no }
:delay 3s
/ip hotspot walled-garden remove [find comment="nutterx"]
/ip hotspot walled-garden ip remove [find comment="nutterx"]
${wall}
:local dir [/ip hotspot profile get [find name=[/ip hotspot get [find name="nx-server"] profile]] html-directory]
/tool fetch url="${publicUrl}/api/router/login-page/${router.token}" dst-path="$dir/login.html"` : '';

  const servers = [pppoeOnly.length && 'nx-pppoe', pppoeShared && 'nx-hotspot'].filter(Boolean);
  const pppoePart = `
# --- PPPoE for fixed-line customers ---
/interface pppoe-server server remove [find comment="nutterx"]
${pppoeOnly.length ? `:if ([:len [/interface bridge find name="nx-pppoe"]] = 0) do={ /interface bridge add name=nx-pppoe comment=nutterx }
${pppoeOnly.map((p) => move(p.name, 'nx-pppoe')).join('\n')}` : ''}
${servers.length ? `${PPP_POOL}
:if ([:len [/ip firewall nat find comment="nutterx-ppp-nat"]] = 0) do={ /ip firewall nat add chain=srcnat src-address=10.20.0.0/22 action=masquerade comment="nutterx-ppp-nat" }
${servers.map((bridge) => `/interface pppoe-server server add service-name=${bridge} interface=${bridge} authentication=pap,chap,mschap2 one-session-per-host=yes disabled=no comment=nutterx`).join('\n')}` : ''}`;

  return `# NUTTERX BILLING SYSTEM - port setup
:do {
:local srv ""
:local lan ""
:foreach b in=[/interface bridge find] do={
  :local n [/interface bridge get $b name]
  :if (($n != "nx-hotspot") && ($n != "nx-pppoe") && (($lan = "") || ($n = "bridge"))) do={ :set lan $n }
}
${findServer}
${NO_FASTTRACK}
${release}
${hotspotPart}
${pppoePart}
${sharingLines(router)}
:delay 3s
${ack(1)}
} on-error={ ${ack(0)} }
`;
}

function loginPage(router) {
  // $(...) values are filled in by the router itself
  const url = `${publicUrl}/portal.html?r=${router.portalKey}&mac=$(mac-esc)&ip=$(ip)`;
  // blank page that moves to the portal at once; the link is only for browsers without scripts
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WiFi</title>
<script>location.replace("${url}")</script>
<noscript><meta http-equiv="refresh" content="0; url=${url}"></noscript></head>
<body><noscript><p><a href="${url}">Open the WiFi page</a></p></noscript></body></html>
`;
}

const remove = (name) =>
  `/ip hotspot active remove [find user="${name}"]
  /ip hotspot cookie remove [find user="${name}"]
  /ip hotspot user remove [find name="${name}"]
  /system scheduler remove [find name="${name}"]`;

// session and client fields are validated before they are stored, so they are safe to place in a script
const rateLimit = (up, down) => {
  const kbps = (v) => (v ? `${Math.round(v * 1000)}k` : '0'); // whole numbers only for RouterOS
  return up > 0 || down > 0 ? `${kbps(up)}/${kbps(down)}` : '';
};
const wrap = (router, command, body) => {
  const ack = (ok) => `/tool fetch url="${publicUrl}/api/router/ack/${router.token}/${command._id}/${ok}" output=none`;
  return `:do {
  ${body}
  ${ack(1)}
} on-error={ ${ack(0)} }
`;
};

// Long or version-specific setups are downloaded and imported as a file
const applyCommand = (router, command) =>
  `/tool fetch url="${publicUrl}/api/router/apply/${router.token}/${command._id}" dst-path=nutterx-apply.rsc
:delay 2s
/import nutterx-apply.rsc
`;

function pppScript(router, command, client, pkg) {
  const u = client ? client.username : command.username;
  const drop = `/ppp active remove [find name="${u}"]`;
  if (!client || !pkg) return wrap(router, command, `/ppp secret remove [find name="${u}" comment="nutterx"]\n  ${drop}`);
  const profile = `nx-ppp-${String(pkg._id).slice(-8)}`;
  return wrap(router, command, `${PPP_POOL}
  :if ([:len [/ppp profile find name="${profile}"]] = 0) do={ /ppp profile add name="${profile}" }
  /ppp profile set [find name="${profile}"] local-address=10.20.0.1 remote-address=nx-ppp-pool dns-server=8.8.8.8,1.1.1.1 only-one=yes rate-limit="${rateLimit(pkg.upMbps, pkg.downMbps)}"
  /ppp secret remove [find name="${u}" comment="nutterx"]
  /ppp secret add name="${u}" password="${client.password}" service=pppoe profile="${profile}" disabled=${client.live ? 'no' : 'yes'} comment=nutterx
  ${drop}`);
}

function commandScript(router, command, session) {
  const u = session.username;
  let body = remove(u);

  if (command.type === 'connect') {
    // time left, so that reconnecting does not add free time
    const secs = session.expiresAt
      ? Math.max(1, Math.round((session.expiresAt - Date.now()) / 1000))
      : session.minutes * 60;
    const rate = rateLimit(session.upMbps, session.downMbps);
    const profile = `nx-${session.upMbps || 0}-${session.downMbps || 0}`.replace(/\./g, '_');
    // the router removes the user itself when time is up, even if the server is unreachable
    const onExpire = remove(u).split('\n').map((l) => l.trim().replace(/"/g, '\\"')).join('; ');
    body += `
  ${rate ? NO_FASTTRACK : ''}
  :if ([:len [/ip hotspot user profile find name="${profile}"]] = 0) do={ /ip hotspot user profile add name="${profile}" }
  /ip hotspot user profile set [find name="${profile}"] rate-limit="${rate}"
  /ip hotspot user add name="${u}" password="${session.password}" profile="${profile}" limit-uptime=${secs}s comment=nutterx
  /ip hotspot active login user="${u}" password="${session.password}" mac-address=${session.mac} ip=${session.ip}
  /system scheduler add name="${u}" interval=${secs}s on-event="${onExpire}"`;
  }

  return wrap(router, command, body);
}

module.exports = { installCommand, setupScript, loginPage, commandScript, applyScript, applyCommand, reportScript, usageScript, sharingScript, SHARING_REV, tunnelScript, pppScript, tunnelIp, winboxAddress, PORT_NAME };
