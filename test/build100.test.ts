// Build 1.0.0: the last polish, and faults N1 to N5 of the 0.4.0 check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createBook, type BookIO } from '../src/book.ts';
import { note, ok, absent, present } from './helpers.ts';
import { all, CODE, LINK, load, root, settle } from './plugin-app.ts';

const BOOK = { 'Campaign/a.md': 'PUBLIC-a [[b]]\n', 'Campaign/b.md': 'PUBLIC-b\n' };
const unlocked = { saved: { folder: 'Player pages', code: CODE } };
const find = (p: ReturnType<typeof load>, text: string) => p.nodes().find((n) => n.text === text);

test('after a book is saved, a button opens the page; not on mobile', async () => {
  const p = load(BOOK, unlocked);
  await p.open();
  await p.save();
  assert.ok(find(p, 'Book saved: Player pages/Campaign.html'));
  assert.equal(p.button(), undefined);
  assert.deepEqual(p.state.opened, []);
  await find(p, 'Open in browser').click();
  assert.deepEqual(p.state.opened, ['/vault/Player pages/Campaign.html']);
  await find(p, 'Close').click();
  assert.equal(p.state.modal, null);

  const phone = load(BOOK, { ...unlocked, desktop: false });
  await phone.open();
  await phone.save();
  assert.ok(find(phone, 'Close'));
  assert.equal(find(phone, 'Open in browser'), undefined);
});

test('the warning, the reason and the Save button share a footer that stays in sight', async () => {
  const p = load(BOOK, { ...unlocked, files: { 'Player pages/Campaign.html': 'OLD' } });
  await p.open();
  const foot = p.state.modal.contentEl.children.at(-1);
  assert.equal(foot.cls, 'che-actions');
  assert.ok(all(foot).some((n) => n.text.includes('It will be replaced.')));
  assert.ok(all(foot).some((n) => n.text === 'Save book'));
  assert.match(readFileSync(`${root}/styles.css`, 'utf8'), /\.che-actions \{[^}]*position: sticky; bottom: 0;/);
});

test('stopped notes: no codes, a line button, and the tick box next to the list', async () => {
  const p = load({ ...BOOK, 'Campaign/bad.md': 'x\n%%secret%%\nCANARY\n' }, unlocked);
  await p.open();
  assert.doesNotMatch(p.text(), /\b[UD]\d+\b/);
  assert.ok(p.text().includes('bad: line 2: a secret block is not closed'));
  const kids = p.state.modal.contentEl.children;
  const list = kids.findIndex((n: any) => n.tag === 'ul' && all(n).some((c: any) => c.text === 'Go to line 2'));
  assert.ok(all(kids[list + 1]).some((n: any) => n.text === 'Leave out this note'));
  assert.ok(find(p, 'Save book is off: tick the box under "Stopped" first.'));
  await p.tick('Leave out this note', true);
  assert.equal(find(p, 'Save book is off: tick the box under "Stopped" first.'), undefined);
  await find(p, 'Go to line 2').onclick();
  await settle();
  assert.equal(p.state.openedFile, 'Campaign/bad.md');
  assert.deepEqual(p.state.cursor, { line: 1, ch: 0 });

  const two = load({ ...BOOK, 'Campaign/c.md': '%%secret%%\n', 'Campaign/d.md': '%%secret%%\n' }, unlocked);
  await two.open();
  assert.ok(find(two, 'Leave out these 2 notes'));
});

test('the locked window previews the title, the contents and the first note only', async () => {
  const p = load({ 'Campaign/a.md': 'PUBLIC-first %% CANARY %%\n', 'Campaign/b.md': 'PUBLIC-second\n', 'Campaign/_x.md': 'CANARY-x\n' });
  await p.open();
  assert.ok(find(p, 'Saving a player book is the paid part.'));
  const frame = p.frame();
  assert.equal(frame.attrs.sandbox, '');
  const html = frame.attrs.srcdoc;
  present(html, '<h1 class="book-title">Campaign</h1>', '>a</a></li>', '>b</a></li>', 'PUBLIC-first');
  absent(html, 'PUBLIC-second', 'CANARY', '<script', 'type="search"', ' href=');
  assert.equal(html.match(/<section class="note"/g).length, 1);
  assert.equal(p.button(), undefined);
  assert.equal(p.nodes().some((n) => n.tag === 'button' && /save/i.test(n.text)), false);
  assert.equal(p.state.files.size, 0);
});

