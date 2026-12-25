'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { test } = require('node:test');

// the sentence-start rule behind capitals as you type (#584), on its own
const app = require('./app-files').appSource();
const caps = app.slice(app.indexOf('const CAPS_ABBREV'), app.indexOf('function capitalSlips'));
const rules = app.slice(app.indexOf('function endsWithSpacedEllipsis'), app.indexOf('function autoCapKey'));
const listRules = app.slice(app.indexOf('function markdownListMarker'), app.indexOf('function smartKeys'));
const context = vm.createContext({});
vm.runInContext(caps, context);
vm.runInContext(rules, context);
vm.runInContext(listRules, context);
vm.runInContext('this.api = { sentenceStarts, endsWithSpacedEllipsis, markdownListMarker };', context);
const { sentenceStarts, endsWithSpacedEllipsis, markdownListMarker } = context.api;

test('only the Markdown list starters become list markers', () => {
  const unordered = markdownListMarker('-');
  assert.equal(unordered.kind, 'unordered');
  assert.equal(unordered.number, null);
  const ordered = markdownListMarker('1.');
  assert.equal(ordered.kind, 'ordered');
  assert.equal(ordered.number, 1);
  assert.equal(markdownListMarker('text'), null);
  assert.equal(markdownListMarker('2.'), null);
});

test('the list rule wins before dialogue dash replacement', () => {
  const start = app.indexOf('function smartKeys');
  const end = app.indexOf('// German sets', start);
  const smartKeys = app.slice(start, end);
  assert.ok(smartKeys.indexOf('markdownListKey(e, body)') >= 0);
  assert.ok(smartKeys.indexOf('markdownListKey(e, body)') < smartKeys.indexOf('dialogueDashKey(e, body)'));
  assert.doesNotMatch(app.slice(app.indexOf('function markdownListKey'), app.indexOf('function handleMarkdownListEnter')), /markdownOff/);
});

test('a spaced ellipsis does not start a new sentence', () => {
  assert.equal(sentenceStarts('Well . . . '), false);
  assert.equal(sentenceStarts('Well . . . "'), false);
  assert.equal(sentenceStarts('Well. . . '), false);
  assert.equal(sentenceStarts('Well . . . . . . '), false);
});

test('the single-character ellipsis does not start a new sentence', () => {
  assert.equal(sentenceStarts('Well… '), false);
});

test('three periods typed without spaces are an ellipsis too', () => {
  assert.equal(sentenceStarts('Well... '), false);
});

test('a full stop starts a sentence', () => {
  assert.equal(sentenceStarts('Well. '), true);
  assert.equal(sentenceStarts('Well. "'), true);
});

test('a common abbreviation does not start a sentence', () => {
  assert.equal(sentenceStarts('Mr. '), false);
  assert.equal(sentenceStarts('J. '), false);
});

test('an opening quote, bracket or dash starts a sentence', () => {
  assert.equal(sentenceStarts('“'), true);
  assert.equal(sentenceStarts('— '), true);
  assert.equal(sentenceStarts('('), true);
});

test('a spaced ellipsis needs three periods', () => {
  assert.equal(endsWithSpacedEllipsis('Well . . '), false);
  assert.equal(endsWithSpacedEllipsis('Well . . . '), true);
  assert.equal(endsWithSpacedEllipsis('Well . . . "'), true);
});
