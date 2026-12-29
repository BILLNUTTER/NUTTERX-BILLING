# Changelog

## 0.18.4

- Generate vouchers now suggests 4 codes by default.
- Unused vouchers are shown in a table with a copy icon in front of each code.
- Deleting a used voucher only removes the code from the list; a customer online with it stays connected until their package ends (only Disconnect ends it).

## 0.18.3

- Row actions (Edit, Suspend/Resume, Delete, Billing, Open…) now sit in one tidy "Actions" dropdown in ISP clients, active clients, packages and the admin ISPs and billing-packages tables. Delete is shown in red at the bottom.
- The list does not refresh while a menu is open.

## 0.18.2
- WhatsApp: only one connection can be started at a time (two with the same login make WhatsApp end both with "conflict"); a conflict no longer erases the saved login or retries in a loop, and says another copy is using it; sending no longer fails when the connection is down

## 0.18.1
- WhatsApp: a new login is saved before the connection restarts (WhatsApp closes it right after linking), so linking no longer starts over with a new QR or pairing code; the real disconnect reason is shown; newer WhatsApp web version is used
- Choose-password link now opens /register?token=... (never cached); /welcome still works

## 0.18
- Public /register page: company, email, phone; 6-digit email code (nodemailer, SMTP_* in .env); then waits for approval
- Admin: Sign-ups (approve/reject, WhatsApp click-to-chat fallback) and WhatsApp (Baileys, QR or pairing code, login kept in MongoDB)
- Approval creates the ISP, emails the sign-in link and a one-time link to choose a password (7 days), WhatsApps the ISP
- WhatsApp needs a host that stays running; switched off on Vercel (VERCEL env) or with WHATSAPP=off

## 0.17.4
- Router CPU is shown only while the router is online (router cards and Analytics)
- Analytics opens on Today with an hourly trend; the day starts at the viewer's midnight; hourly option added for Today

## 0.17.3
- Activity: the latest 10 entries show first; searching looks through all loaded entries (last 100 for ISPs, 200 for admin)

## 0.17.2
- What's new: ISPs see only technical changes that affect their customers' WiFi (hotspot, sign-in, portal, MikroTik); every dashboard and system improvement is for staff only

## 0.17.1
- What's new: ISPs see only important changes; staff see every change (admin, common and ISP notes)

## 0.17
- ISP dashboard uses clean paths (/name/portal, /isp/clients, /portal on a subdomain); old #/ links still work and are rewritten. Admin portal keeps #/ because its key is in the address
- Hotspot clients are online only while the router is reachable and lists them (Session.seenAt, 3 min); applies to Active clients, Clients, Overview, router cards, Analytics and the admin overview

