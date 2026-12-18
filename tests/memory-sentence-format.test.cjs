const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadFunctions } = require('./load-renderer-functions.cjs');
const api = loadFunctions(['storyTokenMatch', 'glossFor', 'escapeHtml', 'shortMeaning', 'storySentenceHtml', 'formalStoryDetail']);
const occurrences = (text, part) => text.split(part).length - 1;

test('Chinese memory sentence highlights both words without duplicating existing glosses', () => {
  const story = { anchor: 'park', anchorMeaning: '公园', word: 'abide', sentence: '露营者 abide（遵守）park（公园）的规则，垃圾全部带走，不留痕迹。' };
  const html = api.storySentenceHtml(story, '遵守');
  assert.match(html, /mnemonic-target">abide<\/strong>/);
  assert.match(html, /mnemonic-anchor">park<\/strong>/);
  assert.equal(occurrences(html, '（遵守）'), 1);
  assert.equal(occurrences(html, '（公园）'), 1);
});

test('unannotated English words in Chinese sentences receive one gloss', () => {
  const story = { anchor: 'bag', anchorMeaning: '袋子', word: 'pencil', sentence: '售货员从 bag 里拿出一支 pencil，顾客正好要买。' };
  const html = api.storySentenceHtml(story, '铅笔');
  assert.match(html, /bag<\/strong><small class="scene-inline-gloss">（袋子）<\/small>/);
  assert.match(html, /pencil<\/strong><small class="scene-inline-gloss">（铅笔）<\/small>/);
});

test('legacy 中文（word） notation is left as-is without extra glosses', () => {
  const story = { anchor: 'gas', anchorMeaning: '燃气', word: 'as', sentence: '把燃气（gas）作为（as）炉火燃料。' };
  const html = api.storySentenceHtml(story, '作为');
  assert.equal(occurrences(html, '燃气'), 1);
  assert.equal(occurrences(html, '作为'), 1);
  assert.doesNotMatch(html, /（燃气）/);
  assert.doesNotMatch(html, /（作为）/);
});

test('English association reasons fall back to a Chinese anchor chain, Chinese reasons stay intact', () => {
  const word = { meaning: '遵守' };
  const english = api.formalStoryDetail(word, { anchor: 'park', anchorMeaning: '公园', word: 'abide', sentence: 'The campers abide by the park rules.', review: { reason: 'The campers abide by the park rules.' } });
  assert.match(english.memory, /熟词 park（公园）/);
  assert.match(english.memory, /abide（遵守）/);
  const chinese = api.formalStoryDetail(word, { anchor: 'park', anchorMeaning: '公园', word: 'abide', sentence: '中文句', review: { reason: '用公园的画面记住 abide。' } });
  assert.equal(chinese.memory, '用公园的画面记住 abide。');
});

test('glossFor trims senses and nested parentheses', () => {
  assert.equal(api.glossFor('可能，也许（表示某情况是可能的）'), '可能');
  assert.equal(api.glossFor('一（个）'), '一');
});