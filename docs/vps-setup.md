# VPS setup, step by step (Ubuntu 24.04 LTS)

A beginner's walkthrough of preparing a fresh **Ubuntu 24.04.5 LTS** server for the portal:
secure log-in, firewall, Docker Engine with the Compose plugin, and the `deploy` account.
It covers the same ground as [operations.md](operations.md) section 1, steps 1–3, in more
detail. When you finish, continue with operations.md section 1, step 4.

A server inside the company network (opened by its LAN address, no public access) has
its own complete guide: [local-vps-setup.md](local-vps-setup.md).

Plan for about an hour. Copy every command exactly. Lines starting with `#` inside a code
block are comments; you don't need to type them.

## 0. What you need

- **A VPS** with Ubuntu 24.04 LTS: at least 2 vCPU, 4 GB RAM and 40 GB disk. You get its
  **IP address** and either a **root password** or an initial user (often `ubuntu`) from
  the provider.
- **A domain name** you control, e.g. `portal.example.com`.
- **Your PC.** Windows 10/11 has `ssh` built in: open **PowerShell** (Start → type
  "PowerShell"). macOS and Linux: open **Terminal**.

In the examples:

| Placeholder          | Replace with                                                             |
| -------------------- | ------------------------------------------------------------------------ |
| `203.0.113.10`       | your VPS's IP address                                                    |
| `portal.example.com` | your portal's host name                                                  |
| `hss_admin`          | the admin user name (to use another: lower case, starting with a letter) |

Where commands run:

- **[PC]** means your own computer (PowerShell or Terminal).
- **[VPS]** means the server, after you have logged in with `ssh`.

**[PC]** commands in this guide are written for **PowerShell**. Git Bash (the `$` prompt
that comes with Git for Windows) treats `\` as a special character, so a path like
`$HOME\.ssh\key` silently becomes `.sshkey` there. In Git Bash, write `~/.ssh/key`
instead, and replace `Get-Content <file> -Raw | Set-Clipboard` with `cat <file> | clip`.

## 1. Point the domain at the server

At your DNS provider, create an **A record**: name `portal` (or whatever host name you
chose), value `203.0.113.10`. If the provider gave the VPS an IPv6 address, also create
an **AAAA record** with it. Do this first: it can take minutes to hours to spread, and the
web server can only get its HTTPS certificate once the name points at the server.

Check from **[PC]** (PowerShell):

```powershell
Resolve-DnsName portal.example.com
```

The answer must show your VPS's IP address.

## 2. Create an SSH key on your PC (once)

An SSH key replaces passwords for logging in to the server. **[PC]**:

```powershell
ssh-keygen -t ed25519 -C "hss_admin@portal"
```

Press Enter to accept the file location. Choose a **passphrase** and remember it; it
protects the key if your PC is stolen. This creates two files in `C:\Users\<you>\.ssh\`:

- `id_ed25519`: the **private** key. Never copy it anywhere or share it.
- `id_ed25519.pub`: the **public** key. This one goes on the server.

Show the public key (you'll paste it in step 4):

```powershell
Get-Content $HOME\.ssh\id_ed25519.pub
```

## 3. First log-in and system update

**[PC]**: log in with what the provider gave you:

```powershell
ssh root@203.0.113.10
```

If the provider gave you a user such as `ubuntu`, use `ssh ubuntu@203.0.113.10` and run
`sudo -i` after logging in.

The first time, `ssh` asks "Are you sure you want to continue connecting?". Type `yes`.
If the provider's panel shows the server's key fingerprint, check that it matches.

You are now **[VPS]** as root (the prompt ends with `#`). Update everything and install the
basic tools:

```sh
apt update
apt -y full-upgrade
apt -y install ca-certificates curl gnupg ufw unattended-upgrades
```

