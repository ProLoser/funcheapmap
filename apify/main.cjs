const site = 'https://sf.funcheap.com'
const funCheapDataset = 'HrOvdaIqz1iy9GNF5'
const funCheapTask = 'proloser~funcheapsf-cheerio-scraper-task'
const latest19hzTask = 'proloser~19hz-csv-crawler'
const pointerStore = 'event-map-feeds'
const crawlStore = 'funcheapsf-crawl-state'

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

async function openStore(name, access) {
  const { data } = await apify(`key-value-stores?name=${name}`, 'POST')
  if (data.generalAccess !== access) await apify(`key-value-stores/${data.id}`, 'PUT', { generalAccess: access })
  return data.id
}

function canonicalPage(address) {
  const url = new URL(address)
  if (!['sf.funcheap.com', 'funcheapsf.com', 'www.funcheapsf.com'].includes(url.hostname)) {
    throw new Error('WordPress returned a link outside FunCheap')
  }
  return `${site}${url.pathname.replace(/\/+$/, '')}/`
}

async function getArchiveKeys() {
  const urls = new Set()
  const ids = new Set()
  const limit = 1000
  for (let offset = 0; ; offset += limit) {
    const items = await apify(`datasets/${funCheapDataset}/items?clean=true&fields=url,postId&limit=${limit}&offset=${offset}`)
    for (const item of items) {
      if (item.url) urls.add(canonicalPage(item.url))
      if (item.postId) ids.add(item.postId)
    }
    if (items.length < limit) return { urls, ids }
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

async function scrapeFunCheap(posts) {
  if (!posts.size) return []
  const task = (await apify(`actor-tasks/${funCheapTask}`)).data
  const input = await apify(`actor-tasks/${funCheapTask}/input`)
  const startUrls = [...posts.keys()].map(url => ({ url }))
  const { data: started } = await apify(`acts/${task.actId}/runs?build=version-3`, 'POST', {
    ...input,
    startUrls,
    linkSelector: '',
    requestQueueName: '',
    datasetName: '',
    keyValueStoreName: '',
    maxPagesPerCrawl: 0,
    maxResultsPerCrawl: 0
  })
  let run = started
  while (['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'].includes(run.status)) {
    run = (await apify(`actor-runs/${run.id}?waitForFinish=20`)).data
  }
  if (run.status !== 'SUCCEEDED') throw new Error(`FunCheap Cheerio Scraper ended with status ${run.status}`)
  const counts = run.statusMessage?.match(/Total (\d+) requests: (\d+) succeeded, (\d+) failed/i)
  if (counts && (Number(counts[2]) < posts.size || Number(counts[3]) > 0)) {
    throw new Error(`FunCheap Cheerio Scraper did not process all ${posts.size} post URLs`)
  }
  const events = await apify(`datasets/${run.defaultDatasetId}/items?clean=true`)
  return events.flatMap(event => {
    if (!event.title || !event.date || !Number.isFinite(event.geometry?.lat) || !Number.isFinite(event.geometry?.lng)) return []
    const postId = posts.get(canonicalPage(event.url))
    if (!postId) throw new Error('Cheerio Scraper returned an event outside the requested post list')
    return [{ ...event, postId }]
  })
}

async function refreshFunCheap(input) {
  const stateStore = await openStore(crawlStore, 'RESTRICTED')
  const statePath = `key-value-stores/${stateStore}/records/DISCOVERY`
  const previous = await apify(statePath, 'GET', undefined, true)
  const startedAt = new Date().toISOString()
  const after = previous?.through ?? input.startAfter ?? '2026-11-16T00:00:00Z'
  if (!Number.isFinite(Date.parse(after)) || Date.parse(after) >= Date.parse(startedAt)) throw new Error('Invalid FunCheap discovery window')
  const { urls, ids } = await getArchiveKeys()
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

  const events = await scrapeFunCheap(posts)
  for (const event of events) {
    if (ids.has(event.postId)) continue
    await apify(`datasets/${funCheapDataset}/items`, 'POST', event)
    ids.add(event.postId)
  }
  const publicStore = await openStore(pointerStore, 'ANYONE_WITH_NAME_CAN_READ')
  await apify(`key-value-stores/${publicStore}/records/FUNCHEAP`, 'PUT', { datasetId: funCheapDataset, checkedAt: startedAt })
  await apify(statePath, 'PUT', { through: startedAt })
  console.log(`Inspected ${posts.size} new posts and found ${events.length} events`)
}

async function publish19hz(input) {
  const task = (await apify(`actor-tasks/${latest19hzTask}`)).data
  const run = input.runId
    ? (await apify(`actor-runs/${encodeURIComponent(input.runId)}`)).data
    : (await apify(`actor-tasks/${latest19hzTask}/runs/last?status=SUCCEEDED`)).data
  if (run.actorTaskId !== task.id || run.status !== 'SUCCEEDED') throw new Error('Expected a successful 19hz CSV task run')
  const datasetId = run.defaultDatasetId
  const sample = await apify(`datasets/${datasetId}/items?clean=true&fields=title,venue,date&limit=50`)
  if (!sample.some(row => row.title && row.venue && /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun): /.test(row.date ?? ''))) {
    throw new Error('The 19hz dataset contains no event rows in its first page')
  }
  const store = await openStore(pointerStore, 'ANYONE_WITH_NAME_CAN_READ')
  const pointer = `key-value-stores/${store}/records/19HZ`
  const previous = await apify(pointer, 'GET', undefined, true)
  if (previous && Date.parse(previous.checkedAt) >= Date.parse(run.finishedAt)) return
  await apify(`datasets/${datasetId}`, 'PUT', { generalAccess: 'ANYONE_WITH_ID_CAN_READ' })
  await apify(pointer, 'PUT', { datasetId, checkedAt: run.finishedAt })
  console.log('Published the latest 19hz dataset pointer')
}

async function main() {
  if (!process.env.APIFY_TOKEN || !process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID) throw new Error('Run this code on Apify')
  const input = await apify(`key-value-stores/${process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID}/records/INPUT`, 'GET', undefined, true) ?? {}
  if (input.mode === 'funcheap') await refreshFunCheap(input)
  else if (input.mode === '19hz') await publish19hz(input)
  else throw new Error('Set mode to funcheap or 19hz')
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
