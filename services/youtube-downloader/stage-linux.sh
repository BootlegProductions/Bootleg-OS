#!/usr/bin/env bash
# Stage only. This installs the service, but never starts a public tunnel.
set -euo pipefail
umask 077

unit_name=bootleg-downloader.service
unit_path="/etc/systemd/system/$unit_name"
target=/opt/bootleg-downloader
health=http://127.0.0.1:47833/health
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"

if [[ -e "$unit_path" || -e "$target" ]]; then
    echo 'A downloader installation already exists. Nothing was overwritten.' >&2
    exit 1
fi
if curl -fsS --max-time 2 "$health" >/dev/null 2>&1; then
    echo 'Port 47833 already serves an app. Nothing was changed.' >&2
    exit 1
fi
if [[ "$(df -Pm . | awk 'NR==2 {print $4}')" -lt 2048 ]]; then
    echo 'Need at least 2 GiB free for staging.' >&2
    exit 1
fi
case "$(uname -m)" in
    x86_64) arch=x64; extractor=yt-dlp_linux ;;
    aarch64) arch=arm64; extractor=yt-dlp_linux_aarch64 ;;
    *) echo 'No portable runtime configured for this CPU.' >&2; exit 1 ;;
esac

download() {
    curl -fsSL --proto '=https' --proto-redir '=https' --max-time 150 "$1" -o "$2"
}
archive="node-v24.24.0-linux-$arch.tar.xz"
node_release='https://nodejs.org/dist/v24.24.0'
download "$node_release/$archive" "$archive"
download "$node_release/SHASUMS256.txt" SHASUMS256.txt
grep -F "  $archive" SHASUMS256.txt | sha256sum --check -
tar -xf "$archive"
node="$scratch/${archive%.tar.xz}/bin/node"

yt_release='https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12'
download "$yt_release/$extractor" "$extractor"
download "$yt_release/SHA2-256SUMS" SHA2-256SUMS
grep -E "[[:space:]]\\*?${extractor}$" SHA2-256SUMS | sha256sum --check -
chmod u+x "$extractor"
"$scratch/$extractor" --version
PATH="/usr/lib/jellyfin-ffmpeg:$PATH" command -v ffmpeg >/dev/null
PATH="/usr/lib/jellyfin-ffmpeg:$PATH" command -v ffprobe >/dev/null

source='https://raw.githubusercontent.com/BootlegProductions/Bootleg-OS/a4473a810d1a49921e99ebaee41184f442194096/services/youtube-downloader'
for file in server.mjs test.mjs public.test.mjs; do
    download "$source/$file" "$file"
done
"$node" --test test.mjs public.test.mjs

cat > "$unit_name" <<'BOOTLEG_UNIT'
[Unit]
Description=Bootleg OS public downloader (loopback origin)
Wants=network-online.target
After=network-online.target

[Service]
DynamicUser=yes
WorkingDirectory=/opt/bootleg-downloader
Environment=BOOTLEG_PUBLIC_MODE=1
Environment=ALLOWED_ORIGINS=https://bootlegproductions.github.io
Environment=PORT=47833
Environment=PATH=/opt/bootleg-downloader/bin:/usr/lib/jellyfin-ffmpeg:/usr/local/bin:/usr/bin
Environment=TMPDIR=/tmp
Environment=XDG_CACHE_HOME=/tmp/cache
Environment=HOME=/nonexistent
ExecStart=/opt/bootleg-downloader/bin/node /opt/bootleg-downloader/server.mjs
NoNewPrivileges=yes
ProtectHome=yes
ProtectSystem=strict
PrivateDevices=yes
TemporaryFileSystem=/tmp:rw,nosuid,nodev,size=384M,mode=1777
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
UMask=0077
CPUQuota=60%
MemoryMax=768M
TasksMax=32
Restart=on-failure
RestartSec=5s
TimeoutStopSec=10s

[Install]
WantedBy=multi-user.target
BOOTLEG_UNIT

printf '\nThis will install a separate systemd service under /opt and start it on localhost.\n'
printf 'It will not start a tunnel, enable startup on reboot or modify Jellyfin.\n'
read -r -p 'Type stage to continue with sudo: ' confirmed < /dev/tty
[[ "$confirmed" == stage ]] || exit 0

sudo install -d -m 0755 "$target/bin"
sudo install -m 0755 "$node" "$target/bin/node"
sudo install -m 0755 "$extractor" "$target/bin/yt-dlp"
sudo install -m 0644 server.mjs "$target/server.mjs"
sudo install -m 0644 "$unit_name" "$unit_path"
sudo systemctl daemon-reload
started=no
if sudo systemctl start "$unit_name"; then
    started=yes
fi
if [[ "$started" != yes ]] || ! curl -fsS --retry 5 --retry-connrefused --max-time 4 "$health"; then
    sudo systemctl stop "$unit_name"
    echo "Local startup failed. Check: sudo journalctl -u $unit_name -n 15 --no-pager" >&2
    exit 1
fi
printf '\nDownloader staged on localhost. Nothing was published. Jellyfin state: '
systemctl is-active jellyfin || true
printf 'Stop only the downloader with: sudo systemctl stop %s\n' "$unit_name"
