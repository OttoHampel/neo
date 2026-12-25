'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { test } = require('node:test');
const { appSource } = require('./app-files');

const app = appSource();
const start = app.indexOf('// An optional goal belongs to one chapter.');
const end = app.indexOf('const isStory', start);
const context = vm.createContext({
  book: null,
  isStory: () => true,
  chapterWords: (chId) => ({ 'ch-a': 120, 'ch-b': 300 }[chId] || 0)
});
vm.runInContext(app.slice(start, end), context);
vm.runInContext('this.api = { chapterGoalOf, chapterGoalTarget, chapterGoalState, chapterGoalTotals };', context);
const { chapterGoalOf, chapterGoalTarget, chapterGoalState, chapterGoalTotals } = context.api;

test('old chapters without chapterGoals have no goal', () => {
  context.book = { chapterGoals: undefined };
  assert.equal(chapterGoalOf('ch-one'), null);
});

test('chapter goal parsing accepts only positive whole numbers', () => {
  assert.equal(chapterGoalTarget('500'), 500);
  assert.equal(chapterGoalTarget(' 125 '), 125);
  assert.equal(chapterGoalTarget(''), 0);
  assert.equal(chapterGoalTarget('-20'), null);
  assert.equal(chapterGoalTarget('12words'), null);
  assert.equal(chapterGoalTarget('0'), null);
});

test('a chapter can have a target, done status, or both', () => {
  context.book = {
    chapterGoals: {
      'ch-target': { target: 500, done: false },
      'ch-done': { done: true }
    }
  };
  const target = chapterGoalOf('ch-target');
  assert.equal(target.target, 500);
  assert.equal(target.done, false);
  const done = chapterGoalOf('ch-done');
  assert.equal(done.target, 0);
  assert.equal(done.done, true);
});

test('a target becomes done at its word count and unfinished below it', () => {
  context.book = { chapterGoals: { 'ch-one': { target: 500, done: false } } };
  assert.equal(chapterGoalState('ch-one', 499).done, false);
  assert.equal(chapterGoalState('ch-one', 500).done, true);
  assert.equal(chapterGoalState('ch-one', 650).done, true);
});

test('a chapter without a target keeps only its manual done status', () => {
  context.book = { chapterGoals: { 'ch-one': { done: true } } };
  assert.equal(chapterGoalState('ch-one', 0).target, 0);
  assert.equal(chapterGoalState('ch-one', 0).done, true);
});

test('chapter goal totals sum only chapters that have targets', () => {
  context.book = {
    chapterOrder: ['ch-a', 'ch-b', 'ch-c'],
    chapterGoals: {
      'ch-a': { target: 500, done: false },
      'ch-b': { target: 200, done: true }
    }
  };
  assert.deepEqual(JSON.parse(JSON.stringify(chapterGoalTotals())), { current: 420, target: 700 });
});
