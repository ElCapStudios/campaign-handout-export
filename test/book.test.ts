// The paid book: spec 2 acceptance checks for the core (no app).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createBook, leftOut, type BookIO } from '../src/book.ts';
import { exportNote } from '../src/export.ts';
import { note, absent, present } from './helpers.ts';

type Files = Record<string, string>;
const PNG = (s: string) => `data:image/png;base64,${Buffer.from(s).toString('base64')}`;

// Paths are vault paths. A link resolves by full path, then by name.
function io(files: Files, images: Record<string, string> = {}, reads: string[] = []): BookIO {
  const find = (all: string[], t: string) => {
    const want = t.toLowerCase();
    return all.find((p) => p.toLowerCase() === want) ?? all.find((p) => p.toLowerCase().endsWith(`/${want}`)) ?? null;
  };
  return {
    read: async (p) => {
      if (files[p] === 'UNREADABLE') throw new Error('CANARY-error');
      return new TextEncoder().encode(files[p]);
    },
    resolve: (t) => find(Object.keys(files), /\.md$/i.test(t) ? t : `${t}.md`),
    image: async (t) => {
      const p = find(Object.keys(images), t);
      reads.push(p ?? t);
      if (p && images[p] === 'UNREADABLE') throw new Error('unreadable');
      return p ? images[p] : null;
    },
  };
}

