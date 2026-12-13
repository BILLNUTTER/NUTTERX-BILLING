# API reference

JSON in and out. Admin and ISP calls need `Authorization: Bearer <token>`. Errors are `{ "error": "..." }`.

## Public
- `GET /api/public` - contact details for the landing page

## Admin `/api/staff`
- `POST /login` `{ key, username, password }`
- `GET /overview`, `/isps`, `/routers`, `/sessions`, `/logs`, `/system`
- `POST /isps`, `PATCH /isps/:id`, `DELETE /isps/:id`, `POST /isps/:id/login`
- `GET /plans`, `POST /plans`, `PUT /plans/:id`, `DELETE /plans/:id`
- `GET /isps/:id/statement`, `POST /isps/:id/payments` `{ amount, note }`
- `POST /sessions/:id/disconnect`

## ISP `/api/isp`
- `POST /login` `{ username, password }`
- `GET /me`, `/overview`, `/packages`, `/vouchers`, `/routers`, `/sessions`, `/customers`, `/logs`
- `POST /packages`, `PUT /packages/:id`, `DELETE /packages/:id`
- `POST /vouchers` `{ package, count }`, `DELETE /vouchers/:id`
- `POST /routers`, `PUT /routers/:id/sharing` `{ allow }`, `POST /routers/:id/remote`, `PUT /routers/:id/ports` `{ ports: [{ name, hotspot, pppoe }] }`, `DELETE /routers/:id`
- `GET /clients`, `POST /clients`, `PUT /clients/:id`, `DELETE /clients/:id`
- `POST /clients/:id/renew`, `POST /clients/:id/suspend` `{ suspended }`
- `POST /sessions/:id/disconnect`, `POST /customers/block` `{ mac, block }` (`mac` may be a comma separated list)
- `PUT /profile`, `/portal`, `/password`
- `PUT /portal` takes `{ theme, color, title, welcome, steps, showSteps, showVoucher }`

Package fields: `type (hotspot|pppoe), name, price, duration (30m|1h|...|12mo|custom), customDuration, speed ("3M/3M"), devices, cooldownMinutes, active`

## Captive portal `/api/portal/:key`
- `GET /?mac=` - branding, packages and any current session
- `POST /connect` `{ package, mac, ip }` - free packages
- `POST /voucher` `{ code, mac, ip }`
- `POST /reconnect` `{ mac, ip }`
- `GET /session/:id`

## Router `/api/router` (secret token in the path)
- `GET /setup/:token`, `/login-page/:token`, `/poll/:token`, `/apply/:token/:id`, `/ack/:token/:id/:ok`
- `POST /report/:token` - ports, resources and signed-in PPPoE users
- `POST /usage/:token`, `/wgkey/:token`

## ISP extras `/api/isp`
- `GET /analytics?days=7&router=`, `/profile-of/hotspot/:id`, `/profile-of/pppoe/:id`, `/subscription`

## Hub
- `GET /api/hub/peers` with header `x-hub-token`
