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

The two private Actors have separate builds and use **Limited permissions**. Their resource pickers grant access to the selected datasets and stores for each run. The site reads the public datasets and feed status without a token.

- **FunCheap** uses the root Dockerfile and [apify/main.cjs](apify/main.cjs). Select **FunCheapSF Events** as the archive, **FunCheapSF Crawl State** as the private state store, and **Event Map Feeds** as the status store. Set the `FUNCHEAP_GOOGLE_TOKEN` secret on this Actor. It runs on the existing schedule, discovers new WordPress posts, skips archived IDs and URLs, and reuses archived coordinates for known venues. It extracts events with [apify/crawler.js](apify/crawler.js) and records successful discovery even when there are no new events.
- **19hz** keeps its scheduled stock CSV Actor and a fresh dataset on each run. Its successful-run integration starts the private Actor built from [apify/19hz](apify/19hz). Pass the completed run as `resource` and select **Event Map Feeds** as `feedStatusStore`. The publisher reads a sample anonymously before updating the `19HZ` record, so a failed or empty run leaves the previous feed in place.

Before switching the FunCheap schedule, confirm the new Actor can append to the existing dataset. Schedule a single FunCheap run at a time so concurrent runs cannot append the same post. The browser health check uses each feed's status record to detect stale data, including when a scraper returns no rows or stops running.

For an archived FunCheap event whose date and time came from the past-event notice, start a one-off Actor run with the same storage selections and set `repairUrl` to the event URL. The Actor appends the corrected row, and the map uses it for that URL. Leave `repairUrl` blank on the scheduled task.
