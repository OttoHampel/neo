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
  chapterWords: (chId) => ({ 'ch-a': 120, 'ch-b': 300 }[chId] || 0),
  byChars: () => false,
  fmtNum: (n) => String(n),
  t: (text, values) => values ? Object.entries(values).reduce((s, [key, value]) => s.replaceAll('{' + key + '}', String(value)), text) : text
});
vm.runInContext(app.slice(start, end), context);
vm.runInContext('this.api = { chapterGoalOf, chapterGoalTarget, chapterGoalState, chapterGoalTotals, sectionGoalOf, sectionGoalState, chapterGoalPlan, chapterSectionWordTotal, chapterGoalPlanText };', context);
const { chapterGoalOf, chapterGoalTarget, chapterGoalState, chapterGoalTotals, sectionGoalOf, sectionGoalState, chapterGoalPlan, chapterSectionWordTotal, chapterGoalPlanText } = context.api;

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
  context.book = { chapterGoals: { 'ch-one': { done: true } }, sectionGoals: {} };
  context.chapterSegments = () => [];
  const state = chapterGoalState('ch-one', 0);
  assert.ok(state);
  assert.equal(state.target, 0);
  assert.equal(state.done, true);
});

test('chapter goal totals sum only chapters that have targets', () => {
  context.book = {
    chapterOrder: ['ch-a', 'ch-b', 'ch-c'],
    chapterGoals: {
      'ch-a': { target: 500, done: false },
      'ch-b': { target: 200, done: true }
    }
  };
  assert.deepEqual(JSON.parse(JSON.stringify(chapterGoalTotals())), { current: 420, target: 700, partial: false, planned: 0, remaining: 0, overplanned: 0 });
});

test('section goal parsing and progress stay separate from chapter goals', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: { 'ch-one': { 'sec-a': { target: 300, done: false } } }
  };
  assert.deepEqual(JSON.parse(JSON.stringify(sectionGoalOf('ch-one', 'sec-a'))), { target: 300, done: false });
  assert.equal(sectionGoalState('ch-one', 'sec-a', 299).done, false);
  assert.equal(sectionGoalState('ch-one', 'sec-a', 300).done, true);
});

test('all section goals make a complete derived chapter target', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 999, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 300, done: false },
        'sec-b': { target: 200, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 300 },
    { id: 'sec-b', words: 200 }
  ];
  const goal = chapterGoalOf('ch-one');
  const plan = chapterGoalPlan('ch-one');
  const state = chapterGoalState('ch-one', 999);
  assert.equal(state.target, 999);
  assert.equal(state.complete, true);
  assert.equal(plan.planned, 500);
  assert.equal(plan.partial, false);
  assert.equal(goal.target, 999);
});

test('missing one section goal makes the chapter target partial and never done', () => {
  context.book = {
    sectionGoals: { 'ch-one': { 'sec-a': { target: 300, done: true } } }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 300 },
    { id: 'sec-b', words: 100 }
  ];
  const goal = chapterGoalOf('ch-one');
  const plan = chapterGoalPlan('ch-one');
  const state = chapterGoalState('ch-one', 400);
  assert.equal(state.target, 0);
  assert.equal(plan.partial, true);
  assert.equal(plan.planned, 300);
  assert.equal(goal ? goal.target : 0, 0);
});

test('a complete section sum ignores an extra independent chapter target', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 999, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 300, done: false },
        'sec-b': { target: 200, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 300 },
    { id: 'sec-b', words: 200 }
  ];
  const goal = chapterGoalOf('ch-one');
  const plan = chapterGoalPlan('ch-one');
  assert.equal(goal.target, 999);
  assert.equal(plan.planned, 500);
});

test('removing all section goals falls back to the independent chapter target', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {}
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 400 },
    { id: 'sec-b', words: 300 }
  ];
  const goal = chapterGoalOf('ch-one');
  const plan = chapterGoalPlan('ch-one');
  assert.equal(goal.target, 1000);
  assert.equal(plan.planned, 0);
  assert.equal(plan.partial, false);
});

test('planned section targets leave and overrun the chapter target correctly', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1200, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 400, done: false },
        'sec-b': { target: 300, done: false },
        'sec-c': { target: 300, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 400 },
    { id: 'sec-b', words: 300 },
    { id: 'sec-c', words: 300 }
  ];
  let plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 1000);
  assert.equal(plan.remaining, 200);
  assert.equal(plan.overplanned, 0);

  context.book.sectionGoals['ch-one']['sec-c'].target = 500;
  plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 1200);
  assert.equal(plan.remaining, 0);
  assert.equal(plan.overplanned, 0);

  context.book.sectionGoals['ch-one']['sec-c'].target = 700;
  plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 1400);
  assert.equal(plan.remaining, 0);
  assert.equal(plan.overplanned, 200);
});

test('duplicate section segments are counted once', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 400, done: false },
        'sec-b': { target: 300, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 400 },
    { id: 'sec-a', words: 400 },
    { id: 'sec-b', words: 300 }
  ];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 700);
  assert.equal(plan.remaining, 300);
  assert.equal(plan.relevant, 2);
});