## 0.16.2
- Overview: slimmer queries (no unused weekly chart, only today's payments, 40 recent rows, customer count cached 1 min, routers watched in parallel); refreshes every 4 s
- Analytics: identical requests share one result for 15 s; opened ahead of time with the other pages

## 0.16.1
- Router polling adapts: 10 s when idle (IDLE_POLL_SECONDS), 5 s (POLL_SECONDS) while commands are pending or a live graph is open
- Usage reads every 10 s when watched (was every poll); port reports every 60 s idle (was 30 s)
- Overview only keeps routers in fast mode while someone is online
- CPU shown is the median of the last 5 readings, since the reading is taken while the router runs our own report

## 0.16
- Overview: three cards (revenue today, clients online %, routers online), each linking to its page
- Time-of-day greeting; Kenyan holidays, Easter, Valentine and the festive season add a wish and decorations (snow, Santa hat on the business name, lights, confetti)
- Live traffic graph of all routers combined, with the same hover crosshair as Analytics
- New /overview fields: today, online, traffic

## 0.15.2
- User profile order: downloaded, uploaded, time online, then the live usage graph, then customer details
- Live usage graph redrawn as a soft curve with crosshair and hover tooltip
- Rings, lifecycle bar and ranked lists now react on hover with tooltips

## 0.15.1
- Charts: crosshair lines, nearest-column hover along the whole vertical slice, live tooltip with all series and totals
- Support button shortened to "Contact Support"

## 0.15
- Analytics rewritten: revenue, data, payment trend (day/week/month/custom, hotspot/PPPoE/both, per router), revenue mix ring, renewal rate, lifecycle, top 5 packages/clients/downloaders, new clients per month, MikroTik performance
- Live uptime ticking for routers and active clients
- PPPoE sales recorded on create and renew (new Sale model)
- Menu button fixed at top left

## 0.14
- The sign-in link card is removed from Overview (it stays on Settings)
- Clients → Hotspot tab has an Edit button (package and end time), next to Suspend and Delete
- The admin portal no longer has Clients or Users pages; the admin opens an ISP's dashboard from ISPs instead
- Navigation: **Active clients** (everyone online now, hotspot and PPPoE, plus past hotspot connections) and **Clients** (Hotspot tab: every device that connected, with block and delete; PPPoE tab: home clients with New PPPoE client)
- The old Users, Customers and PPPoE clients pages are merged into these two

## 0.13
- Admin ISPs list fits on screen (name, username and routers online in one cell); wide tables scroll inside their card on phones, no page overflow
- New design: landing page (dashboard and profile previews, support cards, full footer), sign-in page and dashboard (cleaner sidebar, top bar with account chip, stat cards, tables)
- Lists show only the customer's name: typed name, else the device name from the router, else the customer's username. The MAC address is inside the profile
- Tap anywhere on a user's row to open the profile
- NUTTERX support is one button that opens a WhatsApp chat; the WhatsApp channel is a floating icon on the landing page
- Profile and other inner pages: cleaner two-column detail tables
- "What's new" lists technical changes only (MikroTik, payments, ISPs and their sites)

## 0.12
- Customers are listed by name (their own name, else the device name from the router); the device address (MAC) is inside the profile under Device info
- Every detail in a profile has its own Edit button: press it, change that one value, Save. Hotspot: name, username, password, package, end time. PPPoE: name, phone, location, username, password, package, end time
- Router settings moved to their own page (Routers → Change router settings): ports, hotspot sharing, Winbox access, captive portal preview, re-provision and delete
- After a router links, the ISP is taken to its settings page to choose ports; Save and apply returns to Routers
- The Routers page shows only live router performance, with a button to the router's analytics

## 0.11
- Hotspot customer profile: name, username and password editable (password 4-12 letters or numbers)
- The router reports DHCP host names; they show as the device name in the user list and profile
- PPPoE profile shows every detail (name, phone, location, username, password) and can edit all of them, including the username
- What's new for ISPs lists new features only

## 0.10
- Every hotspot customer gets a username (u12345) and a 4-digit password when they first connect; the ISP sees them in the user profile
- "Sign in on this device" on the WiFi page: the package moves to the new device (or joins it, if the package allows more devices)
- Wrong attempts are limited (8 per device, 60 per router, every 10 minutes)
- Circles and squares are spread from one side of the screen to the other
- Customers deleted by an ISP or admin lose their sign-in details too

## 0.9
- WiFi page can no longer hang: the server sends it within 3 seconds even if the database is slow and the page fetches its data itself, with retries and a Try again button; every request times out after 20 seconds; "Connecting you" gives up after 40 seconds
- Automatic reconnect waits until the router has accepted the login before moving the phone on, so it cannot loop
- Page addresses for scripts and styles now change automatically with their content, so browsers never keep an old copy after an update
- Fixed: users whose time ran out could be stuck on the loading screen; the page no longer waits for cleanup
- Captive portal is sent as one ready-made page: no loading screen; the router's login page jumps to it directly
- Customers with an active package are reconnected automatically
- Packages three a row with more space between them; speeds are no longer shown to hotspot users
- ISP: extend a package or set a new expiry (hotspot and PPPoE); delete users; delete used and expired vouchers
- Every user (hotspot and PPPoE) has three options: Edit, Suspend, Delete. Edit changes package and expiry; resuming gives back the time left
- What's new for ISPs shows short headlines only; details stay in the admin view
- The portal template moved to public/portal-shell.html and is loaded only when needed, so it is always bundled on Vercel
- Admin: Clients section, delete hotspot customers and PPPoE clients
- Faster sign-in; pages are cached at the host's edge
- NUTTERX support contacts on the website, sign-in pages and ISP dashboard

## 0.8
- Hotspot sharing block: also drops traffic that arrives already forwarded (TTL 63/127), switches FastTrack off and restarts open connections
- The router reports its blocking rules and the Routers page shows the result
- Routers with sharing already blocked receive the new rules automatically

## 0.7
- Captive portal: packages fill the screen in full rows (5 show as 3+2, 10 as 3+3+2+2, three or fewer get a row each)
- Compact voucher box; smaller header when there are more than 6 packages

## 0.6
- Each ISP has its own sign-in link (`/<username>`, or a subdomain with your own domain)
- Works properly on Vercel: exported app, one shared database connection, live graphs kept in the database
- Sections open at once from the last data; main lists load together
- "What's new" section, bottom bar on phones, new landing page and sign-in screens
- Honeycomb portal uses the normal font
- New settings: `POLL_SECONDS`, `BASE_DOMAIN`, `TIME_ZONE`
- New ISP usernames use letters, numbers and dashes

## 0.5
- Captive portal: eight designs with live preview, your own heading and instruction steps
- One row per customer: entries with the same device or the same IP on a router are merged
- A new connection from the same IP replaces the old one
- Pages switch at once, buttons react to every tap, smaller downloads
- Browser pop-ups replaced with confirmation boxes inside the page
- ISP activity log no longer shows admin actions
- Shorter Help pages

## 0.4
- One upload/download field, duration list with custom entry, number of devices, Hotspot/PPPoE tabs
- Routers managed on one page; hotspot sharing switch; PPPoE only on cable ports
- Live usage graph per user, usage history and Analytics
- A device's new connection replaces its old one
- Admin billing packages, ISP subscription statement and payment records
- Optional remote Winbox through a WireGuard hub

## 0.3
- Port setup page: choose Hotspot and PPPoE ports; unticked ports keep open internet
- Router management page; link command hidden behind Re-provision
- PPPoE home clients with their own packages, renew, suspend and expiry

## 0.2
- Landing page, new sign-in pages and captive portal design
- Sidebar dashboards for admin and ISP
- Packages with price, duration and speed limits
- Voucher codes with printing
- Admin can open any ISP dashboard and add packages to any or all ISPs
- Customers list with device blocking, activity log, business and portal settings
- Captive portal shows success, leaves the sign-in screen and offers reconnect

## 0.1
- Staff and ISP portals, free test plan, MikroTik link

## Not built yet
Online payments (M-Pesa), SMS and WhatsApp, automatic PPPoE invoices, invoices, expenses, support tickets, staff roles, RADIUS.
