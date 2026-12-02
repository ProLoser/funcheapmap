# [FunCheapSF Mapper](https://proloser.github.io/funcheapmap/)
A map of FunCheapSF events

Apify crawls the event sources on its own schedule. Each map reads its own public dataset from Apify.

[![Screenshot](https://proloser.github.io/funcheapmap/screenshot.png)](https://proloser.github.io/funcheapmap/)

Latest version has a button to quickly add events to your calendar of choice
<img width="741" alt="Screenshot 2024-08-05 at 1 38 18 PM" src="https://github.com/user-attachments/assets/14fcbafa-13b7-447e-9f1e-d018c191983c">

## Setup

### Local development

Serve the static files on port 8000.

```bash
python -m http.server
```

Open `/` for FunCheap or `/19hz/` for 19hz. FunCheap reads its long-lived dataset by ID. The 19hz map follows the `19HZ` record in the public Apify store `proloser~event-map-feeds` to a fresh dataset. GitHub Actions supplies the other browser configuration in deployed builds and PR previews.

### GitHub Pages Deployment

The **Deploy** workflow publishes `main` to `gh-pages`.

Add repository secrets under **Settings → Secrets and variables → Actions**.

- `GOOGLE_TOKEN` configures Google Maps for both sites.
- `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` configure the 19hz player. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
- `SENTRY_DSN` configures browser error reporting.

### Event map health

**Check event maps** runs every Monday at 16:17 UTC, after a successful Pages deployment, and on demand. It checks that each map can read its public dataset anonymously and receive event rows. Chromium verifies Google Maps, the default upcoming event count, and the switch link. A failed check opens or updates a GitHub issue for that map with the error and a link to the logs and screenshot. A passing check closes the issue. Assign the issue to GitHub Copilot when you want it to investigate.

### Apify event feeds

The `event-map-feeds` Actor uses the root Dockerfile and `apify/main.cjs`. Apify supplies the Actor’s API token at runtime. The site reads the public datasets and feed status without a token.

- **FunCheap** runs the Actor with `{"mode":"funcheap"}` on the existing three-day cadence. It discovers new WordPress posts, skips IDs and URLs already archived, and sends the new links to Cheerio Scraper using the saved task’s extraction code. [The reference extraction script](crawler.js) lives in this repository. The Actor appends valid event rows to **FunCheapSF Events** and records a successful discovery even when no new events are found.
- **19hz** keeps the existing scheduled CSV task and its fresh dataset on each run. Add an Actor-to-Actor integration on successful task completion with `{"mode":"19hz","runId":"{{resource.id}}"}`. The publisher checks the output before updating the public `19HZ` record. Run the publisher once with `{"mode":"19hz"}` to initialize the pointer from the latest successful import.

Before switching the FunCheap schedule, confirm the new Actor can append to the existing dataset. Schedule a single FunCheap run at a time so concurrent runs cannot append the same post. The browser health check uses each feed's status record to detect stale data, including when a scraper returns no rows or stops running.
