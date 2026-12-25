'use strict';

const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const name of fs.readdirSync(os.tmpdir())) {
  const pid = /^neo-chapter-goals-test-(\d+)-/.exec(name);
  if (!pid || +pid[1] === process.pid) continue;
  try { process.kill(+pid[1], 0); continue; } catch (err) { if (err.code === 'EPERM') continue; }
  fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `neo-chapter-goals-test-${process.pid}-`));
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
const goalRow = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const row = document.querySelector('.nav-item[data-id="' + id + '"] .n-words');
  return row ? row.textContent : '';
})()`);
const cardGoal = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  if (document.getElementById('editor-view').classList.contains('board-on')) {
    const card = [...document.querySelectorAll('#outline-board .ob-cell[data-kind="chapter"]')].find((cell) => cell.dataset.ch === id);
    return card ? (card.querySelector('.ob-chapter-goal')?.textContent || '') : '';
  }
  return '';
})()`);
const goalIcon = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const icon = document.querySelector('.nav-item[data-id="' + id + '"] .n-goal-done');
  return icon ? icon.textContent : '';
})()`);
const goalTextColor = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const count = document.querySelector('.nav-item[data-id="' + id + '"] .n-words');
  return count ? getComputedStyle(count).color : '';
})()`);
const outlineCount = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const count = document.querySelector('.ol-chapter[data-ch-id="' + id + '"] .ol-count');
  return count ? count.textContent : '';
})()`);
const outlineGoalIcon = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const icon = document.querySelector('.ol-chapter[data-ch-id="' + id + '"] .ol-goal-done');
  return icon ? icon.textContent : '';
})()`);
const outlineTotal = () => js(`(() => {
  const total = document.querySelector('.ol-goal-total');
  return total ? total.textContent : '';
})()`);
const statusText = () => js(`document.getElementById('word-counter').textContent`);
const statusColor = () => js(`getComputedStyle(document.getElementById('word-counter')).color`);
const outlineCountColor = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const count = document.querySelector('.ol-chapter[data-ch-id="' + id + '"] .ol-count');
  return count ? getComputedStyle(count).color : '';
})()`);
const outlineCountGoalClass = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const count = document.querySelector('.ol-chapter[data-ch-id="' + id + '"] .ol-count');
  return count ? count.className : '';
})()`);
const outlineAlignment = () => js(`(() => {
  const id = book.chapterOrder.find((c) => isStory(c));
  const count = document.querySelector('.ol-chapter[data-ch-id="' + id + '"] .ol-count');
  const total = document.querySelector('.ol-goal-total .ol-total-value');
  if (!count || !total) return null;
  const a = count.getBoundingClientRect();
  const b = total.getBoundingClientRect();
  return { countLeft: a.left, countRight: a.right, totalLeft: b.left, totalRight: b.right };
})()`);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('a chapter without a goal keeps the plain word count', async () => {
  assert.equal(await goalRow(), '2');
});

test('setting a target shows current words / target in the chapter pane', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await setChapterGoalTarget(id, '500');
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '2 / 500');
});

test('a target is reached automatically and card progress is visible', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await setChapterGoalTarget(id, '2');
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '2 / 2');
  assert.equal(await goalIcon(), '');
  await js(`document.querySelector('.tab[data-tab="outline"]').click()`);
  await tick(300);
  assert.match(await cardGoal(), /^2 \/ 2 words$|^2 \/ 2 characters$/);
});

test('deleting words below the target makes the chapter unfinished', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
    body.innerHTML = '<p>One</p>';
    wordCache[id] = null;
    syncChapter(body, id);
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1 / 2');
  assert.equal(await goalIcon(), '');
});

test('a chapter without a target can be marked done manually', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await removeChapterGoal(id);
    await toggleChapterGoalDone(id);
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1');
});

test('the count keeps its normal color when the done status changes', async () => {
  const before = await goalTextColor();
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await toggleChapterGoalDone(id);
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1');
  assert.equal(await goalIcon(), '');
  assert.equal(await goalTextColor(), before);
});

