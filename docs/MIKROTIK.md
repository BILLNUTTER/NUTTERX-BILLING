# MikroTik

## Link a router
1. Back up: `/export file=before-nutterx`
2. ISP dashboard → Routers → **Add router**. The hotspot port is the port or WiFi your customers use
   (`wlan1`, `wifi1` on newer models, or for example `ether5`). Leave blank if a hotspot already exists.
3. Never choose the WAN port or the port you manage the router through.
4. Paste the command into Winbox → New Terminal.
5. The router shows **online** within seconds.

The router needs internet on its WAN port (usually `ether1`) for customers to browse.

## What the command changes
- Creates a `nx-hotspot` bridge, address 10.5.50.1/24, DHCP, NAT and a hotspot (when a port is given)
- Adds a walled-garden entry so phones can reach the billing server
- Replaces the hotspot `login.html` with a redirect to your captive portal
- **Disables FastTrack**, which otherwise skips speed limits (uses a little more CPU)
- Adds a scheduler `nutterx-poll` that asks the server for work every 5 seconds

For each connection it creates a hotspot user, a user profile carrying the speed limit, and a timer that removes the user.

## Troubleshooting
| Problem | Check |
|---|---|
| `Host is unreachable` | `PUBLIC_URL` is wrong, or the computer is not on the router's network |
| Timeout | Firewall on the server computer |
| Router offline | `/system script run nutterx-poll`, then `/log print` |
| Speed limit ignored | `/ip firewall filter print where action=fasttrack-connection` should show disabled; reconnect the phone |
| Restore original login page | `/ip hotspot profile reset-html-directory` |