async function build(files: Files, o: { folder?: string; images?: Record<string, string>; title?: string; tick?: string[]; untick?: string[] } = {}) {
  const folder = o.folder ?? 'V';
  const reads: string[] = [];
  const book = createBook(folder, Object.keys(files), io(files, o.images, reads));
  const included = new Set(book.notes.filter((n) => !n.reason).map((n) => n.path));
  for (const p of o.tick ?? []) included.add(p);
  for (const p of o.untick ?? []) included.delete(p);
  const scan = await book.scan(included);
  const made = await book.make(included);
  const page = made.ok ? made.page(o.title ?? 'Book') : made;
  return { book, included, scan, made, reads, page, html: page.ok ? page.html : '' };
}
const sections = (html: string) => [...html.matchAll(/<section class="note" id="(n\d+)">\n<h1>([^<]*)<\/h1>\n([\s\S]*?)\n<\/section>(?=\n<section class="note"|\n<\/main>)/g)].map((m) => ({ id: m[1], title: m[2], body: m[3] }));
const toc = (html: string) => [...html.slice(html.indexOf('<nav>'), html.indexOf('</nav>')).matchAll(/<a href="#(n\d+)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);
const stopped = note('%%secret%%', 'CANARY-stopbody');

test('B1: subfolders give one page with each note once and each title in the contents', async () => {
  const { html } = await build({ 'V/Zoo.md': 'PUBLIC-z\n', 'V/Sub/Inn.md': 'PUBLIC-i\n', 'V/Sub/Deep/Ale.md': 'PUBLIC-a\n', 'V/Town/Inn.md': 'PUBLIC-t\n' });
  assert.deepEqual(toc(html), [['n1', 'Ale'], ['n2', 'Inn'], ['n3', 'Inn (2)'], ['n4', 'Zoo']]);
  assert.deepEqual(sections(html).map((s) => s.title), ['Ale', 'Inn', 'Inn (2)', 'Zoo']);
  for (const c of ['PUBLIC-z', 'PUBLIC-i', 'PUBLIC-a', 'PUBLIC-t']) assert.equal(html.split(c).length, 2, c);
});

test('B1: a note outside the picked folder is not read', () => {
  const book = createBook('V', ['V/a.md', 'Vx/b.md', 'c.md', 'V/p.png'], io({}));
  assert.deepEqual(book.notes.map((n) => n.path), ['V/a.md']);
  assert.deepEqual(createBook('', ['a.md', 'x/b.md'], io({})).notes.map((n) => n.path), ['a.md', 'x/b.md']);
});

test('B2: the body of a note in a book equals the body of its own export', async () => {
  const source = note('---', 'key: CANARY-prop', '---', '# PUBLIC %% CANARY-c %%', '%%secret%%', 'CANARY-s', '%%/secret%%', '> [!note]- PUBLIC2', '> #CANARY-tag text', '<!-- CANARY-h -->', '[web](https://x.example "CANARY-title") `code`');
  const { html } = await build({ 'V/a.md': source });
  const alone = exportNote(source, 'x');
  assert.ok(alone.ok);
  assert.equal(sections(html)[0].body, alone.html.slice(alone.html.indexOf('<main>\n') + 7, alone.html.indexOf('\n</main>')));
  absent(html, 'CANARY');
});

test('B2: every stop code stops the same note inside a book, on the same line', async () => {
  const cases = ['%% a\nb %%', '%%secret%%', '%%/secret%%', 'x %%secret%%', '> %%secret%%\n%%/secret%%', '%% DM only %%', '```', '```\n%%\n```', '> [!secret] x', '<b>x</b>', '[a](x', 'a\u0000', 'a ` b', '  - ```x y', '$a `b` c$'];
  for (const text of cases) {
    const source = `PUBLIC\n${text}\n`;
    const alone = exportNote(source, 'x');
    const { scan, html } = await build({ 'V/bad.md': source, 'V/good.md': 'OK\n' });
    assert.ok(!alone.ok, text);
    assert.deepEqual(scan.stopped, [{ path: 'V/bad.md', rel: 'bad', stop: alone.stop }], text);
    assert.deepEqual(toc(html), [['n1', 'good']], text);
  }
});

test('B3: links between notes go to the right note', async () => {
  const { html } = await build({
    'V/a.md': note('[[Town]] [[Town|the town]] [[Sub/Inn#Rooms|bed]] [[Inn^blk]] [md](Sub/Inn.md) [md2](Sub/Inn#Rooms "t") [ref][r] [[My Note]] [sp](My%20Note.md) [an](<My Note.md>)', '', '[r]: Town.md', '', 'foot[^1]', '', '[^1]: see [[Town]]'),
    'V/Town.md': 'x\n', 'V/Sub/Inn.md': 'y\n', 'V/My Note.md': 'z\n',
  });
  const id = Object.fromEntries(toc(html).map(([i, t]) => [t, i]));
  const links = [...sections(html).find((s) => s.title === 'a')!.body.matchAll(/<a href="#([^"]+)">([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]).filter(([t]) => !/^\d+$/.test(t));
  assert.deepEqual(links, [['Town', id.Town], ['the town', id.Town], ['bed', id.Inn], ['Inn', id.Inn], ['md', id.Inn], ['md2', id.Inn], ['ref', id.Town], ['My Note', id['My Note']], ['sp', id['My Note']], ['an', id['My Note']], ['Town', id.Town]]);
});

test('B3: a link to the same note is plain text', async () => {
  const { html } = await build({ 'V/a.md': '[[a]] [[a|me]] [me2](a.md) [[#Head|here]] [h](#Head)\n' });
  assert.equal(sections(html)[0].body, '<p>a me me2 here h</p>');
});

test('B3: a link inside a link label is not a second link', async () => {
  const { html } = await build({ 'V/a.md': '[see [[b]] here](b.md) [see [[b]]](https://x.example)\n', 'V/b.md': 'x\n' });
  assert.equal(sections(html)[0].body.match(/<a /g)!.length, 2);
});

test('X1: links to left-out, stopped, outside and missing notes look the same', async () => {
  const pages: string[] = [];
  for (const target of ['_CanaryDir/CanaryName', 'CanaryDir/CanaryName-stop', 'Out-CanaryDir/CanaryName', 'CanaryDir/CanaryName-none']) {
    const files: Files = {
      'V/a.md': note(`[[${target}|alias]] [alias2](${target}.md) [[${target}|**b**]] [alias3](${target})`),
      'V/_CanaryDir/CanaryName.md': 'CANARY-left\n',
      'V/CanaryDir/CanaryName-stop.md': stopped,
      'Out-CanaryDir/CanaryName.md': 'CANARY-outside\n',
    };
    const { html } = await build(files);
    absent(html, 'CanaryDir', 'CanaryName', 'CANARY');
    pages.push(sections(html)[0].body);
  }
  assert.equal(new Set(pages).size, 1, pages.join('\n'));
  assert.equal(pages[0], '<p>alias alias2 **b** alias3</p>');
});

test('X2: titles of left-out and stopped notes are absent', async () => {
  const { html } = await build({ 'V/a.md': 'PUBLIC\n', 'V/_CANARY-1.md': 'x\n', 'V/CANARY-2.md': stopped, 'V/gm/CANARY-3.md': 'x\n' });
  assert.deepEqual(toc(html), [['n1', 'a']]);
  absent(html, 'CANARY');
});

test('X3: one fixed script, no index, and search finds no hidden text', async () => {
  const a = await build({ 'V/a.md': note('PUBLIC-one %% CANARY-sec %%'), 'V/_b.md': 'CANARY-left\n', 'V/c.md': stopped });
  const b = await build({ 'W/z.md': 'PUBLIC-two\n' }, { folder: 'W', title: 'Other' });
  const scripts = (h: string) => [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts(a.html).length, 1);
  assert.deepEqual(scripts(a.html), scripts(b.html));
  assert.equal(a.html.match(/<script/g)!.length, 1);
  for (const c of ['CANARY-sec', 'CANARY-left', 'CANARY-stopbody']) absent(a.html, c);
  const hash = createHash('sha256').update(scripts(a.html)[0]).digest('base64');
  present(a.html, `script-src 'sha256-${hash}'`);
});

test('X4: every id and # link is n<number>, with no gap', async () => {
  const { html } = await build({
    'V/CANARY-name.md': note('# CANARY-head', 'a[^CANARY-label] b^[inline] [[other]]', '', '[^CANARY-label]: foot'),
    'V/other.md': note('c[^1]', '', '[^1]: d'),
    'V/_x.md': 'y\n', 'V/bad.md': stopped,
  });
  const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]).filter((i) => i !== 'q' && i !== 'contents');
  const hrefs = [...html.matchAll(/href="#([^"]*)"/g)].map((m) => m[1]).filter((h) => h !== 'contents');
  for (const v of [...ids, ...hrefs]) assert.match(v, /^n\d+(-fn\d+)?$/);
  assert.deepEqual(ids.filter((i) => /^n\d+$/.test(i)), ['n1', 'n2']);
  assert.equal(new Set(ids).size, ids.length);
  for (const h of hrefs) assert.ok(ids.includes(h), h);
  for (const m of html.matchAll(/(?:id|class|href)="([^"]*)"/g)) assert.doesNotMatch(m[1], /canary/i);
  assert.equal(html.match(/href="#contents"/g)!.length, 1);
});