If a purple screen asks which configuration file to keep, choose the default ("keep the
local version currently installed").

Set the time zone (used by the scheduled jobs; the portal itself stores times in UTC):

```sh
timedatectl set-timezone Europe/Warsaw
timedatectl          # "System clock synchronized: yes" must be shown
```

Turn on automatic security updates and confirm with "Yes":

```sh
dpkg-reconfigure -plow unattended-upgrades
```

Restart to load a new kernel, if one was installed:

```sh
reboot
```

Wait a minute, then log in again (`ssh root@203.0.113.10`).

## 4. Your own admin user

Don't work as root every day. **[VPS]** as root, create your user (it asks for a password;
choose a strong one, you'll need it for `sudo`):

```sh
adduser hss_admin
usermod -aG sudo hss_admin
```

Give it your public key. Replace the quoted text with the whole line that `Get-Content`
printed in step 2 (it starts with `ssh-ed25519`):

```sh
install -d -m 700 -o hss_admin -g hss_admin /home/hss_admin/.ssh
echo 'ssh-ed25519 AAAA...your key... hss_admin@portal' >> /home/hss_admin/.ssh/authorized_keys
chown hss_admin:hss_admin /home/hss_admin/.ssh/authorized_keys
chmod 600 /home/hss_admin/.ssh/authorized_keys
```

**Test before going further.** Keep the root window open. Open a **second** PowerShell
window and run:

```powershell
ssh hss_admin@203.0.113.10
```

It must log you in without asking for the account password (it asks only for the key's
passphrase). Then check that `sudo` works:

```sh
sudo whoami          # prints: root
```

Only continue when both work. From now on, use this account and type `sudo` in front of
admin commands.

## 5. Lock down SSH

Now turn off password log-ins and direct root log-ins, so that only SSH keys work.

Ubuntu 24.04 reads the files in `/etc/ssh/sshd_config.d/` in alphabetical order, and **the
first value wins**. Some providers ship a file such as `50-cloud-init.conf` that turns
passwords back on, so give your file a name that sorts first. **[VPS]** as `hss_admin`:

```sh
sudo tee /etc/ssh/sshd_config.d/00-hardening.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
sudo sshd -t && sudo systemctl restart ssh
```

`sshd -t` checks the configuration; if it prints an error, fix the file before
restarting. Check that the settings are in effect:

```sh
sudo sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication)'
```

The expected output is `permitrootlogin no`, `passwordauthentication no` and
`kbdinteractiveauthentication no`.

**Test again in a new window** (`ssh hss_admin@203.0.113.10`) before closing the old one.
`ssh root@203.0.113.10` must now fail with "Permission denied".

If you ever lock yourself out, use the provider's web console ("VNC" or "Console" in the
VPS panel) to log in and repair the file.

## 6. Firewall

Allow only SSH (22) and web traffic (80, and 443 for HTTPS over TCP and HTTP/3 over UDP).
**Allow SSH before enabling the firewall**, or you will cut yourself off. **[VPS]**:

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable          # answer "y"
sudo ufw status verbose
```

The header must read `Default: deny (incoming), allow (outgoing), deny (routed)`.
`deny (routed)` is normal: it concerns traffic forwarded for other machines, and Docker
adds its own forwarding rules. If the list also shows a plain `22/tcp` or `443` (both
protocols) next to the `OpenSSH`, `443/tcp` and `443/udp` rules, those are harmless
duplicates; remove them with `sudo ufw delete allow 22/tcp` and `sudo ufw delete allow 443`.

Many providers also have a firewall in their web panel. If yours does, open the same
ports there too. Ping working while ports 80/443 time out from outside is the typical
sign of a closed panel firewall.

> Ports that Docker publishes bypass `ufw`. That is fine here: the portal publishes only
> Caddy's 80 and 443. Postgres and Redis stay on Docker's internal network. Never add a
> `ports:` entry for them in production.

## 7. Install Docker Engine and the Compose plugin

**Required versions:** Docker Engine **25 or newer** and Docker Compose plugin **v2.20 or
newer**; the scripts use `docker compose ... up --wait`. Use the latest release from
Docker's own package repository. The release was verified with Docker Engine 29 and
Compose 5.

**Don't use the Ubuntu packages** (`docker.io`, `docker-compose`) or the snap: they lag
behind, and the old `docker-compose` (with a hyphen) is a different program.

**Docker already installed** (some providers pre-install it)? Check what is there:

```sh
docker --version
sudo docker compose version
dpkg -l | grep -Ei 'docker|containerd'
```

If `dpkg` lists `docker-ce`, `docker-ce-cli`, `containerd.io` and `docker-compose-plugin`
(Docker's own packages; `docker-ce-rootless-extras` comes with them and is harmless) and
the versions meet the requirement, skip to 7.4. If it lists `docker.io`, or
`snap list docker` shows a snap, start at 7.1.

### 7.1 Remove old or conflicting packages

On a fresh server there is usually nothing to remove; "not installed" messages are fine.
**[VPS]**:

```sh
for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
  sudo apt-get -y remove "$pkg"
done
sudo snap remove docker 2>/dev/null || true
```

### 7.2 Add Docker's package repository

```sh
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
gpg --show-keys /etc/apt/keyrings/docker.asc
```

The last command must show the fingerprint
`9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88`, Docker's official signing key. If
it is different, stop and don't continue.

```sh
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
```

`apt update` must list `https://download.docker.com/linux/ubuntu noble` without errors
(`noble` is the code name of Ubuntu 24.04).

### 7.3 Install

```sh
sudo apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

> **Need one exact version** (e.g. to match another server)? List the available ones with
> `apt-cache madison docker-ce`, then install it, for example:
> `sudo apt -y install docker-ce=<VERSION> docker-ce-cli=<VERSION> containerd.io docker-buildx-plugin docker-compose-plugin`,
> where `<VERSION>` is the full string from the list (like `5:29.1.0-1~ubuntu.24.04~noble`).

### 7.4 Check

```sh
sudo systemctl is-enabled docker     # enabled  (starts at boot)
sudo systemctl is-active docker      # active
sudo docker version --format 'Engine {{.Server.Version}}'
sudo docker compose version
sudo docker run --rm hello-world
```

The Engine version must be 25 or newer, Compose v2.20 or newer, and `hello-world` must
print "Hello from Docker!".

### 7.5 Updating Docker later

Automatic security updates install only Ubuntu's own packages, so Docker isn't updated
automatically. Update it about once a month, at a quiet time. The portal stops for a
minute or so and its containers start again by themselves:

```sh
sudo apt update && sudo apt -y install --only-upgrade docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Afterwards, `cd /opt/hss-portal && scripts/compose.sh ps` (as `deploy`, see step 8) must
show every service `healthy`.

