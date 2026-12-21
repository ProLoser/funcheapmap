const { load } = require('cheerio')
const extractEvent = require('./crawler.js')

const site = 'https://sf.funcheap.com'

async function request(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), ...options })
  if (!response.ok && !(options.allowMissing && response.status === 404)) {
    throw new Error(`${new URL(url).pathname} returned HTTP ${response.status}`)
  }
  return response
}

async function apify(path, method = 'GET', body = undefined, allowMissing = false) {
  const response = await request(`https://api.apify.com/v2/${path}`, {
    method,
    redirect: 'error',
    headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    allowMissing
  })
  if (response.status === 404) return undefined
  const content = await response.text()
  return content ? JSON.parse(content) : undefined
}

function resourceId(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9]+$/i.test(value)) throw new Error(`Select a valid ${label}`)
  return value
}

function canonicalPage(address) {
  const url = new URL(address)
  if (!['sf.funcheap.com', 'funcheapsf.com', 'www.funcheapsf.com'].includes(url.hostname)) {
    throw new Error('WordPress returned a link outside FunCheap')
  }
  return `${site}${url.pathname.replace(/\/+$/, '')}/`
}

async function getArchiveKeys(dataset) {
  const urls = new Set()
  const ids = new Set()
  const malformedUrls = new Set()
  const validUrls = new Set()
  const geometryByLocation = new Map()
  const limit = 1000
  for (let offset = 0; ; offset += limit) {
    const items = await apify(`datasets/${dataset}/items?clean=true&fields=url,postId,location,geometry,date,time&limit=${limit}&offset=${offset}`)
    for (const item of items) {
      if (item.url) {
        const url = canonicalPage(item.url)
        urls.add(url)
        if (item.date === 'Top Picks' && item.time === 'Want to see our') malformedUrls.add(url)
        else if (Number.isFinite(Date.parse(item.date))) validUrls.add(url)
      }
      if (item.postId) ids.add(item.postId)
      if (item.location && Number.isFinite(item.geometry?.lat) && Number.isFinite(item.geometry?.lng)) {
        geometryByLocation.set(item.location, item.geometry)
      }
    }
    if (items.length < limit) return { urls, ids, geometryByLocation, malformedUrls, validUrls }
  }
}

async function discoverPosts(after, before, page) {
  const endpoint = new URL('/wp-json/wp/v2/posts', site)
  endpoint.search = new URLSearchParams({ after, before, page, per_page: 50, orderby: 'date', order: 'asc', _fields: 'id,link' })
  const response = await request(endpoint)
  const posts = await response.json()
  const totalPages = Number(response.headers.get('X-WP-TotalPages'))
  if (!Array.isArray(posts) || !Number.isInteger(totalPages) || !response.headers.has('X-WP-TotalPages') || posts.length > 50) {
    throw new Error('WordPress returned invalid post pagination')
  }
  return { posts, totalPages }
}

async function readEvent(url, googleToken, geometryByLocation) {
  const response = await request(url)
  const $ = load(await response.text())
  return extractEvent({ $, request: { url }, googleToken, geometryByLocation, log: console })
}

async function repairEvent(address, dataset, archive, googleToken) {
  const url = canonicalPage(address)
  if (!archive.malformedUrls.has(url)) throw new Error('This URL has no archived past-event selector error')
  if (archive.validUrls.has(url)) return
  const event = await readEvent(url, googleToken, archive.geometryByLocation)
  if (!event?.title || !event.date || !Number.isFinite(event.geometry?.lat) || !Number.isFinite(event.geometry?.lng)) {
    throw new Error('The repaired event still has incomplete data')
  }
  await apify(`datasets/${dataset}/items`, 'POST', event)
  console.log(`Appended a corrected record for ${new URL(url).pathname}`)
}

async function refreshFunCheap(input) {
  const googleToken = process.env.FUNCHEAP_GOOGLE_TOKEN
  if (!googleToken) throw new Error('Set FUNCHEAP_GOOGLE_TOKEN on the Actor')
  const dataset = resourceId(input.archiveDataset, 'FunCheap archive')
  const archive = await getArchiveKeys(dataset)
  if (input.repairUrl) return repairEvent(input.repairUrl, dataset, archive, googleToken)
  const stateStore = resourceId(input.crawlStateStore, 'crawl state store')
  const statusStore = resourceId(input.feedStatusStore, 'feed status store')
  const statePath = `key-value-stores/${stateStore}/records/DISCOVERY`
  const previous = await apify(statePath, 'GET', undefined, true)
  const startedAt = new Date().toISOString()
  const after = previous?.through ?? input.startAfter ?? '2026-11-16T00:00:00Z'
  if (!Number.isFinite(Date.parse(after)) || Date.parse(after) >= Date.parse(startedAt)) throw new Error('Invalid FunCheap discovery window')
  const { urls, ids, geometryByLocation } = archive
  let page = 1
  let totalPages
  const posts = new Map()
  do {
    const batch = await discoverPosts(after, startedAt, page)
    totalPages = batch.totalPages
    for (const post of batch.posts) {
      if (!Number.isInteger(post.id) || typeof post.link !== 'string') throw new Error('WordPress post is missing its ID or link')
      const url = canonicalPage(post.link)
      if (!ids.has(post.id) && !urls.has(url)) posts.set(url, post.id)
    }
    page++
  } while (page <= totalPages)

  let appended = 0
  let skippedGeometry = 0
  for (const [url, postId] of posts) {
    if (ids.has(postId)) continue
    const event = await readEvent(url, googleToken, geometryByLocation)
    if (!event?.title || !event.date) continue
    if (!Number.isFinite(event.geometry?.lat) || !Number.isFinite(event.geometry?.lng)) {
      console.warn(`Could not geocode ${new URL(url).pathname}`)
      skippedGeometry++
      continue
    }
    await apify(`datasets/${dataset}/items`, 'POST', { ...event, postId })
    ids.add(postId)
    appended++
  }
  console.log(`Inspected ${posts.size} new posts and appended ${appended} events`)
  if (skippedGeometry) throw new Error(`Could not geocode ${skippedGeometry} events; the discovery window will be retried`)
  await apify(`key-value-stores/${statusStore}/records/FUNCHEAP`, 'PUT', { datasetId: dataset, checkedAt: startedAt })
  await apify(statePath, 'PUT', { through: startedAt })
}

async function main() {
  if (!process.env.APIFY_TOKEN || !process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID) throw new Error('Run this code on Apify')
  const input = await apify(`key-value-stores/${process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID}/records/INPUT`, 'GET', undefined, true) ?? {}
  await refreshFunCheap(input)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