test('X5: image names are absent, and images of hidden text are never read', async () => {
  const images = { 'V/img/CANARY-pub.png': PNG('PUBLIC'), 'V/CANARY-sec.png': PNG('SECRETBYTES1'), 'V/CANARY-left.png': PNG('SECRETBYTES2'), 'V/CANARY-stop.png': PNG('SECRETBYTES3') };
  const { html, reads } = await build({
    'V/a.md': note('![[CANARY-pub.png]]', '%%secret%%', '![[CANARY-sec.png]]', '%%/secret%%'),
    'V/_b.md': '![[CANARY-left.png]]\n',
    'V/c.md': note('![[CANARY-stop.png]]', '<b>x</b>'),
  }, { images });
  assert.deepEqual(reads, ['V/img/CANARY-pub.png']);
  assert.equal(html.match(/<img /g)!.length, 1);
  present(html, 'img-src data:');
  absent(html, 'CANARY', 'SECRETBYTES');
});

test('X6: vault, folder, user path and property names are absent', async () => {
  const { html } = await build({ 'CANARY-vault/Players/CANARY-sub/a.md': note('---', 'title: CANARY-prop', 'aliases: [CANARY-alias]', '---', 'PUBLIC [[CANARY-vault/Players/CANARY-sub/a|me]]') }, { folder: 'CANARY-vault/Players', title: 'Players' });
  absent(html, 'CANARY');
  present(html, '<title>Players</title>');
});

