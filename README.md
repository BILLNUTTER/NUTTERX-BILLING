# NUTTERX BILLING SYSTEM (version 0.2)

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

## Upgrading from version 0.1
1. Stop the old server (Ctrl+C).
2. Unzip this version into a **new** folder.
3. Copy your old `.env` into it. The zip does not contain a `.env`, so yours is safe.
4. Run `npm install`, then `npm start`.

Your ISPs and routers stay in the database. Each ISP's old test plan becomes a package.
Routers do not need the command pasted again. Pasting it again is safe if speed limits do not apply.

## Documentation
- [Setup](docs/SETUP.md)
- [Admin guide](docs/ADMIN-GUIDE.md)
- [ISP guide](docs/ISP-GUIDE.md)
- [MikroTik](docs/MIKROTIK.md)
- [API reference](docs/API.md)
- [Changelog and roadmap](docs/CHANGELOG.md)
