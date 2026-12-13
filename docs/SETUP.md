# Setup

## Requirements
- Node.js 18 or newer
- MongoDB (Community Server on your computer, or a MongoDB Atlas cluster)
- A MikroTik router with the hotspot package

## Settings (`.env`)
| Name | Meaning |
|---|---|
| `PORT` | Port the server listens on (3000) |
| `MONGODB_URI` | Database connection string |
| `PUBLIC_URL` | Address routers and phones use, e.g. `http://192.168.88.254:3000`. Never `localhost` |
| `STAFF_PORTAL_KEY` | The value after `/?billing=` |
| `STAFF_USERNAME`, `STAFF_PASSWORD` | Admin login |
| `JWT_SECRET` | Long random text that signs logins |
| `DEFAULT_TEST_MINUTES` | Length of the free package given to a new ISP |
| `CONTACT_PHONE`, `CONTACT_EMAIL` | Optional, shown on the landing page |

Restart the server after changing `.env`. If your computer's IP address changes, update `PUBLIC_URL`
and paste the router command again.

## Windows firewall
In an administrator Command Prompt:
```
netsh advfirewall firewall add rule name="Nutterx" dir=in action=allow protocol=TCP localport=3000
```

## Before real customers
- Host on a server with a domain name and **HTTPS**. Over plain HTTP, passwords and router tokens can be read on the network.
- Change `STAFF_PASSWORD`.
- Back up the database regularly (`mongodump`).
