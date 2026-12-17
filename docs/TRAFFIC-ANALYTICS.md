# Bootleg OS traffic analytics

This setup is for the existing GitHub Pages site. No DNS changes or Cloudflare proxy needed.

1. In an authenticated owner’s account open [Cloudflare Web Analytics](https://dash.cloudflare.com/?to=/:account/web-analytics). Follow the [manual non-proxied setup](https://developers.cloudflare.com/web-analytics/get-started/) for the hostname `bootlegproductions.github.io`.
2. In the site’s Web Analytics snippet copy just the public **token**. Set `token` in [traffic-analytics.js](../js/traffic-analytics.js) to that value. Never use a private API key. An empty or invalid token does nothing.
3. Deploy with GitHub Pages. The homepage, apps and nested project pages using the shared app shell should load the Cloudflare beacon. Open them and navigate away in a test browser with no privacy signal or blocker, then allow time for the dashboard. Verify a separate visit lands under `/Bootleg-OS/`, including a nested path. Do not use that dashboard to count Bootleg Broadcast unless it is independently instrumented and filtered by its own path.
4. Use the footer’s **Traffic privacy** link, opt out and re-open the homepage. Verify that neither the Cloudflare script nor RUM request is made. Check GPC/DNT and a nested iframe likewise. The contact/privacy page, local copies, and pages outside the Bootleg OS published path do not load the beacon.
5. If disabling, clear the token and disable that site in the dashboard if you need immediate collection shutdown while caches refresh.

Reports estimate browser visits, not unique known individuals. They are not a public counter. Cloudflare currently does not log UTM query strings; use its referrer and page-path filters. No affiliate click tracking or custom event recording is included.

The default settings require no local storage write; an opt-out uses one browser flag on the GitHub Pages origin. It persists only in the current browser unless GPC/DNT is set elsewhere. If visitors deny access to local storage, collection fails closed. Ads and fingerprinting are outside this setup.
