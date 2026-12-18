const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadFunctions } = require('./load-renderer-functions.cjs');
const api = loadFunctions(['linkBaseCards']);
const zs = (id, word, extra = {}) => ({ id, number: 1, word, phonetic: `/${word}/`, pos: 'n.', meaning: `${word} 专升本释义`, deckId: 'zhuanshengben-3000', tier: 0, ...extra });
const ky = (id, word, extra = {}) => ({ id, number: 9000, word, phonetic: `/${word}/ky/`, pos: 'v.', meaning: `${word} 考研释义`, deckId: 'kaoyan-2752', frequency: 1234, ...extra });

test('duplicate kaoyan cards adopt zhuanshengben content but keep kaoyan identity', () => {
  const linked = api.linkBaseCards([zs('hb-0001-a', 'abandon'), ky('kyv7-0002', 'abandon')]);
  const card = linked[1];
  assert.equal(card.id, 'kyv7-0002');
  assert.equal(card.number, 9000);
  assert.equal(card.deckId, 'kaoyan-2752');
  assert.equal(card.frequency, 1234);
  assert.equal(card.word, 'abandon');
  assert.equal(card.phonetic, '/abandon/');
  assert.equal(card.pos, 'n.');
  assert.equal(card.meaning, 'abandon 专升本释义');
  assert.equal(card.baseWordId, 'hb-0001-a');
});

test('different-case words stay separate unless explicitly aliased', () => {
  const linked = api.linkBaseCards([
    zs('hb-01', 'may'), zs('hb-02', 'march'), zs('hb-03', 'x-ray'),
    ky('k1', 'May'), ky('k2', 'March'), ky('k3', 'X-ray')
  ]);
  assert.deepEqual(linked.slice(3).map(w => w.word), ['May', 'March', 'x-ray']);
  assert.equal(linked[3].meaning, 'May 考研释义');
  assert.equal(linked[4].meaning, 'March 考研释义');
  assert.equal(linked[5].meaning, 'x-ray 专升本释义');
  assert.equal(linked[5].baseWordId, 'hb-03');
});

test('non-duplicate and base-deck cards are returned untouched', () => {
  const base = zs('hb-0001-a', 'a');
  const unique = ky('kyv7-0100', 'ubiquitous');
  const linked = api.linkBaseCards([base, unique]);
  assert.equal(linked[0], base);
  assert.equal(linked[1], unique);
  assert.equal(linked[1].baseWordId, undefined);
});

test('duplicate matching ignores case only for spelled aliases, not by lowercasing', () => {
  const linked = api.linkBaseCards([zs('hb-01', 'internet'), ky('k1', 'Internet'), ky('k2', 'internet')]);
  assert.equal(linked[1].meaning, 'Internet 考研释义');
  assert.equal(linked[2].baseWordId, 'hb-01');
});