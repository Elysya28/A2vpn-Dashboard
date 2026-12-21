# A2vpn Nginx Helper

Host-side helper for Domain Manager after replacing Caddy with Nginx.

The panel container talks to this service over loopback with a shared secret.
The helper only renders validated A2vpn-managed Nginx server blocks, runs
`nginx -t`, reloads Nginx, and obtains/renews validated domain certificates
with Certbot webroot. It does not accept raw Nginx configuration or arbitrary
commands.

Install on the host after installing Nginx and Certbot:

```bash
sudo bash nginx-helper/install.sh /var/lib/a2vpn/.env
```

The installer creates `/etc/a2vpn-nginx-helper.env`, writes the matching
`DOMAIN_NGINX_HELPER_URL` and `DOMAIN_NGINX_HELPER_SECRET` to the panel env
file, and enables `a2vpn-nginx-helper.service`.

Managed Nginx configuration is written to
`/etc/nginx/sites-available/a2vpn-managed.conf`; link it into
`/etc/nginx/sites-enabled/` during host setup. Existing unmanaged sites, such
as `loh2.my.id`, remain separate files and are protected from Domain Manager
conflicts.
