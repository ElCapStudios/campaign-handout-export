// Build 0.4.0: security V1 to V3, faults R3, R4, R6 to R8, the other book cases, looks and release files.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createBook, type BookIO } from '../src/book.ts';
import { note, ok, absent, present } from './helpers.ts';

const root = (file: string) => new URL(`../${file}`, import.meta.url);
const PNG = (s: string) => `data:image/png;base64,${Buffer.from(s).toString('base64')}`;

async function build(files: Record<string, string>, o: { title?: string; images?: Record<string, string>; resolve?: (t: string) => string | null } = {}) {
  const io: BookIO = {
    read: async (p) => new TextEncoder().encode(files[p]),
    resolve: o.resolve ?? ((t) => Object.keys(files).find((p) => p === `V/${t}.md` || p.endsWith(`/${t}.md`)) ?? null),
    image: async (t) => o.images?.[t] ?? null,
  };
  const book = createBook('V', Object.keys(files), io);
  const made = await book.make(new Set(book.notes.filter((n) => !n.reason).map((n) => n.path)));
  assert.ok(made.ok);
  const page = made.page(o.title ?? 'Book');
  assert.ok(page.ok);
  return { html: page.html, report: made.report.flatMap((r) => r.items) };
}
const section = (html: string, id = 'n1') => html.match(new RegExp(`<section class="note" id="${id}">\\n([\\s\\S]*?)\\n</section>`))![1];

test('K1 (V1): a web address ends before a link, embed or footnote mark that touches it', () => {
  for (const tail of [
    '[^CANARY-label] here\n\n[^CANARY-label]: foot', '[[CANARY-dir/Name|alias]]', '![[CANARY.png]]',
    '[shown](CANARY-dir/Name.md)', '![shown](CANARY.png)', '[a [b] c](CANARY-dir/Name.md)', '[shown][CANARY-ref]\n\n[CANARY-ref]: CANARY-dir/x.md',
    '^[foot] end',
  ]) {
    const { html, body } = ok(`Map https://x.example${tail}\n`);
    absent(html, 'CANARY');
    present(body, '<a href="https://x.example" rel="noreferrer">https://x.example</a>');
  }
  // Square brackets that are part of an address stay.
  present(ok('https://x.example/?a[]=1\n').body, 'href="https://x.example/?a[]=1"');
});

test('K1 (V1): a typed mark inside any other web address removes the link and reports it', () => {
  for (const source of [
    '<https://x.example[[CANARY-dir/Name]]>', '[label](https://x.example[[CANARY-dir/Name]])', '[label](https://x.example![[CANARY.png]])',
    '[label][r]\n\n[r]: https://x.example[[CANARY-dir/Name]]', '<https://x.example[^CANARY]>',
  ]) {
    const { html, report } = ok(`${source}\n`);
    absent(html.replace(/<style>[\s\S]*?<\/style>/, ''), 'CANARY', 'href=');
    assert.equal(report.filter((r) => r.type === 'link').length, 1, source);
  }
});

test('K2 (V2): the whole tag goes, with symbols, joined emoji and combining signs', () => {
  for (const tag of ['\u{2694}\u{fe0f}CANARY', '\u{1F9D9}\u200D\u{2642}\u{fe0f}CANARY', '\u{915}\u{93e}\u093FCANARY', 'a\u{2020}CANARY', 'a\u{1F6E1}CANARY', 'a\u{1F44D}\u{1F3FD}CANARY', '\u{1F409}']) {
    const { body, report } = ok(`x #${tag} y\n`);
    assert.equal(body.trim(), '<p>x  y</p>', tag);
    assert.deepEqual(report.map((r) => [r.type, r.text]), [['tag', `#${tag}`]]);
  }
  const near = ok('No #1 and (#2) here, (#tag) done.\n');
  present(near.body, '#1', '#2', '() done');
});

test('K3 (V3): the part after the bar in a callout type is not printed', () => {
  const { html, body, report } = ok(note('> [!infobox|CANARY]', '> text'));
  absent(html, 'CANARY');
  present(body, '<p class="callout-title">Infobox</p>');
  assert.deepEqual(report.map((r) => [r.type, r.line]), [['callout-data', 1]]);
  absent(ok(note('> [!infobox|CANARY] Title', '> text')).html, 'CANARY');
});

