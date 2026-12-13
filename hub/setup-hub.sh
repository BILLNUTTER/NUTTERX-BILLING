#!/bin/sh
# Run once, as root, on a Linux server (Ubuntu/Debian) that has a public IP.
set -e
apt-get update && apt-get install -y wireguard iptables curl
umask 077
mkdir -p /etc/wireguard
[ -f /etc/wireguard/hub.key ] || wg genkey > /etc/wireguard/hub.key
cat > /etc/wireguard/wg0.conf <<CONF
[Interface]
PrivateKey = $(cat /etc/wireguard/hub.key)
Address = 10.99.0.1/16
ListenPort = 51820
CONF
echo 'net.ipv4.ip_forward=1' > /etc/sysctl.d/99-nutterx.conf
sysctl -p /etc/sysctl.d/99-nutterx.conf
systemctl enable --now wg-quick@wg0
echo "Put this in the billing server's .env as HUB_PUBLIC_KEY:"
wg pubkey < /etc/wireguard/hub.key
