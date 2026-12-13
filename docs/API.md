# API reference

JSON in and out. Admin and ISP calls need `Authorization: Bearer <token>`. Errors are `{ "error": "..." }`.

## Public
- `GET /api/public` - contact details for the landing page

## Admin `/api/staff`
- `POST /login` `{ key, username, password }`
- `GET /overview`, `/isps`, `/packages`, `/routers`, `/sessions`, `/logs`, `/system`
- `POST /isps`, `PATCH /isps/:id`, `DELETE /isps/:id`, `POST /isps/:id/login`
- `POST /packages` (`isp` = id or `"all"`), `PUT /packages/:id`, `DELETE /packages/:id`
- `POST /sessions/:id/disconnect`

## ISP `/api/isp`
- `POST /login` `{ username, password }`
- `GET /me`, `/overview`, `/packages`, `/vouchers`, `/routers`, `/sessions`, `/customers`, `/logs`
- `POST /packages`, `PUT /packages/:id`, `DELETE /packages/:id`
- `POST /vouchers` `{ package, count }`, `DELETE /vouchers/:id`
- `POST /routers`, `DELETE /routers/:id`
- `POST /sessions/:id/disconnect`, `POST /customers/block` `{ mac, block }`
- `PUT /profile`, `/portal`, `/password`

Package fields: `name, price, durationValue, durationUnit (minutes|hours|days|weeks|months), downMbps, upMbps, cooldownMinutes, active`

## Captive portal `/api/portal/:key`
- `GET /?mac=` - branding, packages and any current session
- `POST /connect` `{ package, mac, ip }` - free packages
- `POST /voucher` `{ code, mac, ip }`
- `POST /reconnect` `{ mac, ip }`
- `GET /session/:id`

## Router `/api/router` (secret token in the path)
- `GET /setup/:token`, `/login-page/:token`, `/poll/:token`, `/ack/:token/:id/:ok`
