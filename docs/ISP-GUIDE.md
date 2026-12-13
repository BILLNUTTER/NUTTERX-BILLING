# ISP guide

Sign in at `PUBLIC_URL/isp`.

## Sections
| Section | Use it to |
|---|---|
| Overview | Today's picture and a setup checklist |
| Users | Who is online now, and past connections |
| Routers | Link a MikroTik, choose ports, manage it, re-provision |
| PPPoE clients | Home customers on a fixed wire |
| Packages | Create what you sell: price, duration, download and upload speed |
| Vouchers | Generate, print and delete codes |
| Customers | Devices that have connected; block or unblock one |
| Captive portal | Welcome message, colour, voucher box |
| Settings | Business name, support phone, email, currency, password |
| Activity | Log of changes on your account |
| Help | Common router problems |

## Packages
- Price `0` is free: customers connect with one tap.
- A price above `0` needs a voucher until online payment is added.
- Speed `0` means no limit.
- **Wait before reuse** stops a device taking the same free package again for that many minutes.
- Changes apply to new connections only.

## Selling with vouchers
1. Vouchers → **Generate vouchers**, pick a package and a number.
2. **Print**, cut out the codes, and hand one over when the customer pays you.
3. The customer joins your WiFi and types the code. Time starts when they connect.

Each code works once. If the router never connects the device, the code becomes usable again.

## Home customers (PPPoE)
1. Routers → Change ports: tick **PPPoE** on the port that goes to homes.
2. Packages → New package → **PPPoE**, for example 1 month at 10 Mbps.
3. PPPoE clients → **New client**: name, username, password, package, router.
4. Set the customer's home router to PPPoE with that username and password.

The client starts with one package period. **Renew** adds another when they pay you.
When it expires, or you **Suspend** them, the router refuses the login and drops the session.
The router must be able to reach the billing server for expiry to take effect.