test('the chapter plan distinguishes remaining and overplanned words', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1200, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 400, done: false },
        'sec-b': { target: 300, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 400 },
    { id: 'sec-b', words: 300 }
  ];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 700);
  assert.equal(plan.remaining, 500);
  assert.equal(plan.overplanned, 0);
  assert.equal(chapterGoalPlanText(plan), '700 words planned · 500 words free');
  context.book.sectionGoals['ch-one']['sec-b'].target = 900;
  const over = chapterGoalPlan('ch-one');
  assert.equal(over.planned, 1300);
  assert.equal(over.remaining, 0);
  assert.equal(over.overplanned, 100);
  assert.equal(chapterGoalPlanText(over), '1300 words planned · 100 words overplanned');
});

test('real sections without outline notes count in the section sum', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 300, done: false },
        'sec-b': { target: 400, done: false },
        'sec-c': { target: 500, done: false }
      }
    },
    sectionNotes: { 'ch-one': [{ id: 'sec-a', text: 'With a note' }] }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 300 },
    { id: 'sec-b', words: 400 },
    { id: 'sec-c', words: 500 }
  ];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 1200);
  assert.equal(plan.relevant, 3);
  assert.equal(plan.covered, 3);
  assert.equal(plan.overplanned, 200);
  assert.equal(chapterGoalPlanText(plan), '1200 words planned · 200 words overplanned');
});

test('three section goals sum to eighty once', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 400, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 20, done: false },
        'sec-b': { target: 30, done: false },
        'sec-c': { target: 30, done: false }
      }
    },
    sectionNotes: { 'ch-one': [] }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 20 },
    { id: 'sec-b', words: 30 },
    { id: 'sec-c', words: 30 }
  ];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 80);
  assert.equal(plan.remaining, 320);
  assert.equal(chapterGoalPlanText(plan), '80 words planned · 320 words free');
});

test('three section word counts sum the chapter total without omission or duplicate counting', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 400, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 30, done: false },
        'sec-b': { target: 20, done: false },
        'sec-c': { target: 30, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 25 },
    { id: 'sec-b', words: 35 },
    { id: 'sec-c', words: 20 }
  ];
  assert.equal(context.chapterSegments().reduce((sum, seg) => sum + seg.words, 0), 80);
  assert.equal(chapterSectionWordTotal('ch-one'), 80);
  assert.equal(chapterGoalPlan('ch-one').planned, 80);
});

test('section goal metadata is summed even before a chapter DOM is available', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 300, done: false },
        'sec-b': { target: 400, done: false }
      }
    },
    sectionNotes: { 'ch-one': [] }
  };
  context.chapterSegments = () => [];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 700);
  assert.equal(plan.relevant, 2);
  assert.equal(plan.covered, 2);
  assert.equal(plan.remaining, 300);
});

test('removing a section target removes it from the sum and recalculates free words', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 400, done: false },
        'sec-b': { target: 300, done: false }
      }
    }
  };
  context.chapterSegments = () => [
    { id: 'sec-a', words: 400 },
    { id: 'sec-b', words: 300 }
  ];
  delete context.book.sectionGoals['ch-one']['sec-b'];
  const plan = chapterGoalPlan('ch-one');
  assert.equal(plan.planned, 400);
  assert.equal(plan.remaining, 600);
  assert.equal(plan.overplanned, 0);
  delete context.book.sectionGoals['ch-one']['sec-a'];
  assert.equal(chapterGoalPlan('ch-one').planned, 0);
});

test('changed section counts update section completion without completing the chapter', () => {
  context.book = {
    chapterGoals: { 'ch-one': { target: 1000, done: false } },
    sectionGoals: {
      'ch-one': {
        'sec-a': { target: 500, done: false }
      }
    }
  };
  context.chapterSegments = () => [{ id: 'sec-a', words: 499 }];
  assert.equal(sectionGoalState('ch-one', 'sec-a', 499).done, false);
  assert.equal(chapterGoalState('ch-one', 499).done, false);
  context.chapterSegments = () => [{ id: 'sec-a', words: 500 }];
  assert.equal(sectionGoalState('ch-one', 'sec-a', 500).done, true);
  assert.equal(chapterGoalState('ch-one', 500).done, false);
});

test('chapter switching keeps independent chapter and section target state', () => {
  context.book = {
    chapterGoals: {
      'ch-a': { target: 1000, done: false },
      'ch-b': { target: 800, done: true }
    },
    sectionGoals: {
      'ch-a': { 'sec-a': { target: 600, done: true } },
      'ch-b': { 'sec-b': { target: 300, done: false } }
    }
  };
  context.chapterSegments = (chId) => chId === 'ch-a'
    ? [{ id: 'sec-a', words: 600 }]
    : [{ id: 'sec-b', words: 200 }];
  assert.equal(chapterGoalState('ch-a', 600).target, 1000);
  assert.equal(chapterGoalState('ch-a', 600).done, false);
  assert.equal(chapterGoalState('ch-b', 800).done, true);
  assert.equal(chapterGoalPlan('ch-a').planned, 600);
  assert.equal(chapterGoalPlan('ch-b').planned, 300);
});
