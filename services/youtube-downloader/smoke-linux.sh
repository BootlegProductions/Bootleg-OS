#!/usr/bin/env bash
# Optional --real: run one authorised clip through the public backend locally.
set -euo pipefail
umask 077
mode=${1:-}
if [[ -n "$mode" && "$mode" != "--real" ]]; then
    echo "Usage: bash smoke-linux.sh [--real]" >&2
    exit 2
fi

scratch=$(mktemp -d "${TMPDIR:-/tmp}/bootleg-smoke.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
export TMPDIR="$scratch"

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
if [[ "$mode" != "--real" ]]; then
    exit 0
fi

read -r -p 'Paste a permitted YouTube clip URL (under 10 minutes): ' BOOTLEG_TEST_URL < /dev/tty
if [[ -z "$BOOTLEG_TEST_URL" ]]; then
    echo 'No URL entered. Real media check skipped.'
    exit 0
fi
read -r -p 'Type yes to confirm you are permitted to download this clip: ' confirmed < /dev/tty
if [[ "$confirmed" != yes ]]; then
    echo 'Real media check skipped.'
    exit 0
fi
export BOOTLEG_TEST_URL

if ! command -v ffmpeg >/dev/null && [[ -x /usr/lib/jellyfin-ffmpeg/ffmpeg ]]; then
    export PATH="/usr/lib/jellyfin-ffmpeg:$PATH"
fi
command -v ffmpeg >/dev/null
command -v ffprobe >/dev/null

case "$(uname -m)" in
    x86_64) extractor=yt-dlp_linux ;;
    aarch64) extractor=yt-dlp_linux_aarch64 ;;
    *) echo 'No portable yt-dlp binary configured for this CPU.' >&2; exit 1 ;;
esac

upstream='https://github.com/yt-dlp/yt-dlp/releases/latest/download'
download "$upstream/$extractor" "$extractor"
download "$upstream/SHA2-256SUMS" SHA2-256SUMS
grep -E "[[:space:]]\\*?${extractor}$" SHA2-256SUMS | sha256sum --check -
chmod u+x "$extractor"
export YTDLP="$scratch/$extractor"
"$YTDLP" --version

nice -n 10 node --input-type=module <<'BOOTLEG_REAL_CHECK'
import {once} from 'node:events';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {createService, youtubeURL} from './server.mjs';

const url = youtubeURL(process.env.BOOTLEG_TEST_URL);
const server = createService({publicMode: true}).listen(0, '127.0.0.1');
await once(server, 'listening');
const api = 'http://127.0.0.1:' + server.address().port;
const request = (path, options = {}) =>
    fetch(api + path, {...options, signal: AbortSignal.timeout(20_000)});
let id;

try {
    const health = await request('/health');
    if (!health.ok || !(await health.json()).ready) throw Error('Health check failed.');
    console.log('Public service answered /health on localhost.');
    const started = await request('/jobs', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({url, format: 'mp4', quality: '720', authorized: true})
    });
    const job = await started.json();
    if (started.status !== 202) throw Error(job.error || 'Job was not accepted.');
    id = job.id;

    const deadline = Date.now() + 130_000;
    while (Date.now() < deadline) {
        const response = await request('/jobs/' + id);
        const result = await response.json();
        if (!response.ok || ['failed', 'cancelled'].includes(result.status)) {
            throw Error(result.error || 'Download did not finish.');
        }
        if (result.status === 'ready') {
            const file = await request('/jobs/' + id + '/file');
            const bytes = Buffer.from(await file.arrayBuffer());
            if (!file.ok || !bytes.length || bytes.length > 80 * 1024 * 1024) {
                throw Error('The file response was empty or outside the preview limits.');
            }
            await writeFile('preview-check.mp4', bytes);
            const json = execFileSync('ffprobe', [
                '-v', 'error', '-show_entries', 'stream=codec_type,height:format=duration',
                '-of', 'json', 'preview-check.mp4'
            ], {encoding: 'utf8', timeout: 10_000});
            const media = JSON.parse(json);
            const video = media.streams.find(stream => stream.codec_type === 'video');
            const seconds = Number(media.format.duration);
            if (!video || video.height > 720 || !Number.isFinite(seconds) || seconds <= 0 || seconds > 601) {
                throw Error('Downloaded file does not meet the preview video limits.');
            }
            console.log('Real clip passed: ' + video.height + 'p, ' +
                seconds.toFixed(1) + ' seconds, ' + (bytes.length / 1048576).toFixed(1) + ' MiB.');
            break;
        }
        await sleep(900);
    }
    if (Date.now() >= deadline) throw Error('The real clip test timed out.');
} finally {
    if (id) await request('/jobs/' + id, {method: 'DELETE'}).catch(() => {});
    await new Promise(resolve => {
        server.close(resolve);
        server.closeIdleConnections();
    });
    console.log('Preview server stopped.');
}
BOOTLEG_REAL_CHECK
