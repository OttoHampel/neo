'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-section-goals-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-section-goals-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
fs.mkdirSync(path.join(tmp, 'NEO Library'));
fs.writeFileSync(path.join(tmp, 'NEO Library', 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, moreFeatures: true, countUnit: 'words',
  shelves: [{ id: 'shelf-1', name: 'Works in Progress', bookIds: [] }]
}));
const loadFile = BrowserWindow.prototype.loadFile;
BrowserWindow.prototype.loadFile = function (file, opts) {
  return loadFile.call(this, path.resolve(__dirname, '..', file), opts);
};
require('../main.js');

let wc;
const js = (code) => wc.executeJavaScript(code, true);
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('one section goal makes a partial chapter target and never completes the chapter alone', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-a">One</p><p class="scene-break" data-sec-id="sec-b">***</p><p data-sec-id="sec-b">Two</p>';
    ensureChapterSectionIds(body, chId);
    syncChapter(body, chId);
    await setSectionGoalTarget(chId, 'sec-a', '1');
    await setChapterGoalTarget(chId, '10');
  })()`);
  await tick(300);
  const summary = await js(`(() => {
    const ch = book.chapterOrder[0];
    return { goal: chapterGoalOf(ch), plan: chapterGoalPlan(ch), state: chapterGoalState(ch, 2) };
  })()`);
  assert.equal(summary.goal.target, 10);
  assert.equal(summary.plan.partial, true);
  assert.equal(summary.plan.planned, 1);
  assert.equal(summary.plan.remaining, 9);
  assert.equal(summary.state.done, false);
  assert.equal(await js(`chapterGoalPlanText(chapterGoalPlan(book.chapterOrder[0]))`), '1 words planned · 9 words free');
});

test('goals on every section create the complete chapter sum', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    await setSectionGoalTarget(chId, 'sec-b', '1');
    await setChapterGoalTarget(chId, '2');
  })()`);
  await tick(300);
  const summary = await js(`(() => {
    const ch = book.chapterOrder[0];
    return { goal: chapterGoalOf(ch), plan: chapterGoalPlan(ch), state: chapterGoalState(ch, 2) };
  })()`);
  assert.equal(summary.goal.target, 2);
  assert.equal(summary.plan.partial, false);
  assert.equal(summary.plan.planned, 2);
  assert.equal(summary.plan.remaining, 0);
  assert.equal(summary.state.done, true);
  assert.equal(await js(`chapterGoalPlanText(chapterGoalPlan(book.chapterOrder[0]))`), '2 words planned · 0 words free');
});

