const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractArtistsFromTitle } = require('./artists.js');

const source = readFileSync(join(__dirname, 'map.js'), 'utf8');
const extractArtists = runInNewContext(`${source}\nEvents.extractArtistsFromTitle`, {
  extractArtistsFromTitle,
  IntersectionObserver: class {},
  window: {}
});

test('removes DJ set annotations without removing other parentheticals', () => {
  assert.equal(extractArtists('Artist One (DJ set), Artist Two (dj SET)'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Artist One (Live), Artist Two'), 'Artist One (Live), Artist Two');
  assert.equal(extractArtists('(DJ set)'), '');
});

test('treats friends as a qualifier and separates following artists', () => {
  assert.equal(extractArtists('Artist One & Friends'), 'Artist One');
  assert.equal(extractArtists('Artist One & friends, Artist Two, Artist Three'), 'Artist One, Artist Two, Artist Three');
  assert.equal(extractArtists('Artist One & friends - Artist Two'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Party - Artist One and friends - Artist Two'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Artist One & friends Artist Two, Artist Three'), 'Artist One, Artist Two, Artist Three');
  assert.equal(extractArtists('Artist One and friends & Artist Two'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Party - Artist One & friends Artist Two'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Artist One & Friendsgiving'), 'Artist One, Friendsgiving');
});

test('preserves existing title formats and artist separators', () => {
  assert.equal(extractArtists('Party: Artist One, Artist Two'), 'Artist One, Artist Two');
  assert.equal(extractArtists('Artist One b2b Artist Two & Artist Three'), 'Artist One, Artist Two, Artist Three');
  assert.equal(extractArtists('Artist One (DJ set) & friends Artist Two (DJ set)'), 'Artist One, Artist Two');
});
