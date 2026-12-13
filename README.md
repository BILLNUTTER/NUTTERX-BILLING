# NUTTERX BILLING SYSTEM (version 0.1)

Node.js + Express + MongoDB backend, plain JavaScript frontend.

## What works now
- **Staff portal** - create, suspend, delete ISPs and reset their passwords
- **ISP portal** - add MikroTik routers, get the link script, edit the free test plan, see and disconnect users
- **Captive portal** - one free plan that connects a device for the set time
- **MikroTik link** - paste one command; the router then asks the server for work every 5 seconds

Not yet: payments, SMS, vouchers, PPPoE, invoices.

## 1. Run it
1. Install Node.js 18 or newer.
2. Get MongoDB: install MongoDB Community on your computer, or make a free MongoDB Atlas cluster.
3. Edit `.env`:
   - `MONGODB_URI` - your database
   - `PUBLIC_URL` - address the router and phones can reach, e.g. `http://192.168.88.10:3000` (never localhost)
   - `STAFF_PASSWORD` - change it
4. In this folder:

```
npm install
npm start
```

## 2. Log in
- Staff: `PUBLIC_URL/?billing=nutterxtech` with `STAFF_USERNAME` / `STAFF_PASSWORD`. Create an ISP.
- ISP: `PUBLIC_URL/` with the ISP's username and password.

## 3. Link a MikroTik
Needs RouterOS with the hotspot package, and internet or LAN access to `PUBLIC_URL`.

1. **Back up first:** `/export file=before-nutterx`
2. In the ISP portal add a router. **Hotspot port** is the port or Wi-Fi your customers use
   (`wlan1`, `wifi1` on newer models, or `ether5`). That port gets its own hotspot network (10.5.50.x).
   Leave it blank if the router already has a hotspot.
3. Never choose the port you are managing the router through, or the internet (WAN) port.
4. Copy the command and paste it into Winbox → New Terminal.
5. The router shows **online** in the portal within a few seconds.
6. Join the hotspot Wi-Fi on a phone and tap **Connect free**.

Notes
- If you pick a Wi-Fi interface, it must already be enabled with a network name.
- The script replaces the hotspot's `login.html`. To restore the original: `/ip hotspot profile reset-html-directory`.
- If the Wi-Fi interface is on a different subnet from the server, make sure the router can reach the server.

## Test without a router
Add a router in the ISP portal, then:

```
npm run fake-router -- TOKEN
```

`TOKEN` is the long code after `/setup/` in the command. Use **Preview captive portal** and add
`&mac=AA:BB:CC:11:22:33&ip=10.5.50.20` to the address.

## Before going live
- Host on a real domain with **HTTPS**. Over plain HTTP, passwords and router tokens can be read on the network.
- Keep `.env` and router commands private.
