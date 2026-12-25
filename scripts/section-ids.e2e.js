// Stable IDs for chapter sections: every *** segment has an owner even when
// it has no outline note. NEO uses the throwaway library pattern below.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-section-ids-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-section-ids-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
fs.mkdirSync(path.join(tmp, 'NEO Library'));
fs.writeFileSync(path.join(tmp, 'NEO Library', 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, moreFeatures: true,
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
const MOD = process.platform === 'darwin' ? 'meta' : 'control';
const { editKey } = require('./e2e-keys');

async function press(keyCode, char, modifiers = []) {
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (char) wc.sendInputEvent({ type: 'char', keyCode: char, modifiers });
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  await js(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
}

const segmentIds = () => js(`(() => {
  const body = document.querySelector('.chapter-body');
  ensureChapterSectionIds(body, book.chapterOrder[0]);
  return chapterSegments(book.chapterOrder[0]).map((seg) => seg.id);
})()`);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('a bare chapter and a chapter with two plain *** sections get stable IDs', async () => {
  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p>One</p>';
    syncChapter(body, book.chapterOrder[0]);
  })()`);
  let ids = await segmentIds();
  assert.equal(ids.length, 1);
  assert.match(ids[0], /^sec-/);

  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p>One</p><p class="scene-break">***</p><p>Two</p>';
    syncChapter(body, book.chapterOrder[0]);
  })()`);
  ids = await segmentIds();
  assert.equal(ids.length, 2);
  assert.ok(ids[0] && ids[1]);
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(await segmentIds(), ids);
  const saved = await js(`chapterHTML[book.chapterOrder[0]]`);
  assert.match(saved, /data-sec-id="sec-[^"]+"/);
});

test('an existing outline section ID is reused', async () => {
  const result = await js(`(() => {
    const id = book.chapterOrder[0];
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-existing">One</p><p class="scene-break">***</p><p>Two</p>';
    book.sectionNotes = book.sectionNotes || {};
    book.sectionNotes[id] = [{ id: 'sec-existing', text: 'Existing note' }];
    try {
      ensureChapterSectionIds(body, id);
      return { ok: true, first: body.children[0].dataset.secId, breakId: body.children[1].dataset.secId, next: body.children[2].dataset.secId };
    } catch (err) {
      return { ok: false, error: String(err && err.stack || err) };
    }
  })()`);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.first, 'sec-existing');
  assert.match(result.breakId, /^sec-/);
  assert.notEqual(result.breakId, result.first);
  assert.equal(result.next, result.breakId);
});

test('a new *** section gets a new ID while the original ID stays', async () => {
  await js(`(() => {
    const id = book.chapterOrder[0];
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-original">One</p><p><br></p>';
    syncChapter(body, id);
    const p = body.children[1];
    body.focus();
    getSelection().collapse(p, 0);
  })()`);
  await press('Enter', '\r');
  await tick(300);
  const ids = await segmentIds();
  assert.equal(ids.length, 2);
  assert.equal(ids[0], 'sec-original');
  assert.match(ids[1], /^sec-/);
  assert.notEqual(ids[0], ids[1]);
});

test('moving section paragraphs preserves their owner ID', async () => {
  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-a">A</p><p class="scene-break" data-sec-id="sec-b">***</p><p data-sec-id="sec-b">B</p>';
    syncChapter(body, book.chapterOrder[0]);
  })()`);
  const before = await segmentIds();
  await js(`(() => {
    moveSection(book.chapterOrder[0], 0, { ch: book.chapterOrder[0], before: null });
  })()`);
  await tick(300);
  const after = await segmentIds();
  assert.ok(after.includes(before[0]));
  assert.ok(after.includes(before[1]));
});

test('Undo of a new *** section restores the original section state', async () => {
  await js(`(() => {
    const id = book.chapterOrder[0];
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p data-sec-id="sec-undo">Before</p><p><br></p>';
    syncChapter(body, id);
    body.focus();
    getSelection().collapse(body.children[1], 0);
  })()`);
  await press('Enter', '\r');
  await tick(300);
  assert.equal((await segmentIds()).length, 2);
  await editKey(wc, 'z');
  await tick(300);
  assert.equal((await segmentIds()).length, 1);
  assert.equal((await segmentIds())[0], 'sec-undo');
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
      await addImportedBooks([{ name: 'Section IDs', chapters: [
        { title: 'One', paras: [{ text: 'One' }] }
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