test('R3: a link to a heading in the same note shows the heading', async () => {
  const source = 'See [[#Rooms]], [[#Rooms|beds]], [[#Rooms#Attic]] and [[#^abc]].\n\n## Rooms\n\n> ### Attic\n';
  present(ok(source).body, 'See Rooms, beds, Rooms &gt; Attic and .');
  present(section((await build({ 'V/a.md': source })).html), 'See Rooms, beds, Rooms &gt; Attic and .');
  assert.equal(ok(source).report.filter((r) => r.type === 'link').length, 4);
});

test('R3 leak: a heading that is hidden or not there is not shown', () => {
  const source = note('PUBLIC [[#CANARY-one]] [[#CANARY-two]] [[#Rooms#CANARY-one]].', '## Rooms', '%%secret%%', '## CANARY-one', '%%/secret%%', '%% ## CANARY-two %%');
  absent(ok(source).html, 'CANARY');
});

test('R4: a first heading equal to the note title is not printed twice', async () => {
  const { html } = await build({ 'V/Harbour.md': '# Harbour\n\ntext\n', 'V/Town/Harbour.md': '## Harbour\ntext\n', "V/O'Neil & co.md": "# O'Neil & co\n", 'V/Z.md': 'intro\n\n# Z\n', 'V/Zed.md': '# Other\n\n# Zed\n' });
  const titles = [...html.matchAll(/<section class="note" id="n\d+">\n([\s\S]*?)\n<\/section>/g)].map((m) => [...m[1].matchAll(/<h[1-6]>([^<]*)</g)].map((h) => h[1]));
  assert.deepEqual(titles.map((t) => t.join('|')).sort(), ['Harbour', 'Harbour (2)', 'O&#39;Neil &amp; co', 'Z|Z', 'Zed|Other|Zed'].map((t) => t.replace('&#39;', "'")).sort());
  // The free page prints no title of its own, so the heading stays.
  present(ok('# Harbour\n', 'Harbour').body, '<h1>Harbour</h1>');
});

test('R7: the book has a title and a way back to the contents', async () => {
  const { html } = await build({ 'V/a.md': 'x\n' }, { title: 'The <Lamp>' });
  present(html, '<header id="contents">\n<h1 class="book-title">The &lt;Lamp&gt;</h1>', '<a href="#contents" class="back">Contents</a>');
  assert.equal(html.match(/id="contents"/g)!.length, 1);
});

// The page's own script, run against a small stand-in for the page.
function page(html: string, texts: string[]) {
  const el = (text: string) => { const c = new Set<string>(); return { textContent: text, c, classList: { toggle: (n: string, on: boolean) => void (on ? c.add(n) : c.delete(n)) } }; };
  const notes = texts.map(el);
  const items = texts.map(el);
  let input = () => {};
  let click = (_: unknown) => {};
  const none = { hidden: true };
  const box = { value: '', nextElementSibling: none, parentNode: { hidden: true }, addEventListener: (_: string, f: () => void) => { input = f; } };
  const target = (i: number) => ({ closest: () => (notes[i].c.has('off') ? notes[i] : null) });
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)![1], {
    document: {
      getElementById: (id: string) => (id === 'q' ? box : /^n\d+$/.test(id) ? target(Number(id.slice(1)) - 1) : null),
      querySelectorAll: (s: string) => (s === 'section.note' ? notes : items),
      addEventListener: (_: string, f: (e: unknown) => void) => { click = f; },
    },
  });
  const shown = () => notes.map((n) => !n.c.has('off'));
  return {
    box, shown, none,
    search: (q: string) => { box.value = q; input(); return shown(); },
    follow: (id: string) => click({ target: { closest: () => ({ getAttribute: () => `#${id}` }) } }),
  };
}

test('R6 and R8: a link to a hidden note shows it, and search reads over line breaks', async () => {
  const { html } = await build({ 'V/a.md': 'x\n' });
  const s = page(html, ['the old\nfiddler   plays', 'Mara']);
  assert.deepEqual(s.search('old fiddler plays'), [true, false]);
  assert.deepEqual(s.search('  Old\u00a0Fiddler '), [true, false]);
  assert.equal(s.none.hidden, true);
  s.search('zzzz');
  assert.equal(s.none.hidden, false);
  s.search('  Old\u00a0Fiddler ');
  s.follow('n1');
  assert.equal(s.box.value, '  Old\u00a0Fiddler ');
  s.follow('n2');
  assert.equal(s.box.value, '');
  assert.deepEqual(s.shown(), [true, true]);
});

