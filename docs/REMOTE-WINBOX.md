# Remote Winbox

Open a router in Winbox from anywhere, without a public IP on the router. The router keeps a
WireGuard tunnel open to a small "hub" server, and the hub gives each router its own port.

**You need:** a Linux server with a public IP (a small cloud VPS), RouterOS 7 on the router, and the
billing system reachable from that server. This part has not yet been tested on a real server or router.

## 1. Prepare the hub (once)
Copy the `hub` folder to the server and run as root:
```
sh setup-hub.sh
```
It prints the hub's public key. Open UDP port 51820 and TCP ports 20000-20999 in the provider's firewall.

## 2. Tell the billing system
In `.env`, then restart:
```
HUB_HOST=your.server.address
HUB_PUBLIC_KEY=the key printed above
HUB_TOKEN=a long random text (16 characters or more)
```

## 3. Keep the hub in step
On the hub, run every minute (`crontab -e` as root):
```
* * * * * BILLING_URL=https://your-billing-address HUB_TOKEN=the-same-token sh /root/hub/sync.sh
```

## 4. Enable per router
ISP dashboard → Routers → **Enable remote Winbox**. Connect Winbox to the address shown, using the
router's own username and password.

## Safety
The port is reachable from the internet. Use a strong router password and keep RouterOS updated.
If you know where you will connect from, limit ports 20000-20999 to those addresses in the hub's firewall.
