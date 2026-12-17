# NUTTERX BILLING SYSTEM (version 0.15.2)

Hotspot billing for internet providers using MikroTik routers.
Node.js + Express + MongoDB backend, plain JavaScript frontend (no build step).

## Pages
| Address | What it is |
|---|---|
| `/` | Public landing page |
| `/isp` | Finds an ISP's own sign-in page |
| `/?billing=nutterxtech` | Admin (staff) sign in and dashboard. The key comes from `.env` |
| `/<username>` | One ISP's own sign-in page |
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
4. Run `npm install`, then `npm start`. On Vercel, upload or push this version and redeploy; see [Hosting on Vercel](docs/VERCEL.md).

Your data stays in the database. A router linked earlier keeps working and does not need the command again.
After the router links you are taken to its settings page to choose ports (later: Routers → Change router settings).
In the admin portal, create your billing packages and assign them to existing ISPs.

## Documentation
- [Hosting on Vercel](docs/VERCEL.md)
- [Setup](docs/SETUP.md)
- [Admin guide](docs/ADMIN-GUIDE.md)
- [ISP guide](docs/ISP-GUIDE.md)
- [MikroTik](docs/MIKROTIK.md)
- [Remote Winbox](docs/REMOTE-WINBOX.md)
- [API reference](docs/API.md)
- [Changelog and roadmap](docs/CHANGELOG.md)
