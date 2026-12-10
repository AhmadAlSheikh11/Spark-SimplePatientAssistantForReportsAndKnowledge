#!/bin/sh
# HTTPS for spark44.duckdns.org (Let's Encrypt) + ufw firewall. Run with sudo.
set -e
DOMAIN=spark44.duckdns.org

echo "== Installing certbot"
apt-get update -qq
apt-get install -y -qq certbot python3-certbot-nginx

echo "== Adding domain to nginx site"
grep -q "server_name $DOMAIN" /etc/nginx/sites-available/spark || \
  sed -i "s/server_name _;/server_name $DOMAIN _;/" /etc/nginx/sites-available/spark
nginx -t && systemctl reload nginx

echo "== Getting certificate"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos \
  --register-unsafely-without-email --redirect

echo "== Firewall"
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status verbose

echo "== Auto-renew timer"
systemctl list-timers certbot.timer --no-pager || true
echo HTTPS_DONE
