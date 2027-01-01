// The paid book in the built plugin, with a small stand-in for the app. This is not the app check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { absent } from './helpers.ts';
import { releaseErrors } from '../release-check.mjs';
import { all, CODE, LINK, load, OLDER, root, settle, sha } from './plugin-app.ts';

const BOOK = { 'Campaign/a.md': 'PUBLIC-a [[b]] %% CANARY-c %%\n', 'Campaign/b.md': 'PUBLIC-b\n', 'Campaign/_plan.md': 'CANARY-plan\n', 'Other/x.md': 'CANARY-x\n' };
const unlocked = { saved: { folder: 'Player pages', code: CODE } };
const written = (p: ReturnType<typeof load>) => p.state.files.get('Player pages/Campaign.html')!;

test('U1: with no code or a wrong code there is no save, and the preview holds the first note only', async () => {
  for (const saved of [null, { folder: 'Player pages', code: 'WRONG-CODE-123456789' }]) {
    const p = load(BOOK, { saved });
    await p.open();
    assert.equal(p.button(), undefined);
    const text = p.text();
    for (const t of ['2 notes in the book, 1 left out, 0 stopped', 'a', 'b', '_plan', 'EUR 7, one time, tax included']) assert.ok(text.includes(t), t);
    assert.ok(!text.includes('PUBLIC') && !text.includes('CANARY'));
    absent(p.frame().attrs.srcdoc, 'PUBLIC-b', 'CANARY');
    assert.equal(p.nodes().find((n) => n.tag === 'a')!.attrs.href, LINK);
    assert.equal(p.state.files.size, 0);
  }
});

test('U2: the right code, with spaces, unlocks and stays after a restart', async () => {
  const p = load(BOOK);
  await p.plugin.onload();
  p.state.tab.display();
  const settings = () => all(p.state.tab.containerEl);
  const input = settings().filter((n) => n.tag === 'input')[1];
  const unlock = settings().find((n) => n.text === 'Unlock')!;
  await input.change('nope');
  await unlock.click();
  assert.ok(p.state.notices.includes('This code does not match.'));
  assert.equal(p.state.saved, null);
  await input.change(`  ${CODE}  `);
  await unlock.click();
  assert.equal(p.state.saved.code, CODE);
  // Changing the folder keeps the code.
  await settings().find((n) => n.tag === 'input')!.change('Out');
  assert.deepEqual(p.state.saved, { folder: 'Out', code: CODE });

  const again = load(BOOK, { saved: p.state.saved });
  await again.open();
  assert.ok(again.button());
});

test('U2: an older code in the list still works', async () => {
  const p = load(BOOK, { saved: { code: OLDER } });
  await p.open();
  assert.ok(p.button());
});

test('P1: nothing is written before Save book, and the saved bytes equal the preview', async () => {
  const p = load(BOOK, unlocked);
  await p.open();
  assert.equal(p.state.files.size, 0);
  assert.equal(p.frame().attrs.sandbox, '');
  const preview = p.frame().attrs.srcdoc;
  // A note edited after the preview changes nothing.
  p.state.reads['Campaign/a.md'] = 'CANARY-later\n';
  await p.tick('b', false);
  await p.tick('b', true);
  assert.equal(p.frame().attrs.srcdoc, preview);
  await p.save();
  assert.equal(written(p).replace(/<a href=/g, '<a data-href='), preview);
  assert.ok(written(p).includes('PUBLIC-a') && !written(p).includes('CANARY'));
});

test('P2: the report is in the window only', async () => {
  const p = load(BOOK, unlocked);
  await p.open();
  assert.ok(p.text().includes('%% CANARY-c %%'));
  await p.save();
  assert.deepEqual([...p.state.files.keys()], ['Player pages', 'Player pages/Campaign.html']);
  assert.ok(!JSON.stringify([...p.state.files, p.state.saved, p.state.notices]).includes('CANARY'));
});

test('ticks and the title rebuild the preview', async () => {
  const p = load(BOOK, unlocked);
  await p.open();
  await p.tick('_plan', true);
  assert.ok(p.frame().attrs.srcdoc.includes('CANARY-plan'));
  await p.tick('_plan', false);
  await p.tick('b', false);
  assert.ok(!p.frame().attrs.srcdoc.includes('PUBLIC-b'));
  const input = p.nodes().find((n) => n.tag === 'input' && n.attrs.value === 'Campaign')!;
  await input.change('New name');
  await settle();
  assert.ok(p.frame().attrs.srcdoc.includes('<title>New name</title>'));
  await p.save();
  assert.deepEqual([...p.state.files.keys()], ['Player pages', 'Player pages/New name.html']);
});

test('an older book is replaced only after the window says so', async () => {
  const p = load(BOOK, { ...unlocked, files: { 'Player pages': '', 'Player pages/Campaign.html': 'OLD' } });
  await p.open();
  assert.ok(p.text().includes('Player pages/Campaign.html is there already. It will be replaced.'));
  await p.save();
  assert.notEqual(written(p), 'OLD');
});

test('S1: Save is off until the box for stopped notes is ticked', async () => {
  const p = load({ ...BOOK, 'Campaign/bad.md': '%%secret%%\nCANARY-stop\n' }, unlocked);
  await p.open();
  assert.ok(p.text().includes('bad: line 1:'));
  assert.ok(!p.text().includes('CANARY-stop'));
  assert.equal(p.box('Leave out this note').checked, false);
  assert.equal(p.button().disabled, true);
  await p.save();
  assert.equal(p.state.files.size, 0);
  await p.tick('Leave out this note', true);
  assert.equal(p.button().disabled, false);
  await p.save();
  assert.ok(written(p) && !written(p).includes('CANARY'));
});

