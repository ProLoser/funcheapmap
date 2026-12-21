const latest19hzTask = 'hicfow7OjETOgSbzq'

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

async function publish19hz(input) {
  const run = input.resource
  if (run?.actorTaskId !== latest19hzTask || run.status !== 'SUCCEEDED' || !Number.isFinite(Date.parse(run.finishedAt))) {
    throw new Error('Expected a successful 19hz CSV task run')
  }
  const datasetId = resourceId(run.defaultDatasetId, '19hz dataset')
  const endpoint = `https://api.apify.com/v2/datasets/${datasetId}/items?clean=true&fields=title,venue,date&limit=50`
  const sample = await (await request(endpoint)).json()
  if (!sample.some(row => row.title && row.venue && /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun): /.test(row.date ?? ''))) {
    throw new Error('The 19hz dataset contains no event rows in its first page')
  }
  const store = resourceId(input.feedStatusStore, 'feed status store')
  const pointer = `key-value-stores/${store}/records/19HZ`
  const previous = await apify(pointer, 'GET', undefined, true)
  if (previous && Date.parse(previous.checkedAt) >= Date.parse(run.finishedAt)) return
  await apify(pointer, 'PUT', { datasetId, checkedAt: run.finishedAt })
  console.log('Published the latest 19hz dataset pointer')
}

async function main() {
  if (!process.env.APIFY_TOKEN || !process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID) throw new Error('Run this code on Apify')
  const input = await apify(`key-value-stores/${process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID}/records/INPUT`, 'GET', undefined, true) ?? {}
  await publish19hz(input)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
