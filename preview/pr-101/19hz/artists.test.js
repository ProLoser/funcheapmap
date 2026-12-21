const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractArtistsFromTitle } = require('./artists.js');

const cases = {
  'empty title': ['', ''],
  'single artist': ['Calvin Harris', 'Calvin Harris'],
  'artist dash tour': ['Calvin Harris - North America Tour', 'Calvin Harris'],
  'tour dash artist': ['North America Tour - Calvin Harris', 'Calvin Harris'],
  'artist colon tour': ['Calvin Harris: North America Tour 2026', 'Calvin Harris'],
  'bare dash tour suffix': ['Fred again.. - Tour', 'Fred again..'],
  'event colon artists': ['Bass Night: Skrillex, Zeds Dead', 'Skrillex, Zeds Dead'],
  'event dash artists': ['Warehouse - Skrillex, Zeds Dead', 'Skrillex, Zeds Dead'],
  'ampersand': ['Disclosure & Kaytranada', 'Disclosure, Kaytranada'],
  'b2b': ['Dixon b2b Ame', 'Dixon, Ame'],
  'presents': ['Insomniac presents Gryffin', 'Insomniac, Gryffin'],
  'generic word': ['Party', '']
};

for (const [name, [title, expected]] of Object.entries(cases)) {
  test(name, () => assert.equal(extractArtistsFromTitle(title), expected));
}
