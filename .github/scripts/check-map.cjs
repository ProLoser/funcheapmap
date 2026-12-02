const { appendFileSync, mkdirSync } = require('node:fs')
const { chromium } = require('playwright')

const mapPath = process.argv[2] === '19hz' ? '/19hz/' : '/'
const mapUrl = new URL(mapPath, process.env.MAP_BASE_URL || 'https://funcheapsfmap.com')
const peerUrl = new URL(mapPath === '/' ? '/19hz/' : '/', mapUrl)
async function checkMap(page) {
  let mapsError
  let feed
  page.on('response', response => {
    const url = new URL(response.url())
    if (url.origin === 'https://api.apify.com' && /^\/v2\/datasets\/[^/]+\/items$/.test(url.pathname)) feed = response
  })
  page.on('console', message => {
    const match = message.text().match(/Google Maps JavaScript API error: (\w+)/)
    if (match) mapsError = match[1]
  })

  const response = await page.goto(mapUrl.href, { waitUntil: 'domcontentloaded', timeout: 25000 })
  if (!response?.ok()) throw new Error(`Site returned HTTP ${response?.status() ?? 'unknown'}`)

  let mapProblem
  try {
    await page.waitForFunction(() => {
      const count = Number(document.querySelector('output[name="countEvents"]')?.textContent)
      return count > 0 || document.querySelector('#event-feed-status:not([hidden])')
    }, null, { timeout: 20000 })
    const count = Number(await page.locator('output[name="countEvents"]').textContent())
    if (count > 0) {
      await page.locator('#map-canvas .gm-style').waitFor({ timeout: 5000 })
      console.log(`Default view shows ${count} upcoming events`)
    } else {
      mapProblem = 'The default map view shows zero upcoming events'
    }
  } catch {
    mapProblem = 'The map did not finish loading its events'
  }

  if (mapsError || await page.locator('#map-canvas .gm-err-container').count()) {
    throw new Error(`Google Maps failed to load${mapsError ? ` (${mapsError})` : ''}`)
  }
  if (!feed) throw new Error('The map did not receive a response from its public Apify dataset')
  if (!feed.ok()) throw new Error(`Public Apify dataset returned HTTP ${feed.status()}`)
  const events = await feed.json().catch(() => undefined)
  if (!Array.isArray(events) || !events.length) throw new Error('The public Apify dataset returned zero event rows')
  console.log(`Public Apify dataset returned ${events.length} rows`)
  if (mapProblem) throw new Error(mapProblem)

  const record = mapPath === '/' ? 'FUNCHEAP' : '19HZ'
  const status = await page.request.get(`https://api.apify.com/v2/key-value-stores/proloser~event-map-feeds/records/${record}`, { timeout: 15000 })
  if (!status.ok()) throw new Error(`Apify feed status returned HTTP ${status.status()}`)
  const { datasetId, checkedAt } = await status.json()
  const age = Date.now() - Date.parse(checkedAt)
  const maximumAgeDays = mapPath === '/' ? 7 : 9
  if (!Number.isFinite(age) || age > maximumAgeDays * 86400000) throw new Error(`Apify has not reported a healthy feed in ${maximumAgeDays} days`)
  if (!new URL(feed.url()).pathname.endsWith(`/datasets/${datasetId}/items`)) throw new Error('The map loaded a different dataset than the one Apify published')

  const switchLink = page.locator('.map-switch a')
  if (new URL(await switchLink.getAttribute('href'), mapUrl).href !== peerUrl.href) {
    throw new Error('The map switch does not link to the other map')
  }
  await switchLink.hover()
  await page.locator('.map-switch span').waitFor({ state: 'visible', timeout: 5000 })
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const page = await browser.newPage({ timezoneId: 'America/Los_Angeles' })
  try {
    await checkMap(page)
  } catch (error) {
    mkdirSync('map-check', { recursive: true })
    await page.screenshot({ path: 'map-check/failure.png', timeout: 5000 }).catch(() => {})
    throw error
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  const message = error.message.split('\n')[0]
  console.error(message)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `reason=${message}\n`)
  process.exitCode = 1
})
