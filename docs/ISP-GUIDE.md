# ISP guide

Sign in at your own link, `PUBLIC_URL/<username>`. It is shown on Overview and Settings.
`PUBLIC_URL/isp` asks for your username and takes you there.

## Sections
| Section | Use it to |
|---|---|
| Overview | Today's picture and a setup checklist |
| Routers | Link a MikroTik, choose ports, manage it, re-provision |
| Clients | Hotspot tab: every WiFi device that connected. PPPoE tab: home clients on a fixed wire |
| Packages | Create what you sell: price, duration, download and upload speed |
| Vouchers | Generate, print and delete codes |
| Active clients | Who is online now (hotspot and PPPoE), and past connections |
| Analytics | Usage by package, router and user: data, time, sales |
| My subscription | What you pay NUTTERX and the payments recorded |
| Captive portal | Choose a design, preview it, set the heading, steps and colour |
| Settings | Business name, support phone, email, currency, password |
| Activity | Log of changes on your account |
| Help | How to do the common tasks and fix common problems |

## Captive portal
1. Tap a design: Honeycomb, Neon Grid, Aurora, Sunset, Ocean, Carbon, Bubbles or Classic. The preview shows it with your packages.
   On a phone, press **See preview**.
2. Set the heading, welcome message, button colour and instruction steps (up to 6, one per line).
3. Press **Use this design**. Customers see it the next time they open the page.

Your support phone from Settings is shown as the customer care number.

## Merged customers
Records from the same device, or from the same IP address on one router within 24 hours, are shown as one customer.
`+1` beside a device means one more device address is included, and **Block** blocks all of them.
The 24 hour limit is there because a router gives old IP addresses to new people.

## Packages
Packages are split into **Hotspot** and **PPPoE** tabs.
- Price `0` is free. Paid hotspot packages need a voucher until online payment is added.
- **Upload / Download**: type `3M/3M` (the `/` appears after the first `M`). `k` works too. Blank = no limit.
- **Duration**: pick from the list, or **Custom** and type `45m`, `5h`, `10d`, `3 weeks`.
- **Number of devices** (hotspot): after connecting, the first device shows a sharing code for the others.
- **Wait before reuse** appears for free packages only.

A new connection from a device replaces its old one, including any time left.

## Selling with vouchers
1. Vouchers → **Generate vouchers**, pick a package and a number.
2. **Print**, cut out the codes, and hand one over when the customer pays you.
3. The customer joins your WiFi and types the code. Time starts when they connect.

Each code works once. If the router never connects the device, the code becomes usable again.

## Home customers (PPPoE)
1. Routers → Change router settings → Ports: tick **PPPoE** on the port that goes to homes.
2. Packages → New package → **PPPoE**, for example 1 month at 10 Mbps.
3. Clients → PPPoE tab → **New PPPoE client**: name, username, password, package, router.
4. Set the customer's home router to PPPoE with that username and password.

The client starts with one package period. **Renew** adds another when they pay you.
When it expires, or you **Suspend** them, the router refuses the login and drops the session.
The router must be able to reach the billing server for expiry to take effect.

## Watching a user
Click a name under **Active clients** or **Clients**, to see a live speed graph and usage history.
Readings arrive every few seconds while the page is open. History starts from this version.

## Hotspot sharing
Routers → untick **Allow hotspot users to share their connection**. This lowers the packet TTL so most phones
cannot pass the internet on. Some rooted or specially configured devices can get around it.
