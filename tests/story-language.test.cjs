const { test } = require('node:test');
const assert = require('node:assert/strict');
const kyc = require('../renderer/data/memory-stories-kaoyan.json').cards.filter(card => String(card.id).startsWith('kyc'));
const hasChinese = value => /[\u4e00-\u9fff]/.test(String(value || ''));
const escape = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('every kaoyan core card has a Chinese memory sentence with a glossed target word', () => {
  assert.equal(kyc.length, 2752);
  const bad = kyc.filter(card => !hasChinese(card.sentence)
    || !new RegExp(`(?<![A-Za-z])${escape(card.word)}(?![A-Za-z])\\s*（`, 'i').test(String(card.sentence)));
  assert.deepEqual(bad.map(card => card.id), []);
});

test('every kaoyan core card has a Chinese association reason', () => {
  const bad = kyc.filter(card => !hasChinese(card.review?.reason));
  assert.deepEqual(bad.map(card => card.id), []);
});

test('rewritten stories keep anchors, scenes and illustrations intact', () => {
  const missing = kyc.filter(card => !card.anchor || !card.anchorMeaning || !card.scene || !card.illustration?.file);
  assert.deepEqual(missing.map(card => card.id), []);
});