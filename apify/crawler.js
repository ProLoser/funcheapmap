function readStructuredEvent($, pageUrl) {
    const pagePath = new URL(pageUrl).pathname.replace(/\/$/, '')
    for (const script of $('script[type="application/ld+json"]').toArray()) {
        try {
            const data = JSON.parse($(script).text())
            const entries = Array.isArray(data) ? data : data['@graph'] ?? [data]
            for (const entry of entries) {
                if (![entry['@type']].flat().includes('Event')) continue
                if (entry.url && new URL(entry.url, pageUrl).pathname.replace(/\/$/, '') !== pagePath) continue
                const date = entry.startDate?.match(/^\d{4}-\d{2}-\d{2}(?=T|$)/)?.[0]
                if (!date || !Number.isFinite(Date.parse(date))) continue
                const formatTime = value => {
                    const match = value?.match(/T([01]\d|2[0-3]):([0-5]\d)/)
                    if (!match) return ''
                    const hours = Number(match[1])
                    return `${hours % 12 || 12}:${match[2]} ${hours < 12 ? 'am' : 'pm'}`
                }
                const start = formatTime(entry.startDate)
                const end = Date.parse(entry.endDate) >= Date.parse(entry.startDate) ? formatTime(entry.endDate) : ''
                const dateText = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
                    timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
                })
                const time = start && end ? `${start} to ${end}` : start || (entry.startDate === date ? 'All Day' : '')
                return { date, dateText, time, venue: entry.location?.name }
            }
        } catch {}
    }
}

async function pageFunction(context) {
    const { $, request, log } = context;

    const API_KEY = context.googleToken || 'GOOGLE_TOKEN';
    const pageTitle = $('title').first().text();
    const stats = $('#stats > .left')
    const hasPastEventNotice = /already taken place/i.test(stats.children('div').text())
    const datePath = /\/(\d{4})\/(\d{2})\/(\d{2})\/?$/
    const dateLink = stats.children('a').filter((index, element) => datePath.test($(element).attr('href') ?? '')).first()
    const dateParts = dateLink.attr('href')?.match(datePath)
    const timeLine = dateParts ? dateLink.next('span') : hasPastEventNotice ? $() : $('#stats .left span:first')
    const displayedTime = timeLine.contents().first().text().replace(/^\s*-\s*/, '').trim()
    const displayedVenue = (dateParts ? timeLine.find('br').first().next('span') : hasPastEventNotice ? $() : $('#stats .left br:first').next()).text().trim()
    const metadata = hasPastEventNotice && (!dateParts || !displayedTime || !displayedVenue) ? readStructuredEvent($, request.url) : undefined
    if (!dateParts && hasPastEventNotice && !metadata) return null
    const dateText = dateLink.text().trim() || metadata?.dateText || $('#stats .left a:first').text().trim()
    const date = dateParts ? dateParts.slice(1).join('-') : metadata?.date ?? dateText
    if (!Number.isFinite(Date.parse(date))) return null
    const MAP_IFRAME = 'https://www.google.com/maps/embed/v1/place?q=';
    const mapIframe = $(`iframe[src^="${MAP_IFRAME}"]`);
    // const mapIframe = $('iframe[src]').filter((el) => el.src.startsWith(MAP_IFRAME));
    const geocode = address => fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&key=${API_KEY}`)

    if (mapIframe.length) {

        // const location = $('b:contains("Address")').first().next().text();
        const location = (new URL(mapIframe.attr('src'))).searchParams.get('q');
        let geometry = context.geometryByLocation?.get(location)
        if (!geometry) {
            try {
                const result = await geocode(location)
                if (result.ok) {
                    geometry = (await result.json()).results[0]?.geometry.location
                    if (!geometry) {
                        const fallback = await geocode(location + ', san francisco')
                        if (fallback.ok) geometry = (await fallback.json()).results[0]?.geometry.location
                    }
                }
            } catch {
                context.log.error('cannot geocode')
            }
        }
        if (geometry) context.geometryByLocation?.set(location, geometry)
        // Would love to use span.cost but it's occasionally missing...
        const time = displayedTime || metadata?.time || ''
        const cost = $('span.cost:last').contents().last().text().trim()
        // const cost_details = $('span.cost:first').next().find('.middle').text().trim()
        const cost_details = $('.cost_details').text();
        const venue = displayedVenue || metadata?.venue || ''
        const eventUrl = $('a[name*="Learn More"], a[name*="Event Details"], a[name*="RSVP"], a[name*="Buy Tickets"]').attr('href')
        const categories = $('.entry [rel="category tag"]').toArray().map(el => $(el).text())


        // Swap async images with noscript images
        $('img[data-spai]').each((i, el) => {
            const $el = $(el)
            const $noscript = $el.next()
            $el.replaceWith($noscript.html())
            $noscript.remove()
        })
        // Fix instagram embeds
        $('.instagram-media').each((i, el) => {
            const $el = $(el)
            let src = $el.attr('data-instgrm-permalink')
            src = new URL(src)
            src.pathname += 'embed/captioned'
            $el.replaceWith(`<iframe src="${src.toString()}" />`)
        })
        // Remove ads
        $('section, style').remove()

        let details = $('.at-above-post')
            .nextUntil('.at-below-post')
            .map((i, el) => $.html(el))
            .get().join("\n")

        // Prepend wp-post-image if found
        try {
            const postImage = $('img.wp-post-image');
            if (postImage.length && !$('.at-above-post:first-of-type ~ .media-credit-container').length) {
                context.log.info('Prepending wp-post-image to details');
                details = `${$.html(postImage)}\n${details || ''}`;
            }
        } catch (error) {
            context.log.error('Error prepending wp-post-image to details', { error });
        }

        // Print some information to actor log
        context.log.info(`URL: ${context.request.url}, TITLE: ${pageTitle}`);

        // Manually add a new page to the queue for scraping.
        //    await context.enqueueRequest({ url: 'http://www.example.com' });

        // Return an object with the data extracted from the page.
        // It will be stored to the resulting dataset.
        return {
            url: context.request.url,
            eventUrl,
            title: pageTitle,
            location,
            geometry,
            date,
            date_text: dateText,
            categories: categories,
            details,
            venue,
            time,
            cost,
            cost_details,
        };
    } else {
        context.log.info(`SKIPPING URL: ${context.request.url}, TITLE: ${pageTitle}`);
        return null;
    }
}

if (typeof module !== 'undefined') module.exports = pageFunction
