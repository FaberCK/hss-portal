# Local server setup, step by step (LAN, Ubuntu 24.04 LTS)

A complete walkthrough for running the portal on a server **inside the company network**,
opened by its LAN address (e.g. `https://192.168.1.50`) or an internal host name. It
starts with an empty machine and ends with users signing in. For a server on the
internet, use [vps-setup.md](vps-setup.md) and [operations.md](operations.md) instead.

How it differs from an internet server:

- **HTTPS with the portal's own certificate.** The portal works only over HTTPS: its
  sign-in cookies are HTTPS-only, and the page loads its styles and scripts over HTTPS.
  Public certificate authorities (Let's Encrypt) cannot certify a LAN address, so the web
  server (Caddy) runs its own small certificate authority, and every PC that uses the
  portal trusts its root certificate once (step 13).
- **Deployed by hand from a PC in the LAN.** GitHub cannot reach a machine inside your
  network, so releases are installed with two commands from a PC (step 12). The server
  still downloads the portal's images from GitHub's registry, so it needs **outgoing**
  internet access. Nothing needs to reach it from the internet.

Plan for two to three hours. Copy every command exactly; lines starting with `#` inside a
code block are comments.

## 0. What you need

- **A machine for the server:** a PC, a small server, or a virtual machine (Hyper-V,
  Proxmox, VMware) with at least 2 CPU cores, 4 GB RAM and 40 GB disk, connected to the
  LAN by cable if possible.
- **Outgoing internet access** from the server (Ubuntu updates, Docker, the portal's
  images on `ghcr.io`).
- **A PC in the same LAN** with Git for Windows and a checkout of the repository.
- **The repository on GitHub with a published release** (a pushed `v...` tag; the
  workflow's "Push images to GHCR" job publishes `ghcr.io/<owner>/hss-portal-api` and
  `-web`). See operations.md section 3.
- **An SMTP account** reachable from the server (the company mail server or a mail
  provider). The portal sends invitations and password-reset links by e-mail; without
  working mail no one can be invited.
- **A USB stick** (2 GB+) to install Ubuntu, unless the server is a virtual machine.

In the examples:

| Placeholder      | Replace with                                                            |
| ---------------- | ----------------------------------------------------------------------- |
| `192.168.1.50`   | the server's fixed LAN address (step 2)                                 |
| `192.168.1.0/24` | your LAN's address range (first three numbers of the address + `.0/24`) |
| `hss_admin`      | your admin user name on the server                                      |
| `<owner>`        | the GitHub user or organization that owns the repository, lower case    |
| `v1.2.0`         | the release you install                                                 |

Where commands run:

- **[PC]** your Windows PC. Commands are for **PowerShell** unless marked **Git Bash**.
  Git Bash treats `\` as a special character: write paths as `~/.ssh/...` there.
- **[Server]** the server, after logging in with `ssh`.

## 1. Install Ubuntu Server 24.04 LTS

1. **[PC]** Download **Ubuntu Server 24.04 LTS** from https://ubuntu.com/download/server
   (an `.iso` file). For a virtual machine, attach the ISO to the new VM and skip to 3.
2. Write it to the USB stick with **Rufus** (https://rufus.ie) or **balenaEtcher**
   (all data on the stick is erased), plug it into the server and boot from it (usually
   F12, F11 or Esc at power-on opens the boot menu).
3. In the installer, accept the defaults except:
   - **Network:** leave DHCP for now; write down the address it shows (step 2 fixes it).
   - **Storage:** "Use an entire disk" (this erases the disk).
   - **Profile:** your name, server name (e.g. `portal-srv`), user name `hss_admin` and a
     strong password (you need it for `sudo`).
   - **SSH:** tick **Install OpenSSH server**.
   - **Featured server snaps:** select **none**. In particular **not** `docker`: the
     snap version is not supported (step 7 installs Docker properly).
4. When it says "Installation complete", choose **Reboot now** and remove the USB stick.

Log in on the server's screen as `hss_admin` and show its address:

```sh
ip -4 addr show scope global
```

The address after `inet` (e.g. `192.168.1.50/24`) is the server's current address.

## 2. Give the server a fixed address

The address goes into the certificate, the e-mail links and every bookmark: it must not
change. Choose one of:

- **Recommended: a reservation in the router** (DHCP reservation / static lease). Find
  the server's network card address (MAC) with `ip link` (the `link/ether` value of the
  cable interface, e.g. `enp1s0`) and reserve the current address for it in the router's
  admin page. Nothing changes on the server.
- **A static address on the server** (when you cannot change the router). Pick a free
  address outside the router's DHCP range, then **[Server]**:

  ```sh
  ls /etc/netplan/          # e.g. 50-cloud-init.yaml
  ip route | grep default   # "default via 192.168.1.1 dev enp1s0": gateway and interface
  ```

  Replace the content of that file (`sudo nano /etc/netplan/50-cloud-init.yaml`) with
  your values (spaces, not tabs; the indentation matters):

  ```yaml
  network:
    version: 2
    ethernets:
      enp1s0:
        dhcp4: false
        addresses: [192.168.1.50/24]
        routes:
          - to: default
            via: 192.168.1.1
        nameservers:
          addresses: [192.168.1.1]
  ```

  Apply it with `sudo netplan try`: it reverts by itself after 120 seconds unless you
  press Enter, so a mistake cannot lock you out. Then
  `sudo chmod 600 /etc/netplan/*.yaml`.

**Optional, recommended: an internal host name.** If the network has its own DNS (Active
Directory, the router's "local DNS"), add a name such as `portal.company.lan` pointing at
`192.168.1.50` and use that name wherever this guide writes `192.168.1.50` in
`SITE_ADDRESS`, `APP_URL` and the browser. Users get a readable address, and the server
can later move to another IP without new certificates. Check from **[PC]**:
`Resolve-DnsName portal.company.lan`.

## 3. SSH key and first remote log-in

From now on you work from your PC. **[PC]** create a key once (skip if
`$HOME\.ssh\id_ed25519` already exists):

```powershell
ssh-keygen -t ed25519 -C "hss_admin@portal"
```

Press Enter for the file location and choose a passphrase. Copy the public key to the
server (it asks for `hss_admin`'s password once; answer `yes` to the fingerprint
question):

```powershell
Get-Content $HOME\.ssh\id_ed25519.pub | ssh hss_admin@192.168.1.50 "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

Log in; it must ask only for the key's passphrase, not the account password:

```powershell
ssh hss_admin@192.168.1.50
```

## 4. Update the system

**[Server]**:

```sh
sudo apt update
sudo apt -y full-upgrade
sudo apt -y install ca-certificates curl gnupg ufw unattended-upgrades
sudo timedatectl set-timezone Europe/Warsaw
timedatectl                                   # "System clock synchronized: yes"
sudo dpkg-reconfigure -plow unattended-upgrades   # answer "Yes"
sudo reboot
```

If a screen asks which configuration file to keep, keep the local version. If the clock
is not synchronized, the network blocks NTP: ask for the company's time server and set
`NTP=<server>` in `/etc/systemd/timesyncd.conf`, then `sudo systemctl restart
systemd-timesyncd` (certificates fail with a wrong clock).

Log in again after a minute.

## 5. Lock down SSH

Keys only, no passwords, no root. **Keep your current session open** while testing.
**[Server]**:

```sh
sudo tee /etc/ssh/sshd_config.d/00-hardening.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
sudo sshd -t && sudo systemctl restart ssh
```

**[PC]** in a **second** window: `ssh hss_admin@192.168.1.50` must still log you in.
Only then close the first window. If you lock yourself out, log in on the server's own
screen and fix the file.

## 6. Firewall: LAN only

Allow SSH and the portal only from your LAN. **Allow SSH before enabling.** **[Server]**:

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.1.0/24 to any port 22 proto tcp
sudo ufw allow from 192.168.1.0/24 to any port 80,443 proto tcp
sudo ufw allow from 192.168.1.0/24 to any port 443 proto udp
sudo ufw enable          # answer "y"
sudo ufw status verbose
```

If users reach the portal through a VPN or from other subnets, add a rule per range.

> Ports published by Docker bypass `ufw`, so the LAN-only rules above do **not** limit
> the portal's ports 80/443: anyone who can route to the server reaches them. In a normal
> office LAN that is the same group of machines. Never forward ports 80/443 from the
> router to this server: it is not built for direct internet exposure (no public
> certificate).

## 7. Install Docker Engine and the Compose plugin

Required: Docker Engine **25+** and Compose plugin **v2.20+**, from Docker's own
repository (not Ubuntu's `docker.io`, not the snap). **[Server]**:

```sh
# Old or conflicting packages ("not installed" messages are fine).
for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
  sudo apt-get -y remove "$pkg"
done

# Docker's signing key; the fingerprint must be 9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88.
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
gpg --show-keys /etc/apt/keyrings/docker.asc
```

Stop if the fingerprint differs. Otherwise:

```sh
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker version --format 'Engine {{.Server.Version}}'
sudo docker compose version
sudo docker run --rm hello-world
```

Expected: Engine 25 or newer, Compose v2.20 or newer, and "Hello from Docker!".

> **Behind a company proxy?** If `curl` or `docker run` time out, the network requires a
> proxy. Ask for its address and follow Docker's "Configure the daemon to use a proxy"
> documentation (a `systemd` drop-in with `HTTPS_PROXY`), and set the same for `apt` in
> `/etc/apt/apt.conf.d/95proxy`.

Docker is not updated automatically; update it monthly (the portal pauses for about a
minute):

```sh
sudo apt update && sudo apt -y install --only-upgrade docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

## 8. The `deploy` account and the portal folder

The portal is installed and run by a separate account that can use Docker but has no
`sudo`. **[Server]**:

```sh
sudo adduser --disabled-password --gecos '' deploy
sudo usermod -aG docker deploy
sudo install -d -m 750 -o deploy -g deploy /opt/hss-portal
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
sudo cp ~/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

This gives `deploy` your own key. Test from **[PC]**:

```powershell
ssh deploy@192.168.1.50 "docker ps"
```

It must print an empty table (`CONTAINER ID   IMAGE ...`).

To work as `deploy` on the server: `sudo -iu deploy`, then `cd /opt/hss-portal`;
`exit` returns to `hss_admin`. (`cd /home/deploy` as `hss_admin` is refused on purpose.)

## 9. Access to the portal's images

The images on GitHub's registry are private like the repository. **[PC]** on GitHub:
avatar → **Settings** → **Developer settings** → **Personal access tokens** → **Tokens
(classic)** → **Generate new token (classic)**; note `hss-portal LAN server`, an
expiration (put a reminder in your calendar), scope **only `read:packages`**. Copy the
token.

**[Server]** as `deploy`:

```sh
sudo -iu deploy
read -rs GHCR_TOKEN          # paste the token (right-click), Enter; nothing is shown
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u <github user> --password-stdin
unset GHCR_TOKEN
```

Expected: `Login Succeeded`. Keep the token in your password manager.

## 10. Copy the deployment files

**[PC]** in **Git Bash**, in the repository folder (Windows PowerShell corrupts binary
data piped between programs, so use Git Bash for this command):

```sh
tar czf - .env.example docker-compose.yml docker-compose.prod.yml docker/caddy/Caddyfile scripts \
  | ssh deploy@192.168.1.50 'tar xzf - -C /opt/hss-portal && chmod +x /opt/hss-portal/scripts/*.sh'
```

## 11. Configuration (`.env`)

**[Server]** as `deploy`, in `/opt/hss-portal`. Start from the template and generate the
secrets (only letters and digits, so nothing breaks the database address):

```sh
cd /opt/hss-portal
cp .env.example .env && chmod 600 .env
pw=$(openssl rand -hex 32)
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$pw/; s#^DATABASE_URL=.*#DATABASE_URL=postgresql://portal:$pw@postgres:5432/portal?schema=public#" .env
sed -i "s/^JWT_ACCESS_SECRET=.*/JWT_ACCESS_SECRET=$(openssl rand -hex 48)/" .env
unset pw
nano .env
```

In `nano`, change these lines (**Ctrl+O**, Enter saves; **Ctrl+X** exits):

| Line                                                    | Value                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `SITE_ADDRESS`                                          | `192.168.1.50` (or `portal.company.lan`). **Never leave `:80`**                 |
| `APP_URL`                                               | `https://192.168.1.50` (exactly the same host as `SITE_ADDRESS`)                |
| `CADDY_HTTP_PORT`                                       | **delete the line** (the portal must use ports 80/443)                          |
| `SMTP_HOST`, `SMTP_PORT`                                | your mail server, e.g. `smtp.company.pl` and `587`                              |
| `SMTP_USER`, `SMTP_PASS`                                | the mail account (empty if the server accepts mail from the LAN without log-in) |
| `SMTP_FROM`                                             | e.g. `"VaultDesk <portal@company.pl>"`, an address the mail server may send as  |
| `SEED_SUPERADMIN_EMAIL`                                 | the first administrator's real e-mail                                           |
| `SEED_SUPERADMIN_PASSWORD`                              | a one-time password, 16+ characters (changed at the first sign-in)              |
| `SEED_SUPERADMIN_EID`                                   | the first administrator's login name (5–10 letters/digits), e.g. `ADMIN01`      |
| `ENABLE_DEMO_SUBSYSTEM`                                 | `false`                                                                         |
| `IMAGE_REGISTRY`                                        | `ghcr.io/<owner>` (lower case)                                                  |
| `IMAGE_TAG`                                             | **delete the line** (the deploy script manages it)                              |
| `MAILPIT_UI_PORT`, `POSTGRES_HOST_PORT`                 | **delete the lines** (development only)                                         |
| `DEFAULT_LOCALE`, `ENABLED_LOCALES`, `DEFAULT_TIMEZONE` | e.g. `pl`, `en,pl`, `Europe/Warsaw`                                             |

Leave `POSTGRES_USER`, `POSTGRES_DB` (`portal`) and the generated values as they are;
`ACME_EMAIL` is not used on a LAN server. Check:

```sh
grep -E '^(SITE_ADDRESS|APP_URL|IMAGE_REGISTRY|CADDY_|IMAGE_TAG)' .env
grep -E '^(POSTGRES_PASSWORD|DATABASE_URL)=' .env    # the same 64-character value in both
```

The first must show only `SITE_ADDRESS`, `APP_URL` and `IMAGE_REGISTRY`. Save a copy of
`.env` in your password manager: without it the installation cannot be rebuilt.

## 12. Install a release

**[PC]** in Git Bash:

```sh
ssh deploy@192.168.1.50 'cd /opt/hss-portal && SMOKE_CURL_OPTS=-k scripts/deploy.sh v1.2.0'
```

The script downloads the images, updates the database, starts everything and tests the
site. `SMOKE_CURL_OPTS=-k` lets the test accept the portal's own certificate. It ends
with `ok   API ready`, `ok   login page` and `deployed v1.2.0`. If it fails:

```sh
ssh deploy@192.168.1.50 'cd /opt/hss-portal && scripts/compose.sh ps && scripts/compose.sh logs --tail 80 migrate api web caddy'
```

## 13. Trust the portal's certificate on the PCs

Caddy created its certificate authority on the first start. Until a PC trusts it, the
browser shows "Your connection isn't private". **[PC]** in Git Bash, fetch the root
certificate:

```sh
ssh deploy@192.168.1.50 'cd /opt/hss-portal && scripts/compose.sh exec -T caddy cat /data/caddy/pki/authorities/local/root.crt' > caddy-root.crt
```

Install it in **PowerShell as Administrator** (Start → right-click PowerShell → Run as
administrator), in the folder where the file is:

```powershell
Import-Certificate -FilePath .\caddy-root.crt -CertStoreLocation Cert:\LocalMachine\Root
```

Restart the browser and open **https://192.168.1.50**: no warning, padlock shown.

- **Firefox** uses its own list: in `about:config` set `security.enterprise_roots.enabled`
  to `true`, then restart Firefox.
- **Many PCs:** distribute `caddy-root.crt` with a Group Policy (Computer Configuration →
  Windows Settings → Security Settings → Public Key Policies → Trusted Root
  Certification Authorities), or install it per PC as above.
- **Phones/tablets:** open the file on the device and install it as a CA certificate
  (iOS additionally: Settings → General → About → Certificate Trust Settings).

The file is public (no private key); hand it out freely and keep a copy. Caddy renews
the server certificate by itself; the root stays the same as long as Caddy's data volume
exists (never delete Docker volumes, step 16).

## 14. First sign-in

1. Open `https://192.168.1.50` and sign in with `SEED_SUPERADMIN_EID` (or the e-mail)
   and `SEED_SUPERADMIN_PASSWORD`; set your own password when asked.
2. **[Server]** as `deploy`: delete the `SEED_SUPERADMIN_PASSWORD` line from `.env`
   (`nano /opt/hss-portal/.env`).
3. In the admin panel, create the structure and invite users. Check that the invitation
   e-mail arrives: its link must start with `https://192.168.1.50`.

## 15. Backups and cleanup jobs

**[Server]** as `hss_admin`, create the schedule (times in the server's time zone):

```sh
sudo tee /etc/cron.d/hss-portal >/dev/null <<'EOF'
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * deploy cd /opt/hss-portal && scripts/backup.sh >>backups/backup.log 2>&1
15 3 * * * deploy cd /opt/hss-portal && scripts/compose.sh exec -T api node dist/cli/purge-expired.js >/dev/null
EOF
```

Run the first backup by hand to see it work:

```sh
sudo -iu deploy sh -c 'cd /opt/hss-portal && scripts/backup.sh && ls -l backups'
```

Backups stay on the server (`/opt/hss-portal/backups`, 14 days) until you add a copy
elsewhere: **a backup on the same disk does not survive a disk failure.** Either
configure S3-compatible storage (operations.md section 6, `BACKUP_S3_*`), or copy the
folder to a NAS or file server, e.g. nightly from a machine that can reach both. Restore:
operations.md section 6 (`scripts/restore.sh`).

## 16. Day-to-day operation

**A new release** (after a new `v...` tag was published on GitHub), from **[PC]** in Git
Bash, in the repository folder (`git pull` first, so the copied files match the
release):

```sh
tar czf - docker-compose.yml docker-compose.prod.yml docker/caddy/Caddyfile scripts \
  | ssh deploy@192.168.1.50 'tar xzf - -C /opt/hss-portal && chmod +x /opt/hss-portal/scripts/*.sh'
ssh deploy@192.168.1.50 'cd /opt/hss-portal && SMOKE_CURL_OPTS=-k scripts/deploy.sh v1.3.0'
```

The data is kept: a release changes the database only through its new migrations.

**Back to the previous release:**

```sh
ssh deploy@192.168.1.50 'cd /opt/hss-portal && SMOKE_CURL_OPTS=-k scripts/rollback.sh'
```

**Status and logs** (as `deploy`, in `/opt/hss-portal`): `scripts/compose.sh ps`,
`scripts/compose.sh logs --since 1h api`.

**Never run** `scripts/compose.sh down -v`, `docker volume rm`, `docker volume prune` or
`docker system prune --volumes`: they delete the database (and Caddy's certificate
authority, so every PC would need a new root certificate). `scripts/compose.sh down`
without `-v`, restarts and reboots are safe.

Database access, password changes and the other tasks work as in operations.md
(sections 8 and 11); use the LAN address instead of the internet one.

## 17. Troubleshooting

| Symptom                                                                | Cause and fix                                                                                                                                                          |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Your connection isn't private" / `NET::ERR_CERT_AUTHORITY_INVALID`    | The PC does not trust the root certificate yet (step 13), or the browser was not restarted.                                                                            |
| Page without styles, console `ERR_CONNECTION_REFUSED` for `.css`/`.js` | Opened over `http://`, or `SITE_ADDRESS` is still `:80`. Fix `.env` (step 11), then `scripts/compose.sh up -d --wait`; always use `https://`.                          |
| Sign-in does nothing / returns to the login page                       | The page is not on `https://`, or `APP_URL` and the address in the browser differ. Use exactly the address in `APP_URL`.                                               |
| Smoke test fails with a certificate error                              | `SMOKE_CURL_OPTS=-k` missing in front of `scripts/deploy.sh`.                                                                                                          |
| `ERR_CERT_COMMON_NAME_INVALID`                                         | The browser uses another name or IP than `SITE_ADDRESS` (e.g. the IP while `SITE_ADDRESS` is the host name). Use that exact address, or change both lines and restart. |
| The portal is unreachable after a router restart                       | The server's address changed: step 2 (reservation or static address).                                                                                                  |
| `docker login`/`deploy.sh` time out pulling images                     | No outgoing internet from the server, or a proxy is required (step 7).                                                                                                 |
| Invitation e-mails do not arrive                                       | `SMTP_*` settings; see `scripts/compose.sh logs --since 15m api \| grep -i mail`. Check that the mail server accepts the server's address and `SMTP_FROM`.             |
| `bind [127.0.0.1]:<port>: Permission denied` (database tunnel)         | Windows reserves that port; operations.md section 11.                                                                                                                  |

## 18. Checklist

- [ ] The server has a fixed address (or an internal host name) that survives a reboot.
- [ ] `ssh hss_admin@...` and `ssh deploy@...` work with your key; passwords are refused.
- [ ] `sudo ufw status` shows only the LAN rules.
- [ ] Docker Engine 25+ and Compose v2.20+.
- [ ] `.env`: `SITE_ADDRESS` and `APP_URL` use the same host, no `CADDY_`/`IMAGE_TAG`
      lines, a copy in the password manager.
- [ ] `deploy.sh` ended with `deployed v...`.
- [ ] A PC with the root certificate opens `https://<address>` without a warning.
- [ ] The first Super Admin signed in, and `SEED_SUPERADMIN_PASSWORD` was removed.
- [ ] An invitation e-mail arrived.
- [ ] `/etc/cron.d/hss-portal` exists, and the first backup is in `backups/` and copied
      off the server.