test('L1: name rules', async () => {
  const out = ['_x.md', 'DM notes.md', 'the-secret.md', 'gm/a.md', 'gm/deep/b.md', 'Town/_old/c.md', 'GMs.md', 'x (Secrets).md'];
  const inside = ['secretary.md', 'dmg.md', 'Town/a.md', 'a_b.md', 'gm1.md'];
  const book = createBook('V', [...out, ...inside].map((p) => `V/${p}`), io({}));
  assert.deepEqual(book.notes.filter((n) => n.reason).map((n) => n.rel + '.md').sort(), out.sort());
  assert.deepEqual(book.notes.filter((n) => !n.reason).map((n) => n.rel + '.md').sort(), inside.sort());
  // The rule does not apply to the picked folder itself.
  assert.deepEqual(createBook('_gm', ['_gm/a.md'], io({})).notes[0].reason, null);
  assert.equal(leftOut('Town/a'), null);
  assert.match(leftOut('gm/a')!, /folder/i);
});

test('L1: a left-out note can be ticked in', async () => {
  const { html } = await build({ 'V/_a.md': 'PUBLIC\n' }, { tick: ['V/_a.md'] });
  assert.deepEqual(toc(html), [['n1', '_a']]);
});

test('L2: an unticked note behaves as a left-out note', async () => {
  const link = (t: string) => note(`[[${t}|alias]] [b](${t}.md)`, '![[CANARY.png]]'.slice(0, 0) + 'x');
  const a = await build({ 'V/a.md': link('CanaryDir/CanaryName'), 'V/CanaryDir/CanaryName.md': note('CANARY-body', '![[CANARY.png]]') }, { untick: ['V/CanaryDir/CanaryName.md'], images: { 'V/CANARY.png': PNG('SECRETBYTES') } });
  const b = await build({ 'V/a.md': link('CanaryDir/CanaryName') });
  assert.equal(a.html, b.html);
  assert.deepEqual(a.reads, []);
  absent(a.html, 'Canary', 'SECRETBYTES');
});

test('S2: all stopped notes are listed at once, with line and code and no note text', async () => {
  const { scan } = await build({ 'V/a.md': 'x\n%%secret%%\nCANARY\n', 'V/b.md': '<i>CANARY</i>\n', 'V/c.md': 'ok\n' });
  assert.deepEqual(scan.stopped.map((s) => [s.rel, s.stop.line, s.stop.code]), [['a', 2, 'U4'], ['b', 1, 'U12']]);
  assert.ok(!JSON.stringify(scan.stopped).includes('CANARY'));
});

test('S3: a read error or an empty book gives no page', async () => {
  await assert.rejects(build({ 'V/a.md': 'x\n', 'V/b.md': 'UNREADABLE' }));
  await assert.rejects(build({ 'V/a.md': '![[p.png]]\n' }, { images: { 'V/p.png': 'UNREADABLE' } }));
  for (const files of [{}, { 'V/_a.md': 'x\n' }, { 'V/a.md': stopped }] as Files[]) {
    const { made } = await build(files);
    assert.ok(!made.ok);
  }
});

test('P2: each removal and unlinked link is in the report once, with note and line', async () => {
  const { made, html } = await build({
    'V/a.md': note('[[b]] [[Gone]]', '[[CANARY-dir/Lost]]', '[[Gone|al]] [[b#CANARY-head]]', '%% CANARY-c %%'),
    'V/b.md': 'plain\n', 'V/c.md': '[[a]]\n',
  });
  assert.ok(made.ok);
  assert.deepEqual(made.report.map((r) => [r.rel, r.items.map((i) => `${i.line} ${i.type} ${i.text}`)]), [['a', [
    '1 unlinked [[Gone]]', '2 unlinked [[CANARY-dir/Lost]]', '3 link [[Gone|al]]', '3 link [[b#CANARY-head]]', '4 comment %% CANARY-c %%',
  ]]]);
  absent(html, 'CANARY');
});