test('settings show the buy link while locked and "Unlocked" after a right code', async () => {
  const p = load(BOOK);
  await p.plugin.onload();
  p.state.tab.display();
  await settle();
  const nodes = () => all(p.state.tab.containerEl);
  assert.equal(nodes().find((n) => n.tag === 'a').attrs.href, LINK);
  assert.ok(!nodes().some((n) => n.text === 'Unlocked'));
  await nodes().filter((n) => n.tag === 'input')[1].change(CODE);
  await nodes().find((n) => n.text === 'Unlock').click();
  await settle();
  assert.ok(nodes().some((n) => n.text === 'Unlocked'));
  assert.ok(!nodes().some((n) => n.tag === 'a'));
});

test('the report count reads as words for one and for many', async () => {
  for (const [source, heading] of [['x\n', 'Removal report: 0 items'], ['%% a %%\n', 'Removal report: 1 item'], ['%% a %%\n\n%% b %%\n', 'Removal report: 2 items']]) {
    const p = load({ 'Campaign/a.md': source }, unlocked);
    await p.open();
    assert.ok(find(p, heading), heading);
  }
});

const io = (files: Record<string, string>): BookIO => ({ read: async (p) => new TextEncoder().encode(files[p]), resolve: () => null, image: async () => null });
const page = async (files: Record<string, string>) => {
  const book = createBook('V', Object.keys(files), io(files));
  const made = await book.make(new Set(Object.keys(files)));
  assert.ok(made.ok);
  const result = made.page('Book');
  assert.ok(result.ok);
  return result.html;
};

test('equal names are numbered', async () => {
  const html = await page({ 'V/a/Inn.md': 'x\n', 'V/b/Inn.md': 'x\n', 'V/c/Inn.md': 'x\n' });
  assert.deepEqual([...html.matchAll(/<h1>([^<]*)<\/h1>/g)].map((m) => m[1]), ['Inn', 'Inn (2)', 'Inn (3)']);
});

test('a book search with no match says so', async () => {
  const html = await page({ 'V/a.md': 'x\n' });
  // It sits in the search line, which print hides.
  present(html, '<span hidden>Nothing found.</span></p>', '@media print{.search,.back{display:none}');
});

test('N1: a same-note link shows a heading that holds a tag or a block id', () => {
  present(ok('## Den #x\n\nSee [[#Den]].\n').body, 'See Den.');
  present(ok('## Lair ^ab1\n\nSee [[#Lair]].\n').body, 'See Lair.');
  absent(ok('## Den #CANARY\n\nSee [[#Den]].\n').html, 'CANARY');
});

test('N2: a same-note link to a heading with a link in it prints no path', () => {
  for (const heading of ['[Lair](CANARY/x.md)', '![a](CANARY.png)', '[[CANARY/x|Lair]]']) {
    absent(ok(`## ${heading}\n\nSee [[#${heading.replace(/\]\]$/, '')}]].\n`).html, 'CANARY');
  }
  absent(ok('## [Lair](CANARY/x.md)\n\nSee [[#[Lair](CANARY/x.md)]].\n').html, 'CANARY');
});

test('N3: a first heading that differs only in letter case is not printed twice', async () => {
  const html = await page({ 'V/Harbour.md': '# harbour\n\ntext\n' });
  assert.equal(html.match(/<h1>/g)!.length, 1);
});

test('N4: no link inside a link', () => {
  for (const label of ['https://a.example', '<https://a.example>', 'see https://a.example[[x]]']) {
    const { body } = ok(`[${label}](http://b.example)\n`);
    assert.equal(body.match(/<a /g)!.length, 1, label);
    present(body, 'href="http://b.example"', 'https://a.example');
  }
});

test('N5: a zero-width space or another invisible sign does not end a tag', () => {
  for (const sign of ['\u200B', '\u200C', '\u2060', '\uFEFF', '\u00AD']) {
    const { html } = ok(note(`x #\u2694${sign}CANARY y`));
    absent(html, 'CANARY');
  }
});

test('release files: 1.0.0 and the description', () => {
  const read = (f: string) => JSON.parse(readFileSync(`${root}/${f}`, 'utf8'));
  const manifest = read('manifest.json');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.description, 'Export TTRPG campaign notes as HTML pages for your players, with marked secrets removed. One note is free, a folder book costs EUR 7. Built and supported by AI agents for a human owner.');
  const lock = read('package-lock.json');
  assert.deepEqual([read('package.json').version, lock.version, lock.packages[''].version], Array(3).fill('1.0.0'));
  assert.equal(read('versions.json')['1.0.0'], manifest.minAppVersion);
});

test('the company name is in no code file (the support address is in the public pages)', () => {
  const name = new RegExp(['ward', 'leaf'].join(''), 'i');
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (/^(node_modules|\.git)(\/|$)|\.md$/.test(file)) continue;
    let text: string;
    try { text = readFileSync(`${root}/${file}`, 'latin1'); } catch { continue; }
    assert.ok(!name.test(text) && !name.test(file), file);
  }
});