## 8. The `deploy` account and the portal directory

GitHub Actions logs in as this account to deploy. It runs Docker but has **no** `sudo`
and no password, only SSH keys. **[VPS]**:

```sh
sudo adduser --disabled-password --gecos '' deploy
sudo usermod -aG docker deploy
sudo install -d -m 750 -o deploy -g deploy /opt/hss-portal
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
```

> Membership in the `docker` group is as powerful as root. Keep this account for
> deployments only. Don't add `hss_admin` to the `docker` group: use `sudo` or switch to
> `deploy`, as below.

Add two public keys to `/home/deploy/.ssh/authorized_keys`, one per line:

1. **Your own key** (the same line as in step 4), so that you can log in as `deploy`.
2. **The deploy workflow's key**: create it as described in operations.md section 2,
   step 1, and paste the content of `hss_deploy_key.pub`.

```sh
sudo nano /home/deploy/.ssh/authorized_keys
```

In `nano`, paste with a right-click (or **Ctrl+Shift+V** in Windows Terminal; plain Ctrl+V
does not paste), then save with **Ctrl+O** and Enter, and exit with **Ctrl+X**. Then:

```sh
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
sudo ssh-keygen -lf /home/deploy/.ssh/authorized_keys
```

The last command prints one line per key, ending in `(ED25519)`. "is not a public key
file" means a key was broken over several lines while pasting: each key must be one line.

Test from **[PC]**, once per key. `IdentitiesOnly=yes` makes `ssh` use only the key you
name; without it, a broken deploy key goes unnoticed because `ssh` falls back to your own:

```powershell
ssh -o IdentitiesOnly=yes -i $HOME\.ssh\id_ed25519 deploy@203.0.113.10 "docker ps"
ssh -o IdentitiesOnly=yes -i $HOME\.ssh\hss_deploy_key deploy@203.0.113.10 "docker ps"
```

Both must print an empty table header (`CONTAINER ID   IMAGE ...`) without asking for a
password; the second must not ask for a passphrase either. "Permission denied
(publickey)" means that key's `.pub` line is missing from `authorized_keys`.

**Working as `deploy`.** Home folders on Ubuntu 24.04 are private, so as `hss_admin`
`cd /home/deploy` fails with "Permission denied", and `/opt/hss-portal` is closed to
other users too. That is intended: either use `sudo` with the full path
(`sudo nano /opt/hss-portal/.env`), or switch to the account with `sudo -iu deploy`
(prompt `deploy@...`), then `cd /opt/hss-portal`; `exit` returns to `hss_admin`.

> `/opt/hss-portal` starts with a `/`. `~/opt/hss-portal` (the prompt shows
> `~/opt/...`) is a different folder inside your home; the portal never reads it.

## 9. Swap (only for servers with less than 4 GB RAM)

A swap file keeps the server running when memory runs short, for example during an image
pull while everything is up. **[VPS]**:

```sh
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h                  # the "Swap:" line now shows 2.0Gi
```

## 10. Checklist

Before you continue, check every item:

- [ ] `Resolve-DnsName portal.example.com` returns the VPS's IP address.
- [ ] `ssh hss_admin@...` works with the key; `ssh root@...` is refused.
- [ ] `sudo ufw status` shows OpenSSH, 80/tcp, 443/tcp and 443/udp, and nothing else.
- [ ] `sudo docker version` shows Engine 25+; `sudo docker compose version` shows v2.20+.
- [ ] `ssh deploy@... "docker ps"` works from your PC.
- [ ] `/opt/hss-portal` exists and belongs to `deploy`.
- [ ] Automatic security updates are on (`systemctl is-enabled unattended-upgrades`
      prints `enabled`).

## 11. What comes next

Continue in [operations.md](operations.md):

1. **Section 1, step 4:** log in to GitHub's image registry as `deploy`.
2. **Section 1, step 5:** create `/opt/hss-portal/.env`. Copy the template from your
   checkout, **[PC]** in the repository folder:

   ```powershell
   scp .env.example deploy@203.0.113.10:/opt/hss-portal/.env
   ```

   then **[VPS]** as `deploy`: `chmod 600 /opt/hss-portal/.env`,
   `nano /opt/hss-portal/.env`, and fill in the values from the table. Create each random
   secret with `openssl rand -hex 32` and paste it in. `.env.example` holds the
   **development** values: `SITE_ADDRESS=:80` in particular must become your host name,
   or the portal runs without HTTPS and shows an unstyled page (operations.md section 12).

3. **Section 2:** GitHub secrets and variables.
4. **Section 3:** the first deployment.
5. **Section 7:** the scheduled jobs (backup and retention).
