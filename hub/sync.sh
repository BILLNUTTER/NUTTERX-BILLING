#!/bin/sh
# Fetches the list of routers from the billing system and opens one port per router.
# Usage (as root, every minute from cron):  BILLING_URL=https://... HUB_TOKEN=... sh sync.sh
set -e
: "${BILLING_URL:?set BILLING_URL}" "${HUB_TOKEN:?set HUB_TOKEN}"
peers=$(curl -fsS --max-time 20 -H "x-hub-token: $HUB_TOKEN" "$BILLING_URL/api/hub/peers")

iptables -t nat -N NUTTERX 2>/dev/null || true
iptables -t nat -C PREROUTING -j NUTTERX 2>/dev/null || iptables -t nat -A PREROUTING -j NUTTERX
iptables -t nat -C POSTROUTING -o wg0 -j MASQUERADE 2>/dev/null || iptables -t nat -A POSTROUTING -o wg0 -j MASQUERADE
iptables -t nat -F NUTTERX

# remove routers that are no longer listed
for key in $(wg show wg0 peers); do
  echo "$peers" | grep -qF "$key " || wg set wg0 peer "$key" remove
done

echo "$peers" | while read -r key ip port; do
  [ -n "$port" ] || continue
  # accept only well-formed values
  echo "$ip" | grep -Eq '^10\.99\.[0-9]{1,3}\.[0-9]{1,3}$' || continue
  echo "$port" | grep -Eq '^[0-9]{2,5}$' || continue
  wg set wg0 peer "$key" allowed-ips "$ip/32"
  iptables -t nat -A NUTTERX -p tcp --dport "$port" -j DNAT --to-destination "$ip:8291"
done