test('M1: 200 notes save, 201 do not', async () => {
  const files = (n: number): Files => Object.fromEntries(Array.from({ length: n }, (_, i) => [`V/n${i}.md`, 'x\n']));
  assert.ok((await build(files(200))).page.ok);
  const over = await build(files(201));
  assert.ok(!over.page.ok);
  assert.match(over.page.message, /201.*200/);
  // Stopped notes are not in the book, so they do not count.
  assert.ok((await build({ ...files(200), 'V/bad.md': stopped })).page.ok);
});

test('M1: 25,000,000 bytes save, one byte more does not', async () => {
  const size = async (n: number) => (await build({ 'V/a.md': '![[p.png]] é\n' }, { images: { 'V/p.png': `data:image/png;base64,${'A'.repeat(n)}` } })).page;
  const small = await size(4);
  assert.ok(small.ok);
  const pad = 4 + 25_000_000 - Buffer.byteLength(small.html);
  const exact = await size(pad);
  assert.ok(exact.ok);
  assert.equal(Buffer.byteLength(exact.html), 25_000_000);
  const over = await size(pad + 1);
  assert.ok(!over.ok);
  assert.match(over.message, /25000001.*25000000/);
});

test('H1: one page with no external request and a strict policy', async () => {
  const { html } = await build({ 'V/a.md': '[w](https://x.example)\n' }, { title: 'A <b>' });
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-[A-Za-z0-9+/=]+'">/);
  assert.doesNotMatch(html, /<link|<script src|<img|url\(|@import|<iframe|<form/);
  present(html, '<title>A &lt;b&gt;</title>');
});

// The page's own script, run against a small stand-in for the page.
function runSearch(html: string) {
  const el = (text: string) => { const c = new Set<string>(); return { textContent: text, classes: c, classList: { toggle: (n: string, on: boolean) => void (on ? c.add(n) : c.delete(n)) } }; };
  const notes = sections(html).map((s) => el(`${s.title}\n${s.body.replace(/<[^>]*>/g, '')}`));
  const items = toc(html).map(([, t]) => el(t));
  let input = () => {};
  const box = { value: '', nextElementSibling: { hidden: true }, parentNode: { hidden: true }, addEventListener: (_: string, f: () => void) => { input = f; } };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
    document: { getElementById: () => box, querySelectorAll: (s: string) => (s === 'section.note' ? notes : items), addEventListener: () => {} },
  });
  const search = (q: string) => { box.value = q; input(); return notes.map((n, i) => { assert.equal(n.classes.has('off'), items[i].classes.has('off')); return !n.classes.has('off'); }); };
  return { box, search };
}

test('H2: search shows matching notes only, any case, and restores all', async () => {
  const { html } = await build({ 'V/Ale.md': 'Brown drink\n', 'V/Inn.md': 'Warm BEDS here\n' });
  const s = runSearch(html);
  assert.equal(s.box.parentNode.hidden, false);
  assert.deepEqual(s.search('beds'), [false, true]);
  assert.deepEqual(s.search('aLe'), [true, false]);
  assert.deepEqual(s.search(''), [true, true]);
});

test('H3 and H4: print and no-script rules are in the page', async () => {
  const { html } = await build({ 'V/a.md': 'x\n', 'V/b.md': 'y\n' });
  present(html, '@media screen{.off{display:none}}', '.search,.back{display:none}', 'section.note{break-before:page;', '<p class="search" hidden>');
  assert.doesNotMatch(html, /class="[^"]*\boff\b/);
  assert.equal(sections(html).length, 2);
});