test('S3: a read error or no note to export writes nothing and keeps the older file', async () => {
  for (const notes of [{ 'Campaign/a.md': 'x\n', 'Campaign/b.md': 'UNREADABLE' }, { 'Campaign/_a.md': 'x\n' }]) {
    const p = load(notes, { ...unlocked, files: { 'Player pages/Campaign.html': 'OLD' } });
    await p.open();
    assert.equal(p.button(), undefined);
    assert.match(p.text(), /No file was written/);
    assert.ok(!p.text().includes('CANARY'));
    assert.deepEqual([...p.state.files], [['Player pages/Campaign.html', 'OLD']]);
  }
});

test('M1: the window names the limit', async () => {
  const p = load(Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`Campaign/n${i}.md`, 'x\n'])), unlocked);
  await p.open();
  assert.match(p.text(), /The limit is 200/);
  assert.equal(p.button(), undefined);
});

test('U3: no network call in the source or in a run', async (t) => {
  for (const name of readdirSync(join(root, 'src')).filter((f) => f !== 'cli.ts')) {
    assert.doesNotMatch(readFileSync(join(root, 'src', name), 'utf8'), /console\.|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|requestUrl|\brequest\(|window\.open|innerHTML|from 'node:/, name);
  }
  const calls = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('network')));
  const p = load(BOOK, unlocked);
  await p.open();
  await p.save();
  assert.equal(calls.mock.callCount(), 0);
});

test('U4: the release check refuses placeholders and test links', () => {
  const good = { codeHashes: [sha('x'.repeat(20))], paymentLink: 'https://buy.stripe.com/abc123' };
  const manifest = { author: 'A Person' };
  assert.deepEqual(releaseErrors(manifest, good), []);
  assert.equal(releaseErrors(manifest, { codeHashes: ['CODE_HASH_TO_SET'], paymentLink: 'PAYMENT_LINK_TO_SET' }).length, 2);
  for (const bad of [{ codeHashes: [] }, { codeHashes: [good.codeHashes[0], 'CODE_HASH_TO_SET'] }, { codeHashes: [sha('')] }, { paymentLink: 'https://buy.stripe.com/test_abc' }, { paymentLink: '' }, { paymentLink: 'http://buy.stripe.com/a' }])
    assert.equal(releaseErrors(manifest, { ...good, ...bad }).length, 1, JSON.stringify(bad));
  assert.equal(releaseErrors({ author: 'AUTHOR_TO_SET' }, good).length, 1);
});

test('the release build fails with placeholders, and with real values fills one folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-'));
  try {
    for (const f of ['src', 'esbuild.config.mjs', 'release-check.mjs', 'manifest.json', 'release.json', 'styles.css']) cpSync(join(root, f), join(dir, f), { recursive: true });
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    const put = (name: string, data: object) => writeFileSync(join(dir, name), JSON.stringify(data));
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    // The test sets its own values, so it does not depend on what the repo holds.
    put('manifest.json', { ...manifest, author: 'AUTHOR_TO_SET' });
    put('release.json', { codeHashes: ['CODE_HASH_TO_SET'], paymentLink: 'PAYMENT_LINK_TO_SET' });
    const run = () => spawnSync(process.execPath, ['esbuild.config.mjs', '--release'], { cwd: dir, encoding: 'utf8' });
    const failed = run();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /AUTHOR_TO_SET[\s\S]*codeHashes[\s\S]*paymentLink/);
    assert.ok(!existsSync(join(dir, 'dist')));
    put('manifest.json', { ...manifest, author: 'A Person' });
    put('release.json', { codeHashes: [sha(CODE)], paymentLink: 'https://buy.stripe.com/abc123' });
    const passed = run();
    assert.equal(passed.status, 0, passed.stderr);
    assert.deepEqual(readdirSync(join(dir, 'dist')).sort(), ['main.js', 'manifest.json', 'styles.css']);
    const main = readFileSync(join(dir, 'dist/main.js'), 'utf8');
    assert.ok(main.includes(sha(CODE)) && !main.includes(CODE));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('K11: a tick taken back before the preview is ready stays out of the preview and the file', async () => {
  const p = load(BOOK, unlocked);
  await p.open();
  const box = p.box('_plan');
  box.checked = true;
  box.onchange();
  box.checked = false;
  box.onchange();
  await settle();
  assert.ok(!p.frame().attrs.srcdoc.includes('CANARY'));
  await p.save();
  assert.ok(written(p).includes('PUBLIC-a') && !written(p).includes('CANARY'));
});

test('K13: a new title that names an older file, then Save at once, writes nothing and warns', async () => {
  const p = load(BOOK, { ...unlocked, files: { 'Player pages': '', 'Player pages/Older.html': 'OLD' } });
  await p.open();
  const input = p.nodes().find((n) => n.tag === 'input' && n.attrs.value === 'Campaign')!;
  input.change('Older');
  await p.save();
  assert.equal(p.state.files.get('Player pages/Older.html'), 'OLD');
  assert.ok(p.text().includes('Player pages/Older.html is there already. It will be replaced.'));
});