test('the done status can be toggled without losing the target', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await setChapterGoalTarget(id, '500');
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1 / 500');
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await toggleChapterGoalDone(id);
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1 / 500');
});

test('removing a goal restores the plain count and Undo brings it back', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await removeChapterGoal(id);
  })()`);
  await tick(300);
  assert.equal(await goalRow(), '1');

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await setChapterGoalTarget(id, '750');
  })()`);
  await tick(300);
  await js(`(async () => { await structuralUndo(); })()`);
  await tick(300);
  assert.equal(await goalRow(), '1');
});

test('the status bar uses the selected chapter and book goal totals', async () => {
  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    currentChapterId = id;
    const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
    body.innerHTML = '<p>One two</p>';
    wordCache[id] = null;
    syncChapter(body, id);
    await setChapterGoalTarget(id, '2');
    wordMode = 'chapter';
    updateCounters();
  })()`);
  await tick(300);
  assert.equal(await statusText(), '2 / 2');

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
    body.innerHTML = '<p>One</p>';
    wordCache[id] = null;
    syncChapter(body, id);
  })()`);
  await tick(300);
  assert.equal(await statusText(), '1 / 2');

  await js(`(async () => {
    const ids = book.chapterOrder.filter((c) => isStory(c));
    const second = ids[1];
    if (!second) return;
    currentChapterId = second;
    wordMode = 'chapter';
    updateCounters();
  })()`);
  await tick(300);
  if (await js(`book.chapterOrder.filter((c) => isStory(c)).length > 1`)) {
    assert.match(await statusText(), /0 \/|words|characters/);
  }

  await js(`wordMode = 'book'; updateCounters()`);
  await tick(300);
  assert.equal(await statusText(), '1 / 2');
});

test('the Outline list shows plain counts and aligned totals', async () => {
  await js(`library.outlineView = 'list';`);
  await js(`document.querySelector('.tab[data-tab="outline"]').click()`);
  await tick(300);

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await removeChapterGoal(id);
  })()`);
  await tick(300);
  assert.equal(await outlineCount(), '1');
  assert.equal(await outlineGoalIcon(), '');

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await setChapterGoalTarget(id, '2');
  })()`);
  await tick(300);
  assert.equal(await outlineCount(), '1 / 2');
  assert.equal(await outlineGoalIcon(), '');

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
    body.innerHTML = '<p>One two</p>';
    wordCache[id] = null;
    syncChapter(body, id);
  })()`);
  await tick(300);
  assert.equal(await outlineCount(), '2 / 2');
  assert.equal(await outlineGoalIcon(), '');
  const color = await outlineCountColor();
  assert.match(await outlineTotal(), /^(?:Total|Gesamt)?2 \/ 2$/);
  const aligned = await outlineAlignment();
  assert.ok(aligned);
  assert.ok(Math.abs(aligned.countRight - aligned.totalRight) <= 1);

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
    body.innerHTML = '<p>One</p>';
    wordCache[id] = null;
    syncChapter(body, id);
  })()`);
  await tick(300);
  assert.equal(await outlineCount(), '1 / 2');
  assert.equal(await outlineGoalIcon(), '');

  await js(`(async () => {
    const id = book.chapterOrder.find((c) => isStory(c));
    await removeChapterGoal(id);
    await toggleChapterGoalDone(id);
  })()`);
  await tick(300);
  assert.equal(await outlineCount(), '1');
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
      await addImportedBooks([{ name: 'Chapter Goals', chapters: [
          { title: 'One', paras: [{ text: 'Two words' }] },
          { title: 'Two', paras: [{ text: '' }] }
      ] }], library.shelves[0]);
      await openBook(library.shelves[0].bookIds[library.shelves[0].bookIds.length - 1]);
      const id = book.chapterOrder.find((c) => isStory(c));
      const body = document.querySelector('.chapter[data-id="' + id + '"] .chapter-body');
      body.innerHTML = '<p>One two</p>';
      syncChapter(body, id);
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
