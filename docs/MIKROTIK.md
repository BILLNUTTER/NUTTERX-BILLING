# MikroTik

## Link a router
1. Back up: `/export file=before-nutterx`
2. ISP dashboard → Routers → **Add router**.
3. Paste the command into Winbox → New Terminal. It only links the router; no port changes yet.
4. The page switches to **Choose your billing ports** by itself.

## Choose ports
| Tick | Result |
|---|---|
| Hotspot | Devices on the port see the captive portal |
| PPPoE | Home routers on the port sign in with a PPPoE username and password |
| Both | Both work on that port |
| Neither | Open internet, no captive portal |

- The internet (WAN) port cannot be ticked.
- A PPPoE-only port gives no internet until the customer signs in.
- Do not tick the port you manage the router through. The port with the billing server is detected and left alone
  (shown as **not applied**).
- Re-provision shows the link command again, for example after a router reset. Then open Change router settings and use Save and apply.

The router needs internet on its WAN port (usually `ether1`).

## What gets changed on the router
- Link command: a scheduler `nutterx-poll` that asks the server for work every 5 seconds
- Hotspot ports: bridge `nx-hotspot`, 10.5.50.1/24, DHCP, NAT, hotspot, walled garden, login page
- PPPoE ports: bridge `nx-pppoe`, PPPoE server, address pool 10.20.0.10-10.20.3.250, NAT, secrets and profiles
- **FastTrack is disabled**, because it skips speed limits (uses a little more CPU)

## Troubleshooting
| Problem | Check |
|---|---|
| `Host is unreachable` | `PUBLIC_URL` is wrong, or the computer is not on the router's network |
| Timeout | Firewall on the server computer |
| Router offline | `/system script run nutterx-poll`, then `/log print` |
| Speed limit ignored | `/ip firewall filter print where action=fasttrack-connection` should show disabled; reconnect the phone |
| Restore original login page | `/ip hotspot profile reset-html-directory` |

## Hotspot sharing block
With **Allow hotspot users to share** unticked, the router gets:
- two `raw` rules dropping packets from `nx-hotspot` with TTL 63 or 127 (already forwarded by a phone or PC)
- a `mangle` rule sending TTL 1 to devices, so they cannot forward replies

Test it: connect phone A to the WiFi, turn on phone A's hotspot, join with phone B. Phone B should get no internet.
`/ip firewall raw print stats` shows the packets dropped.
Proxy sharing apps (NetShare, Every Proxy and similar) send traffic as phone A itself and are not stopped.
Access points plugged into a hotspot port must be in bridge (AP) mode. One working as its own router looks like a sharing phone and is blocked.
