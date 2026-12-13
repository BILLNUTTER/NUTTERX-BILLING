# NUTTERX BILLING SYSTEM (version 0.5)

Hotspot billing for internet providers using MikroTik routers.
Node.js + Express + MongoDB backend, plain JavaScript frontend (no build step).

## Pages
| Address | What it is |
|---|---|
| `/` | Public landing page |
| `/isp` | ISP sign in and dashboard |
| `/?billing=nutterxtech` | Admin (staff) sign in and dashboard. The key comes from `.env` |
| `/portal.html?r=...` | Captive portal shown to WiFi customers |

## Quick start
```
npm install
npm start
```
You need a `.env` file first. Copy `.env.example` to `.env`, or reuse the one from version 0.1.

## Upgrading
1. Stop the old server (Ctrl+C).
2. Unzip this version into a **new** folder.
3. Copy your old `.env` into it. The zip does not contain a `.env`, so yours is safe.
4. Run `npm install` (this version adds one package), then `npm start`.

Your data stays in the database. A router linked earlier keeps working and does not need the command again.
To choose its ports, open Routers → Change ports.
In the admin portal, create your billing packages and assign them to existing ISPs.

## Documentation
- [Setup](docs/SETUP.md)
- [Admin guide](docs/ADMIN-GUIDE.md)
- [ISP guide](docs/ISP-GUIDE.md)
- [MikroTik](docs/MIKROTIK.md)
- [Remote Winbox](docs/REMOTE-WINBOX.md)
- [API reference](docs/API.md)
- [Changelog and roadmap](docs/CHANGELOG.md)