test('K4: a secret block does not run from one note into the next', async () => {
  const files = { 'V/a.md': 'PUBLIC\n%%secret%%\nCANARY1\n', 'V/b.md': 'CANARY2\n%%/secret%%\n', 'V/c.md': 'ok\n' };
  const book = createBook('V', Object.keys(files), { read: async (p) => new TextEncoder().encode(files[p as keyof typeof files]), resolve: () => null, image: async () => null });
  const scan = await book.scan(new Set(Object.keys(files)));
  assert.deepEqual(scan.stopped.map((s) => s.stop.code), ['U4', 'U5']);
  assert.deepEqual(scan.titles.map((t) => t.title), ['c']);
});

test('K5: a footnote or reference does not cross notes', async () => {
  const { html, report } = await build({ 'V/a.md': 'x[^k] [y][r]\n', 'V/b.md': 'z\n\n[^k]: CANARY1\n[r]: https://CANARY2.example\n' });
  absent(html, 'CANARY');
  assert.deepEqual(report.map((r) => r.type).sort(), ['footnote', 'footnote', 'reference']);
});

test('K6: a link that resolves to a left-out note of an equal name is plain text', async () => {
  const { html } = await build({ 'V/a.md': '[[Duke]]\n', 'V/gm/Duke.md': 'CANARY\n', 'V/Town/Duke.md': 'PUBLIC\n' }, { resolve: () => 'V/gm/Duke.md' });
  assert.match(section(html), /<p>Duke<\/p>/);
  present(html, '<h1>Duke</h1>');
  absent(html, 'CANARY', 'Duke (2)');
});

test('K8: a file name with markup is shown as text', async () => {
  const { html } = await build({ 'V/<img src=x onerror=alert(1)>.md': 'x\n' });
  present(html, '>&lt;img src=x onerror=alert(1)&gt;</a>', '<h1>&lt;img src=x onerror=alert(1)&gt;</h1>');
  assert.doesNotMatch(html, /<img/);
});

test('K10: a wiki link in image alt text gives an empty alt', async () => {
  const { html } = await build({ 'V/a.md': '![x [[CANARY-dir/N|y]]](p.png)\n' }, { images: { 'p.png': PNG('PUBLIC') } });
  present(html, ' alt="">');
  absent(html, 'CANARY');
});

test('looks: fixed style for phone, laptop, dark and print, with nothing loaded', async () => {
  const { html } = await build({ 'V/a.md': 'x\n' });
  const style = html.match(/<style>([\s\S]*?)<\/style>/)![1];
  for (const rule of ['prefers-color-scheme:dark', '@media screen and (min-width:', '@media print', 'color-scheme:light dark']) present(style, rule);
  assert.doesNotMatch(style, /url\(|@import|@font-face/);
  present(ok('x\n').html, 'prefers-color-scheme:dark');
  assert.equal(style, (await build({ 'V/b.md': 'y\n' })).html.match(/<style>([\s\S]*?)<\/style>/)![1]);
});

test('release files: version, author, description, package name and licence', () => {
  const read = (f: string) => JSON.parse(readFileSync(root(f), 'utf8'));
  const manifest = read('manifest.json');
  assert.equal(manifest.version, '1.0.0');
  assert.equal(manifest.author, 'El Cap Studios');
  assert.ok(manifest.description.length <= 250 && manifest.description.endsWith('.'));
  assert.match(manifest.description, /HTML page[\s\S]*folder book/);
  assert.equal(manifest.id, 'campaign-handout-export');
  assert.equal(manifest.name, 'Campaign Handout Export');
  assert.equal(manifest.isDesktopOnly, false);
  const pack = read('package.json');
  const lock = read('package-lock.json');
  assert.deepEqual([pack.name, lock.name, lock.packages[''].name], Array(3).fill('campaign-handout-export'));
  assert.deepEqual([pack.version, lock.version, lock.packages[''].version], Array(3).fill('1.0.0'));
  assert.equal(read('versions.json')['1.0.0'], manifest.minAppVersion);
  assert.match(readFileSync(root('LICENSE'), 'utf8'), /^MIT License\n\nCopyright \(c\) 2027 El Cap Studios\n/);
});
