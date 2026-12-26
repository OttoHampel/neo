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
  })()`);
  await tick(300);
  const summary = await js(`chapterSectionGoalSummary(book.chapterOrder[0])`);
  assert.equal(summary.partial, true);
  assert.equal(summary.complete, false);
  assert.equal(summary.done, false);
  assert.equal(summary.target, 1);
});

test('goals on every section create the complete chapter sum', async () => {
  await js(`(async () => {
    const chId = book.chapterOrder[0];
    await setSectionGoalTarget(chId, 'sec-b', '1');
  })()`);
  await tick(300);
  const summary = await js(`chapterSectionGoalSummary(book.chapterOrder[0])`);
  assert.equal(summary.partial, false);
  assert.equal(summary.complete, true);
  assert.equal(summary.done, true);
  assert.equal(summary.target, 2);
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
      summary: !!document.querySelector('.ol-goal-total')
    };
  })()`);
  assert.equal(result.chapterCount, true);
  assert.equal(result.sectionCount, true);
  assert.notEqual(result.sectionIndent, '0px');
  assert.equal(result.summary, false);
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
  const summary = await js(`chapterSectionGoalSummary(book.chapterOrder[0])`);
  assert.equal(summary.mode, 'chapter');
  assert.equal(summary.target, 20);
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