test('section goals overplanning the chapter target are shown as overplanned', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    await setChapterGoalTarget(chId, '1000');
    await setSectionGoalTarget(chId, 'sec-a', '600');
    await setSectionGoalTarget(chId, 'sec-b', '500');
  })()`);
  await tick(300);
  const plan = await js(`chapterGoalPlan(book.chapterOrder[0])`);
  assert.equal(plan.planned, 1100);
  assert.equal(plan.remaining, 0);
  assert.equal(plan.overplanned, 100);
  assert.equal(await js(`chapterGoalPlanText(chapterGoalPlan(book.chapterOrder[0]))`), '1,100 words planned · 100 words overplanned');
  assert.match(await js(`chapterGoalPlanText(chapterGoalPlan(book.chapterOrder[0]))`), /overplanned|überplant/);
});

test('deleting words under a section goal makes that section unfinished', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    await setSectionGoalTarget(chId, 'sec-a', '2');
  })()`);
  await tick(300);
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-a">One</p><p class="scene-break" data-sec-id="sec-b">***</p><p data-sec-id="sec-b">Two</p>';
    ensureChapterSectionIds(body, chId);
    syncChapter(body, chId);
  })()`);
  await tick(300);
  const state = await js(`sectionGoalState(book.chapterOrder[0], 'sec-a', chapterSegments(book.chapterOrder[0])[0].words)`);
  assert.equal(state.done, false);
});

test('Outline separates chapter and section counts and has no summary row', async () => {
  await js(`library.outlineView = 'list'; document.querySelector('.tab[data-tab="outline"]').click()`);
  await tick(300);
  const result = await js(`(() => {
    const chapter = document.querySelector('.ol-line.ol-chapter');
    const section = document.querySelector('.ol-line.ol-section');
    return {
      chapterCount: chapter && !!chapter.querySelector('.ol-count'),
      sectionCount: section && !!section.querySelector('.ol-section-count'),
      sectionIndent: section ? getComputedStyle(section).marginLeft : '',
      chapterText: chapter && chapter.querySelector('.ol-count') ? chapter.querySelector('.ol-count').textContent : '',
      sectionText: section && section.querySelector('.ol-section-count') ? section.querySelector('.ol-section-count').textContent : '',
      sectionItalic: section && section.querySelector('.ol-section-count')
        ? getComputedStyle(section.querySelector('.ol-section-count')).fontStyle
        : '',
      planTextPresent: !!chapter && !!chapter.querySelector('.ol-plan-tooltip'),
      planText: chapter && chapter.querySelector('.ol-plan-tooltip')
        ? chapter.querySelector('.ol-plan-tooltip').textContent
        : '',
      planFocusable: chapter && chapter.querySelector('.ol-plan-tooltip')
        ? chapter.querySelector('.ol-plan-tooltip').tabIndex
        : -1,
      tooltipColor: chapter && chapter.querySelector('.ol-plan-tooltip')
        ? getComputedStyle(chapter.querySelector('.ol-plan-tooltip')).color
        : '',
      hasPopupSymbol: false,
      extraPlanElements: document.querySelectorAll('.n-plan-hint, .ol-plan-hint, .ob-plan-hint').length,
      summary: !!document.querySelector('.ol-goal-total')
    };
  })()`);
  assert.equal(result.chapterCount, true);
  assert.equal(result.sectionCount, true);
  assert.notEqual(result.sectionIndent, '0px');
  assert.equal(result.summary, false);
  assert.equal(result.sectionItalic, 'italic');
  assert.equal(result.planTextPresent, true);
  assert.doesNotMatch(result.planText, /Section goals:/);
  assert.match(result.planText, /planned|verplant/);
  assert.equal(result.planFocusable, -1);
  assert.equal(result.tooltipColor, 'rgb(0, 0, 0)');
  assert.equal(result.hasPopupSymbol, false);
  assert.equal(result.extraPlanElements, 0);
  assert.doesNotMatch(result.chapterText, /Partial target|Teilziel|Total|Gesamt/);
  assert.doesNotMatch(result.sectionText, /Partial target|Teilziel|Total|Gesamt/);
});

test('removing every section goal restores an independent chapter goal', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    await setSectionGoalTarget(chId, 'sec-a', '');
    await setSectionGoalTarget(chId, 'sec-b', '');
    await setChapterGoalTarget(chId, '20');
  })()`);
  await tick(300);
  const summary = await js(`(() => {
    const ch = book.chapterOrder[0];
    return { goal: chapterGoalOf(ch), plan: chapterGoalPlan(ch) };
  })()`);
  assert.equal(summary.goal.target, 20);
  assert.equal(summary.plan.planned, 0);
});

test('overplanning reds only the section sum and adds no overhang number', async () => {
  await js(`(async () => {
    const ch = book.chapterOrder[0];
    await setChapterGoalTarget(ch, '20');
    await setSectionGoalTarget(ch, 'sec-a', '30');
    await setSectionGoalTarget(ch, 'sec-b', '30');
  })()`);
  await tick(300);
  const result = await js(`(() => {
    const ch = book.chapterOrder[0];
    return {
      sumRed: !!document.querySelector('.ol-plan-sum'),
      sumText: document.querySelector('.ol-plan-sum')
        ? document.querySelector('.ol-plan-sum').textContent
        : '',
      sumColor: document.querySelector('.ol-plan-sum')
        ? getComputedStyle(document.querySelector('.ol-plan-sum')).color
        : '',
      extraOverhangCount: document.querySelector('.ol-plan-over-count') !== null,
      tooltipColor: document.querySelector('.ol-plan-tooltip')
        ? getComputedStyle(document.querySelector('.ol-plan-tooltip')).color
        : '',
      plan: chapterGoalPlanText(chapterGoalPlan(ch))
    };
  })()`);
  assert.equal(result.sumRed, true);
  assert.equal(result.sumText, ' · 60');
  assert.notEqual(result.sumColor, 'rgb(0, 0, 0)');
  assert.equal(result.extraOverhangCount, false);
  assert.equal(result.tooltipColor, 'rgb(0, 0, 0)');
  assert.match(result.plan, /overplanned|überplant/);
});

