// End-to-end tests for Markdown list markers typed at a paragraph start.
// NEO runs on a throwaway library and only the chapter editor is exercised.

'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-markdown-lists-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-markdown-lists-test-${process.pid}-`));
app.setPath('userData', path.join(tmp, 'app'));
app.setPath('documents', tmp);
fs.mkdirSync(path.join(tmp, 'NEO Library'));
fs.writeFileSync(path.join(tmp, 'NEO Library', 'library.json'), JSON.stringify({
  authorName: '', penNames: [], firstRunDone: true, moreFeatures: true, pageTheme: 'night',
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
const type = async (text) => {
  for (const c of text) await press(c === ' ' ? 'Space' : c, c);
};
const enter = () => press('Enter', '\r');

async function resetPage() {
  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.innerHTML = '<p><br></p><p><br></p>';
    body.focus();
    getSelection().collapse(body.children[0], 0);
    syncChapter(body, book.chapterOrder[0]);
    enterRun = 0;
  })()`);
  await tick(80);
}
async function caret(index) {
  await js(`(() => {
    const body = document.querySelector('.chapter-body');
    body.focus();
    getSelection().collapse(body.children[${index}], 0);
  })()`);
  await tick(80);
}
const paras = () => js(`[...document.querySelector('.chapter-body').children].map((p) => ({
  cls: p.className,
  text: p.textContent,
  number: p.dataset.listNumber || null
}))`);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('- starts an unordered list and Enter makes the next point', async () => {
  await resetPage();
  await type('- ');
  let ps = await paras();
  assert.equal(ps[0].cls, 'neo-list neo-list-unordered');
  assert.equal(ps[0].text, '');
  await type('One');
  await enter();
  ps = await paras();
  assert.equal(ps[0].text, 'One');
  assert.equal(ps[1].cls, 'neo-list neo-list-unordered');
  assert.equal(ps[1].text, '');
  await enter();
  ps = await paras();
  assert.equal(ps[1].cls, '');
});

test('1. starts an ordered list and Enter increases the number', async () => {
  await resetPage();
  await caret(1);
  await type('1. ');
  let ps = await paras();
  assert.equal(ps[1].cls, 'neo-list neo-list-ordered');
  assert.equal(ps[1].number, '1');
  await type('One');
  await enter();
  ps = await paras();
  assert.equal(ps[1].text, 'One');
  assert.equal(ps[2].cls, 'neo-list neo-list-ordered');
  assert.equal(ps[2].number, '2');
  await enter();
  ps = await paras();
  assert.equal(ps[2].cls, '');
  assert.equal(ps[2].number, null);
});

test('a dash in ordinary writing is still replaced normally', async () => {
  await resetPage();
  await type('One - ');
  const ps = await paras();
  assert.match(ps[0].text, /^One [–—] $/);
  assert.notEqual(ps[0].cls, 'neo-list neo-list-unordered');
});

test('Undo after starting a list brings the marker back', async () => {
  await resetPage();
  await type('- ');
  assert.equal((await paras())[0].cls, 'neo-list neo-list-unordered');
  await editKey(wc, 'z');
  await tick(300);
  const ps = await paras();
  assert.equal(ps[0].cls, '');
  assert.equal(ps[0].text, '-');
});

test('Markdown typing off does not stop list markers', async () => {
  await js(`library.markdownOff = true`);
  await resetPage();
  await type('- ');
  let ps = await paras();
  assert.equal(ps[0].cls, 'neo-list neo-list-unordered');
  assert.equal(ps[0].text, '');
  await js(`delete library.markdownOff`);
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
      await addImportedBooks([{ name: 'Markdown Lists', chapters: [
        { title: 'One', paras: [{ text: '' }, { text: '' }] }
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
