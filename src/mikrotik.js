// Builds the RouterOS text sent to MikroTik routers.
// No "?" is used in anything pasted into the terminal, because RouterOS treats it as "help".
const { publicUrl } = require('./config');

const host = new URL(publicUrl).hostname;
const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

const installCommand = (router) =>
  `/tool fetch url="${publicUrl}/api/router/setup/${router.token}" dst-path=nutterx.rsc; :delay 3s; /import nutterx.rsc`;

function setupScript(router) {
  const port = router.hotspotPort;
  const newHotspot = port ? `
# --- Create a separate hotspot network on ${port} ---
:if ([:len [/interface find name="${port}"]] = 0) do={ :error "NUTTERX: interface ${port} not found on this router" }
:if ([:len [/interface bridge find name="nx-hotspot"]] = 0) do={ /interface bridge add name=nx-hotspot comment=nutterx }
/interface bridge port remove [find interface="${port}"]
/interface bridge port add bridge=nx-hotspot interface="${port}" comment=nutterx
:if ([:len [/ip address find interface="nx-hotspot"]] = 0) do={ /ip address add address=10.5.50.1/24 interface=nx-hotspot comment=nutterx }
:if ([:len [/ip pool find name="nx-pool"]] = 0) do={ /ip pool add name=nx-pool ranges=10.5.50.10-10.5.50.250 }
:if ([:len [/ip dhcp-server find name="nx-dhcp"]] = 0) do={ /ip dhcp-server add name=nx-dhcp interface=nx-hotspot address-pool=nx-pool disabled=no }
:if ([:len [/ip dhcp-server network find address="10.5.50.0/24"]] = 0) do={ /ip dhcp-server network add address=10.5.50.0/24 gateway=10.5.50.1 dns-server=10.5.50.1 }
/ip dns set allow-remote-requests=yes
:if ([:len [/ip firewall nat find comment="nutterx-nat"]] = 0) do={ /ip firewall nat add chain=srcnat src-address=10.5.50.0/24 action=masquerade comment="nutterx-nat" }
:if ([:len [/ip hotspot profile find name="nx-profile"]] = 0) do={ /ip hotspot profile add name=nx-profile hotspot-address=10.5.50.1 login-by=http-chap,http-pap }
:if ([:len [/ip hotspot find name="nx-server"]] = 0) do={ /ip hotspot add name=nx-server interface=nx-hotspot address-pool=nx-pool profile=nx-profile disabled=no }
:delay 3s
` : '';

  const wall = isIp
    ? `/ip hotspot walled-garden ip add action=accept dst-address=${host} comment=nutterx`
    : `/ip hotspot walled-garden add dst-host="${host}" comment=nutterx
/ip hotspot walled-garden ip add action=accept dst-host="${host}" comment=nutterx`;

  return `# NUTTERX BILLING SYSTEM - router setup
:log info "NUTTERX setup started"
${newHotspot}
:if ([:len [/ip hotspot find]] = 0) do={ :error "NUTTERX: no hotspot on this router. Choose a hotspot port in the billing system." }

# --- Speed limits need FastTrack off ---
/ip firewall filter disable [find action=fasttrack-connection dynamic=no]

# --- Allow the billing server before login ---
/ip hotspot walled-garden remove [find comment="nutterx"]
/ip hotspot walled-garden ip remove [find comment="nutterx"]
${wall}

# --- Send hotspot users to the NUTTERX captive portal ---
{
:local profile [/ip hotspot get ${port ? '[find name="nx-server"]' : '[:pick [/ip hotspot find] 0]'} profile]
:local dir [/ip hotspot profile get [find name=$profile] html-directory]
/tool fetch url="${publicUrl}/api/router/login-page/${router.token}" dst-path="$dir/login.html"
}

# --- Check the billing server for work every 5 seconds ---
/system scheduler remove [find name="nutterx-poll"]
/system script remove [find name="nutterx-poll"]
/system script add name=nutterx-poll source={
  :do {
    :local r [/tool fetch url="${publicUrl}/api/router/poll/${router.token}" output=user as-value]
    :if (($r->"status") = "finished") do={ :local run [:parse ($r->"data")]; $run }
  } on-error={}
}
/system scheduler add name=nutterx-poll interval=5s on-event="/system script run nutterx-poll"
:log info "NUTTERX setup finished"
:put "NUTTERX BILLING SYSTEM linked successfully"
`;
}

function loginPage(router) {
  // $(...) values are filled in by the router itself
  const url = `${publicUrl}/portal.html?r=${router.portalKey}&mac=$(mac-esc)&ip=$(ip)`;
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0; url=${url}"><title>NUTTERX WiFi</title></head>
<body style="font-family:sans-serif;text-align:center;padding:40px">
<p><a href="${url}">Continue to NUTTERX WiFi</a></p></body></html>
`;
}

const remove = (name) =>
  `/ip hotspot active remove [find user="${name}"]
  /ip hotspot cookie remove [find user="${name}"]
  /ip hotspot user remove [find name="${name}"]
  /system scheduler remove [find name="${name}"]`;

// session fields are validated before they are stored, so they are safe to place in a script
function commandScript(router, command, session) {
  const ack = (ok) => `/tool fetch url="${publicUrl}/api/router/ack/${router.token}/${command._id}/${ok}" output=none`;
  const u = session.username;
  let body = remove(u);

  if (command.type === 'connect') {
    // time left, so that reconnecting does not add free time
    const secs = session.expiresAt
      ? Math.max(1, Math.round((session.expiresAt - Date.now()) / 1000))
      : session.minutes * 60;
    const limited = session.downMbps > 0 || session.upMbps > 0;
    // MikroTik writes limits as upload/download; 0 means no limit
    const kbps = (v) => (v ? `${Math.round(v * 1000)}k` : '0'); // whole numbers only for RouterOS
    const rate = limited ? `${kbps(session.upMbps)}/${kbps(session.downMbps)}` : '';
    const profile = `nx-${session.upMbps || 0}-${session.downMbps || 0}`.replace(/\./g, '_');
    // the router removes the user itself when time is up, even if the server is unreachable
    const onExpire = remove(u).split('\n').map((l) => l.trim().replace(/"/g, '\\"')).join('; ');
    body += `
  ${limited ? '/ip firewall filter disable [find action=fasttrack-connection dynamic=no]' : ''}
  :if ([:len [/ip hotspot user profile find name="${profile}"]] = 0) do={ /ip hotspot user profile add name="${profile}" }
  /ip hotspot user profile set [find name="${profile}"] rate-limit="${rate}"
  /ip hotspot user add name="${u}" password="${session.password}" profile="${profile}" limit-uptime=${secs}s comment=nutterx
  /ip hotspot active login user="${u}" password="${session.password}" mac-address=${session.mac} ip=${session.ip}
  /system scheduler add name="${u}" interval=${secs}s on-event="${onExpire}"`;
  }

  return `:do {
  ${body}
  ${ack(1)}
} on-error={ ${ack(0)} }
`;
}

module.exports = { installCommand, setupScript, loginPage, commandScript };
