# Bootleg OS

[Bootleg OS](https://bootlegproductions.github.io/Bootleg-OS/) is the Bootleg Productions portfolio, blog and browser app collection. The public site is served from the root of the `main` branch by GitHub Pages.

For a quick review of recent site updates, see the [changelog](CHANGELOG.md).

## Work on the site

Run a local web server from the repository root. For example, if Python is installed:

```sh
python -m http.server 8000
```

Open `http://localhost:8000/`. Keep `.nojekyll` at the root. The HTML, CSS, JavaScript and checked-in bundles can be published as-is; no site-wide build step is needed.

- `index.html` is the homepage; `applications.html` lists the apps. Keep the skip link and focusable `main-content` target together when copying a site page.
- `404.html` uses project-root links so recovery works even from a missing nested page.
- `project-pages/` contains case studies. For new blog posts, use the [article template and publishing guide](blog-pages/README.md).
- `css/style.css` holds shared styles. App and article styles live in their own stylesheets under `css/`.
- `js/boots.js`, `js/boots-state.js` and `js/boots-frames.js` handle the site helper.
- `js/gallery-data.js` and `js/project-media-data.js` index portfolio media. See [AGENTS.md](AGENTS.md) for formatting and image-popup conventions.

## Add portfolio media

Put new files in the appropriate folder under `assets/gallery/` or `assets/project-media/`. On Windows, run [tools/refresh-content.bat](tools/refresh-content.bat) from your checkout to regenerate the two media indexes. Review the generated changes before committing; if you are editing an index by hand, keep the file paths relative and check the Gallery and relevant project page.

The captions and ordering for the Gallery’s Selected Artwork folder live in `js/gallery-selected.js` so they aren’t lost when the generated index is refreshed.

## Maintain the apps

- The [Archive Link Scraper](archive-scraper.html) uses Internet Archive directly in the browser. The [standalone Python version](tools/archive-link-scraper/README.md) is separate.
- [Image Tools](utilities.html) runs locally in the browser. The [model notes](assets/models/README.txt) record the cutout model sources and licensing.
- [Pixel Studio](tools/pixel-studio/README.md) has its own build instructions for updating the checked-in browser bundle.
- The [YouTube Downloader](youtube-downloader.html) uses the no-account online pilot by default, with `?local=1` for the Windows Bootleg Helper. The [service notes](services/youtube-downloader/README.md) cover setup. The [Yarn Downloader](yarn-downloader.html) uses the browser companion offered on its page. The old [YouTube Render setup archive](downloads/Bootleg-YouTube-Service.zip) is retained for reference, not required for the live site.
- The [large-video Windows helper](tools/video-compressor/README.md) and [G4TCH arcade preview](demos/g4tch-arcade/README.md) have their own documentation.

## Publish and verify

Commit only the intended changes and push to `main` when ready to publish. After GitHub Pages finishes, open the affected live page and test the actual change. For shared styles or scripts, spot-check Home, Gallery, an article and mobile navigation. For an app change, try its key action and check its output. If you move the site to another domain, update absolute canonical and social URLs, including the sitemap.


### Optional traffic analytics

The shared shell can load Cloudflare Web Analytics on the published Bootleg OS site. This does not backfill old traffic or count clients that block beacons. For setup and verification, see [Traffic Analytics](docs/TRAFFIC-ANALYTICS.md).
