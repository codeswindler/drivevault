# Going live on a VPS (drivevault.choicenetworks.ke)

This runs DriveVault on one Ubuntu server that already hosts other sites behind nginx.
DriveVault adds its own containers and one nginx site; it does not change the other sites.

## What runs

| Container | Reachable from | Notes |
| --- | --- | --- |
| portal (nginx + web app) | `127.0.0.1` only, on the first free port from 8480 | the server's nginx proxies HTTPS traffic here |
| api | private Docker network | `NODE_ENV=production`, demo data off, API docs off |
| worker (notification jobs) | private Docker network | records jobs; sends nothing until an SMS provider is added |
| mysql 8.4 | private Docker network | data in the `drivevault_mysql-data` volume; TLS required |
| rabbitmq, redis | private Docker network | events and shared rate limits |

All secrets are generated on the server into `deploy/vps/.env.production` (mode 600, git-ignored).

## Before you start

- DNS: `drivevault.choicenetworks.ke` points at the server (it already does).
- The server has Docker Engine with the Compose plugin, nginx and certbot.
- About 2 GB of free RAM and 10 GB of free disk.

## First install (on the server)

```bash
sudo mkdir -p /var/www/drivevault && sudo chown "$USER" /var/www/drivevault
git clone https://github.com/codeswindler/drivevault.git /var/www/drivevault
cd /var/www/drivevault
./deploy/vps/install.sh        # asks for the owner email
```

The script builds the images, starts the containers, checks health, adds the nginx site,
requests the Let's Encrypt certificate and schedules a daily backup. At the end it says
where the temporary owner password is; you must change it at first sign-in.

## Updates

```bash
cd /var/www/drivevault && ./deploy/vps/install.sh
```

## After the first sign-in

1. Change the owner password (forced), then create staff accounts under Users.
2. Settings > M-Pesa connection: enter the production Daraja keys, set the public address
   to `https://drivevault.choicenetworks.ke`, then press "Register callbacks".
3. Settings > Lending rules: check rates, limits and the paybill number.

## Backups

`deploy/vps/backup.sh` runs daily at 02:30 and keeps 14 days in `~/drivevault-backups`.
Copy them off the server as well; a backup on the same disk doesn't survive losing the server.
Restore instructions are at the top of the script. Test a restore before relying on it.

## Useful commands

```bash
cd /var/www/drivevault
C="docker compose --env-file deploy/vps/.env.production -f docker-compose.prod.yml"
$C ps              # status
$C logs -f api     # API logs (no message bodies, phone numbers or secrets are logged)
$C restart worker
```

## Known limits

- One server: no automatic failover. If the server is down, DriveVault is down.
- Notification jobs are recorded, not delivered, until an SMS/email provider is connected.
