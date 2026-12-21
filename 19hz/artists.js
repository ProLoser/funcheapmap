function extractArtistsFromTitle(title) {
  if (!title) return '';
  const segments = title.split(/\s+-\s+|:\s*/);
  const segmentsWithoutTour = segments.filter(segment => !/\btour\b/i.test(segment));
  if (segmentsWithoutTour.length && segmentsWithoutTour.length < segments.length) {
    title = segmentsWithoutTour.join(' - ');
  }

  let cleanedTitle = title
    .replace(/\s*\(\s*dj\s+set\s*\)/gi, '')
    .replace(/\s+(?:and|&)\s+friends\b(?:\s*,\s*|\s+-\s+|\s+(?!(?:and|&|b2b)\s+)(?=\S))/gi, ', ')
    .replace(/\s+(?:and|&)\s+friends\b/gi, '')
    .replace(/\s*-\s*(tour|show|live|concert|presents?|feat(?:uring)?\.?|w\/|with)\s*/gi, ' - ')
    .replace(/\s+Night$/i, '')
    .replace(/^\d+s\s+Night:?\s*/i, '')
    .replace(/^(Nightlife|Dance Party|Just Dance|Bad Bunny Night):?\s*/i, '')
    .trim();
  if (cleanedTitle.includes(':')) {
    const parts = cleanedTitle.split(':');
    if (parts.length >= 2) {
      cleanedTitle = parts.slice(1).join(':').trim();
    }
  }
  if (cleanedTitle.includes(' - ')) {
    const parts = cleanedTitle.split(' - ');
    const firstPart = parts[0].trim();
    const secondPart = parts.length > 1 ? parts[1].trim() : '';
    if (secondPart && secondPart.includes(',')) {
      cleanedTitle = secondPart;
    } else if (firstPart && firstPart.includes(',')) {
      cleanedTitle = firstPart;
    } else if (secondPart) {
      cleanedTitle = secondPart;
    } else {
      cleanedTitle = firstPart;
    }
  }
  cleanedTitle = cleanedTitle
    .replace(/\s*(presents?|feat(?:uring)?\.?|w\/|with)\s+/gi, ', ')
    .replace(/\s+(?:and|&)\s+/gi, ', ')
    .replace(/\s+b2b\s+/gi, ', ')
    .trim();
  if (cleanedTitle.length < 2 || /^(free|party|night|event|show|live)$/i.test(cleanedTitle)) {
    return '';
  }

  return cleanedTitle;
}

if (typeof module !== 'undefined') module.exports = { extractArtistsFromTitle };
