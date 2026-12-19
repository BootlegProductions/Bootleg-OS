#!/usr/bin/env bash
# Run from EggTower's ordinary terminal. Fixture tests use no real media.
set -euo pipefail
umask 077

scratch=$(mktemp -d "${TMPDIR:-/tmp}/bootleg-smoke.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"

repo='https://raw.githubusercontent.com/BootlegProductions/Bootleg-OS/cb2bb64cc6eefbc8e738e16244d2954935ded1e5/services/youtube-downloader'
download() {
    curl --fail --show-error --silent --location --proto '=https' \
        --proto-redir '=https' --max-time 120 "$1" --output "$2"
}

if ! command -v node >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0] < 24 ? 1 : 0)'; then
    case "$(uname -m)" in
        x86_64) arch=x64 ;;
        aarch64) arch=arm64 ;;
        *) echo "No portable Node build configured for $(uname -m)." >&2; exit 1 ;;
    esac

    archive="node-v24.24.0-linux-$arch.tar.xz"
    release='https://nodejs.org/dist/v24.24.0'
    download "$release/$archive" "$archive"
    download "$release/SHASUMS256.txt" SHASUMS256.txt
    grep -F "  $archive" SHASUMS256.txt | sha256sum --check -
    tar -xf "$archive"
    export PATH="$scratch/${archive%.tar.xz}/bin:$PATH"
fi

for file in server.mjs test.mjs public.test.mjs; do
    download "$repo/$file" "$file"
done

node --version
node --test test.mjs public.test.mjs