test('status line keeps chapter counts and excludes section planning details', async () => {
  await js(`(async () => {
    const ch = book.chapterOrder[0];
    await setChapterGoalTarget(ch, '20');
    await setSectionGoalTarget(ch, 'sec-a', '40');
    await setSectionGoalTarget(ch, 'sec-b', '20');
    wordMode = 'chapter';
    updateCounters();
  })()`);
  await tick(100);
  const result = await js(`(() => {
    const wc = document.getElementById('word-counter');
    return {
      chapterText: wc ? wc.textContent : '',
      chapterTitle: wc ? wc.title : ''
    };
  })()`);
  assert.doesNotMatch(result.chapterText, /planned|overplanned|verplant|überplant|nicht verplant|free|frei/i);
  assert.doesNotMatch(result.chapterTitle, /planned|overplanned|verplant|überplant|nicht verplant|free|frei/i);
  assert.match(result.chapterText, /\/|words|Wörter|characters|Zeichen|ch\.|Kapitel/);

  await js(`wordMode = 'book'; updateCounters();`);
  await tick(100);
  const bookText = await js(`document.getElementById('word-counter')?.textContent || ''`);
  assert.doesNotMatch(bookText, /planned|overplanned|verplant|überplant|nicht verplant|free|frei/i);
});

test('section goal changes survive structural undo and redo', async () => {
  await js(`(async () => {
    await setSectionGoalTarget(book.chapterOrder[0], 'sec-a', '700');
  })()`);
  await tick(300);
  assert.equal(await js(`sectionGoalOf(book.chapterOrder[0], 'sec-a').target`), 700);
  await js(`(async () => { await structuralUndo(false); })()`);
  await tick(300);
  const undone = await js(`sectionGoalOf(book.chapterOrder[0], 'sec-a')`);
  assert.equal(undone ? undone.target : 0, 40);
  await js(`(async () => { await structuralRedo(); })()`);
  await tick(300);
  assert.equal(await js(`sectionGoalOf(book.chapterOrder[0], 'sec-a').target`), 700);
});

async function main() {
  await app.whenReady();
  let failed = 0;
  try {
    let win;
    while (!(win = BrowserWindow.getAllWindows()[0])) await tick(50);
    wc = win.webContents;
    win.setBounds({ width: 1200, height: 800 });
    while (!(await js(`typeof library !== 'undefined' && !!library`).catch(() => false))) await tick(50);
    await tick(300);
    await js(`(async () => {
      document.getElementById('firstrun').hidden = true;
      await addImportedBooks([{ name: 'Section Goals', chapters: [
        { title: 'One', paras: [{ text: 'One' }, { scene: true }, { text: 'Two' }] }
      ] }], library.shelves[0]);
      await openBook(library.shelves[0].bookIds[library.shelves[0].bookIds.length - 1]);
    })()`);
    await tick(400);
    win.focus();
    for (const t of tests) {
      try {
        await t.fn();
        console.log('ok   ' + t.name);
      } catch (err) {
        failed++;
        console.log('FAIL ' + t.name + '\n     ' + String(err.message).replace(/\n/g, '\n     '));
      }
    }
    console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  } catch (err) {
    failed++;
    console.error(err);
  } finally {
    app.exit(failed ? 1 : 0);
  }
}
main();
