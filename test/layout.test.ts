// The five layout faults of the 1.0.0 app check. The look itself was checked in a headless browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBook, type BookIO } from '../src/book.ts';
import { all, CODE, load, root, settle } from './plugin-app.ts';

const css = () => readFileSync(`${root}/styles.css`, 'utf8');
const unlocked = { saved: { folder: 'Player pages', code: CODE } };

test('nothing shows below the Save bar: it sits on the edge of the window', () => {
  assert.match(css(), /\.modal\.che-export \{[^}]*padding-bottom: 0;/);
  // Margins inside the bar must not open a clear strip under it.
  assert.match(css(), /\.che-actions \{[^}]*display: flow-root;/);
  assert.match(css(), /\.che-actions \.setting-item \{[^}]*margin: 0;/);
});

test('the preview keeps a useful height', () => {
  assert.match(css(), /\.che-preview \{[^}]*min-height: 280px;/);
});

test('on a wide screen the book text is in the middle of the space beside the contents', async () => {
  const io: BookIO = { read: async () => new TextEncoder().encode('x\n'), resolve: () => null, image: async () => null };
  const made = await createBook('V', ['V/a.md'], io).make(new Set(['V/a.md']));
  assert.ok(made.ok);
  const page = made.page('Book');
  assert.ok(page.ok);
  // The contents take 17rem. The text box is 42.5rem wide.
  assert.ok(page.html.includes('body{margin:2rem 2rem 4rem max(19rem,calc(50% - 12.75rem))}'));
});

test('each title stands once on its line; the file name shows only when it differs', async () => {
  const p = load({ 'Campaign/Gull.md': 'x\n', 'Campaign/N/Bob.md': 'x\n', 'Campaign/P/Bob.md': 'x\n' }, unlocked);
  await p.open();
  const rows = p.nodes().filter((n) => n.cls === 'che-note').map((row) => row.children.slice(1).map((c: any) => c.text));
  assert.deepEqual(rows, [['Bob'], ['Bob (2)', 'P/Bob'], ['Gull']]);
});

test('after unlock the settings show "Unlocked", no code box, and a way to enter another code', async () => {
  const p = load({}, unlocked);
  await p.plugin.onload();
  p.state.tab.display();
  await settle();
  const nodes = () => all(p.state.tab.containerEl);
  assert.ok(nodes().some((n) => n.text === 'Unlocked'));
  // The one box left is the export folder.
  assert.equal(nodes().filter((n) => n.tag === 'input').length, 1);
  assert.ok(!nodes().some((n) => n.text === 'Unlock'));
  await nodes().find((n) => n.text === 'Enter another code').click();
  assert.equal(nodes().filter((n) => n.tag === 'input').length, 2);
  assert.ok(nodes().some((n) => n.text === 'Unlock'));
});
