# Bootleg Helper

## Windows setup

Download **Bootleg Helper** from the [Yarn](https://bootlegproductions.github.io/Bootleg-OS/yarn-downloader.html) or [YouTube](https://bootlegproductions.github.io/Bootleg-OS/youtube-downloader.html) page. Open the downloaded setup and choose **I**. Setup downloads Node.js, yt-dlp and FFmpeg, checks their SHA-256 digests and installs under your Windows account. The helper starts immediately and at your next sign-in. Run setup again and choose **U** to uninstall.

The browser connects to the helper at `127.0.0.1:47832`. The helper accepts download jobs from the Bootleg OS GitHub Pages origin.

## Developer test

Use Node.js 24 or newer and run `node local-helper.mjs`. The YouTube flow also needs current yt-dlp and FFmpeg on PATH. Run `node --test test.mjs yarn-sequence.test.mjs` for the service and archive fixture checks.

Yarn returns one ZIP with numbered MP4s and marks the starting clip START. It stops if Yarn refuses access. YouTube takes individual completed videos you own or have permission to download, up to 30 minutes and 250 MB.

## Public browser preview (disabled by default)

The existing Windows helper remains the default. This preview runs without site accounts. A visitor enters a single supported YouTube link and confirms the download is permitted. That confirmation is not a licence check. Review [YouTube’s terms](https://www.youtube.com/t/terms) before making the public endpoint generally available; do not pass browser cookies or attempt to bypass a provider refusal.

- Public mode is enabled with `BOOTLEG_PUBLIC_MODE=1`. It binds only to loopback and requires `ALLOWED_ORIGINS`. The included example systemd unit uses port 47833, a dedicated unprivileged account, private capped scratch space, and CPU/memory limits. Adjust the trusted system Node.js path and check current memory, disk and Jellyfin load before installation. Do not run as root or expose this raw port.
- Public limits: one processing job, up to three retained job records, two simultaneous file transfers, eight new jobs per rolling hour across all visitors, 10-minute completed clips, 720p MP4 or MP3, and an 80 MiB finished-file ceiling. Completed links expire after about ten minutes. Preserve the 384 MiB scratch cap, since separate input tracks and merged output coexist briefly. This is a small demonstration service, not an unlimited downloader.
- Use a dedicated HTTPS hostname and forward only to this loopback service. Do not forward Jellyfin or open router ports. Set a per-client edge submission limit, keep API responses uncached, and turn off the tunnel or service if it affects Jellyfin. Allowed browser origins are not authentication and are not a substitute for edge limits. Keep Node.js, yt-dlp, FFmpeg and the tunnel current.
- Keep `js/download-config.js` blank until the HTTPS origin is staged and tested. Test a permitted clip, an invalid URL, a busy slot, file cleanup, Safari over mobile data and resource isolation while Jellyfin is playing. Only then point the Bootleg OS page at the public hostname. Rollback: clear the config and stop the public tunnel/service; the Windows helper still works as before.
