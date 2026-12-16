# Hosting on Vercel

## Settings (Project → Settings → Environment Variables)
| Name | Value |
|---|---|
| `MONGODB_URI` | Your MongoDB Atlas connection string |
| `PUBLIC_URL` | `https://nutterx-billing.vercel.app` (your real address, no slash at the end) |
| `STAFF_PORTAL_KEY`, `STAFF_USERNAME`, `STAFF_PASSWORD`, `JWT_SECRET` | As in `.env.example`, with your own strong values |
| `POLL_SECONDS` | Optional, see below |
| `TIME_ZONE` | Optional, default `Africa/Nairobi` |

Redeploy after changing a setting. In Atlas, Network Access must allow Vercel to connect.

## Speed
Every page needs the database. Put the Vercel function region (Project → Settings → Functions)
and the Atlas cluster in the **same or a nearby region**. A far apart pair makes every click slow.

## ISP sign-in links
Each ISP signs in at `PUBLIC_URL/<username>`, for example `https://nutterx-billing.vercel.app/nutterx`.

`nutterx.nutterx-billing.vercel.app` cannot be made on a free `vercel.app` address. For subdomains:
1. Buy a domain and add it to the project, with the wildcard `*.yourdomain.com`
   (Vercel needs to manage DNS for the certificate; see Vercel's wildcard domain guide).
2. Set `BASE_DOMAIN=yourdomain.com` and `PUBLIC_URL=https://yourdomain.com`, then redeploy.
3. Routers linked with the old address need **Re-provision**.

ISPs are then at `https://nutterx.yourdomain.com`. The `/nutterx` links keep working.

## Plan limits (check these before selling)
- Vercel's terms limit the free Hobby plan to personal or non-commercial use. A paying billing business needs a paid plan or another host.
- Each router asks the server for work all the time. At the default 5 seconds that is roughly
  650,000 requests a month per router. Hobby includes 1,000,000, so two routers would pass it.
- `POLL_SECONDS=15` lowers this to roughly 300,000, but connecting a customer takes up to 15 seconds.
  Routers use a new value only after **Re-provision**.
- Open dashboards and customers' phones add more requests.

## Not yet proven
The build has been checked locally with Vercel's build tool. The captive portal served from an HTTPS
address has not been tested with a real MikroTik walled garden.

## Speed
- Put the Vercel function region and the MongoDB Atlas cluster in the same region (Frankfurt is a good choice for Kenya).
- The first request after a quiet period is slower, because the app has to start.
- Routers linked before version 0.9 get the direct login page after **Change router settings → Save and apply**.
