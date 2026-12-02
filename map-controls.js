const mapSwitch = document.querySelector('.map-switch')
const mapSwitchLink = mapSwitch.querySelector('a')
let press
let holdTimer
let tooltipTimer
let suppressTap = false

mapSwitchLink.addEventListener('pointerdown', event => {
  if (!event.isPrimary) return
  clearTimeout(tooltipTimer)
  mapSwitch.classList.remove('show-tooltip')
  suppressTap = false
  if (event.pointerType === 'mouse') return
  press = { id: event.pointerId, horizontal: event.clientX, vertical: event.clientY }
  holdTimer = setTimeout(() => {
    suppressTap = true
    mapSwitch.classList.add('show-tooltip')
  }, 500)
})

mapSwitchLink.addEventListener('pointermove', event => {
  if (event.pointerId !== press?.id) return
  if (Math.hypot(event.clientX - press.horizontal, event.clientY - press.vertical) > 10) {
    clearTimeout(holdTimer)
    suppressTap = true
  }
})

function finishMapSwitchPress(event) {
  if (event.pointerId !== press?.id) return
  clearTimeout(holdTimer)
  press = undefined
  tooltipTimer = setTimeout(() => mapSwitch.classList.remove('show-tooltip'), 2500)
}

mapSwitchLink.addEventListener('pointerup', finishMapSwitchPress)
mapSwitchLink.addEventListener('pointercancel', finishMapSwitchPress)
mapSwitchLink.addEventListener('contextmenu', event => {
  if (press) event.preventDefault()
})
mapSwitchLink.addEventListener('click', event => {
  if (suppressTap && event.detail) event.preventDefault()
})

function showEventFeedStatus(message) {
  const status = document.getElementById('event-feed-status')
  status.querySelector('span').textContent = message
  status.hidden = false
}

function getInitialEventFilters(dates) {
  const filters = Object.fromEntries(new URLSearchParams(window.location.search))
  const today = new Date().toLocaleDateString('sv-SE')
  const firstUpcomingDate = dates.find(date => date >= today)
  if (!firstUpcomingDate) showEventFeedStatus('No upcoming events from the map’s event feed.')
  filters.date ??= firstUpcomingDate || today
  return filters
}

function hasEventCoordinates(geometry) {
  return Number.isFinite(geometry?.lat) && Number.isFinite(geometry?.lng)
}

async function fetchEventFeed() {
  const { eventDataset, eventPointer, eventFields } = document.body.dataset
  let dataset = eventDataset
  if (eventPointer) {
    const pointer = await fetch(`https://api.apify.com/v2/key-value-stores/proloser~event-map-feeds/records/${eventPointer}`)
    if (pointer.ok) {
      const latest = await pointer.json()
      if (typeof latest.datasetId !== 'string' || !/^[a-z0-9]+$/i.test(latest.datasetId)) {
        throw new Error('The public Apify dataset pointer is invalid')
      }
      dataset = latest.datasetId
    } else if (pointer.status !== 404) {
      throw new Error(`Event feed pointer returned HTTP ${pointer.status}`)
    }
  }
  const feed = new URL(`https://api.apify.com/v2/datasets/${encodeURIComponent(dataset)}/items`)
  feed.search = new URLSearchParams({ clean: 'true', fields: eventFields })
  const response = await fetch(feed)
  if (!response.ok) throw new Error(`Event feed returned HTTP ${response.status}`)
  const events = await response.json()
  if (!Array.isArray(events)) throw new Error('Event feed has an invalid format')
  return events
}

function gm_authFailure() {
  showEventFeedStatus('The map couldn’t connect to Google Maps.')
}
