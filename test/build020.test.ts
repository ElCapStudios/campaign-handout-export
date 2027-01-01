// Build 0.2.0: last word rule (F3), images (I1 to I4), and the plugin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { exportNote } from '../src/export.ts';
import { prepareExport, redraw, imageType, type CanvasEnv } from '../src/images.ts';
import { exportPath, previewHtml, save, readSettings, type Files } from '../src/session.ts';
import { note, ok, stop, absent, present } from './helpers.ts';

const root = (file: string) => new URL(`../${file}`, import.meta.url);

test('F3: the marks in the QA record stop with U8', () => {
  const marks = [
    '%% secret stuff below %%', '%% DM only below %%', '%% GM only from here %%',
    '%% spoilers start %%', '%% spoiler start %%', '%% hidden %%', '## %% hidden %%', 'Text %% DM only %%',
    'Text %% GM only %%', '<!-- DM only below -->', '%%\nhidden\n%%',
  ];
  for (const mark of marks) {
    const s = stop(`${mark}\nCANARY\n`);
    assert.equal(s.code, 'U8', mark);
    assert.equal(s.line, 1, mark);
  }
});

test('F3 near: normal notes still export', () => {
  for (const line of [
    '%% the trap below the floor is armed %%', '%% map below %%', '%% he walks from here %%', 'PUBLIC %% hidden %%',
    '%% hidden door %%', '%% no spoilers please %%', '%% DM only rolls this one twice a day %%', 'PUBLIC %% ask the DM %%',
  ]) {
    const { html } = ok(`PUBLIC\n${line}\n`);
    present(html, 'PUBLIC');
    absent(html, 'trap', 'walks', 'twice', 'please');
  }
});

// A stand-in for the canvas: it returns new bytes and never the old ones.
const NEW = `data:image/png;base64,${Buffer.from('REDRAWN').toString('base64')}`;
async function withImages(source: string, files: Record<string, string | null>) {
  const asked: string[] = [];
  const r = await prepareExport(source, async (target) => {
    asked.push(target);
    return files[target] ?? null;
  });
  assert.ok(r.ok);
  return { asked, html: r.page('Note').html, report: r.report };
}

test('I1: an image used only inside a secret is never read', async () => {
  const source = note('PUBLIC', '%%secret%%', '![[CANARY1.png]]', '%%/secret%%', '%% ![](CANARY2.png) %%', '<!-- ![[CANARY3.png]] -->', '[^unused]: ![[CANARY4.png]]');
  const { asked, html } = await withImages(source, { 'CANARY1.png': NEW });
  assert.deepEqual(asked, []);
  absent(html, 'CANARY', '<img', 'REDRAWN');
});

test('I2: a public image is data, and its file name is absent', async () => {
  const source = note('![[Art/CANARY-a.png]]', '![[CANARY-b.jpg|300]]', '![](Art/CANARY-c%20d.webp)', '![CANARY-e.png](CANARY-e.png)', '![CANARY-f][img]', '', '[img]: Art/CANARY-g.jpeg');
  const targets = ['Art/CANARY-a.png', 'CANARY-b.jpg', 'Art/CANARY-c d.webp', 'CANARY-e.png', 'Art/CANARY-g.jpeg'];
  const { asked, html, report } = await withImages(source, Object.fromEntries(targets.map((t) => [t, NEW])));
  assert.deepEqual(asked.sort(), [...targets].sort());
  assert.equal(html.match(/<img src="data:image\/png;base64,/g)?.length, 5);
  // The typed text "CANARY-f" is an alias by the game master, so it is the one thing shown.
  assert.match(html, /alt="CANARY-f"/);
  absent(html.replace('alt="CANARY-f"', ''), 'CANARY', '.png', '.jpg', '.webp', '.jpeg', 'Art/');
  assert.deepEqual(report, []);
});

test('I2: a typed alias is the alt text, a path or file name is not', async () => {
  const { html } = await withImages(note('![[a.png|A red door|200]]', '![[a.png|CANARY/x]]', '![[a.png|CANARY.jpg]]', '![[a.png|say "hi" & go]]'), { 'a.png': NEW });
  assert.match(html, /alt="A red door"/);
  assert.match(html, /alt="say &quot;hi&quot; &amp; go"/);
  absent(html, 'CANARY');
});

test('I3: only redrawn bytes reach the page', async () => {
  const drawn: string[] = [];
  const env: CanvasEnv = {
    decode: async () => ({ width: 2, height: 3 }),
    canvas: (w, h) => ({
      getContext: () => ({ drawImage: () => drawn.push(`${w}x${h}`) }),
      toDataURL: (mime) => `data:${mime};base64,AAAA`,
    }),
  };
  const png = Uint8Array.from(Buffer.from('\x89PNG\r\n\x1a\ntEXtCANARY', 'latin1'));
  const url = await redraw(png, env);
  assert.equal(url, 'data:image/png;base64,AAAA');
  assert.deepEqual(drawn, ['2x3']);
  const { html } = await withImages('![[a.png]]\n', { 'a.png': url });
  absent(html, 'CANARY');
});

test('I3: the original bytes are never used when the redraw fails', async () => {
  const fail: CanvasEnv = { decode: async () => { throw new Error('bad'); }, canvas: () => { throw new Error('none'); } };
  assert.equal(await redraw(Uint8Array.from([0xff, 0xd8, 0xff, 0]), fail), null);
  for (const answer of [null, 'data:,', 'data:image/svg+xml;base64,AAAA', 'Art/CANARY.png', 'data:image/png;base64,A" onerror="x']) {
    const { html, report } = await withImages('PUBLIC ![[a.png]]\n', { 'a.png': answer });
    absent(html, '<img', 'onerror', 'CANARY', 'svg');
    assert.deepEqual(report.map((r) => r.type), ['image']);
  }
});

test('I3: a loader that throws leaves the image out', async () => {
  const r = await prepareExport('![[a.png]]\n', async () => { throw new Error('CANARY'); });
  assert.ok(r.ok);
  absent(r.page('Note').html, '<img', 'CANARY');
});

test('I4: only PNG, JPEG and WebP content is accepted', () => {
  assert.equal(imageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), 'image/png');
  assert.equal(imageType(Uint8Array.from([0xff, 0xd8, 0xff])), 'image/jpeg');
  assert.equal(imageType(new TextEncoder().encode('RIFF0000WEBPVP8 ')), 'image/webp');
  assert.equal(imageType(new TextEncoder().encode('<svg xmlns="x">')), null);
  assert.equal(imageType(new TextEncoder().encode('GIF89a')), null);
});

test('I4: remote, SVG and other images are not read and are listed', async () => {
  const source = note('![a](https://CANARY1.example/x.png)', '![[CANARY2.svg]]', '![](//CANARY3.example/x.png)', '![](file:///CANARY4.png)', '![[CANARY5.gif]]', '![](data:image/png;base64,Q0FOQVJZNg==)', '![[CANARY7.png#x]]');
  const { asked, html, report } = await withImages(source, {});
  assert.deepEqual(asked, []);
  absent(html, 'CANARY', '<img');
  assert.deepEqual(report.map((r) => r.line), [1, 2, 3, 4, 5, 6, 7]);
});

test('the page policy allows data images only when the page has one', async () => {
  const plain = ok('PUBLIC\n').html;
  assert.match(plain, /content="default-src 'none'; style-src 'unsafe-inline'">/);
  const { html } = await withImages('![[a.png]]\n', { 'a.png': NEW });
  assert.match(html, /content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">/);
});

test('without a canvas the image stays removed and reported', () => {
  const r = exportNote('![[a.png]]\n', 'Note');
  assert.ok(r.ok);
  assert.ok(!r.html.includes('<img'));
  assert.deepEqual(r.report.map((i) => i.type), ['image']);
});

test('a stop with images reads no image', async () => {
  let reads = 0;
  const r = await prepareExport('![[a.png]]\n%%secret%%\nCANARY\n', async () => { reads++; return NEW; });
  assert.ok(!r.ok);
  assert.equal(r.stop.code, 'U4');
  assert.equal(reads, 0);
});

test('F2: the saved file name and the title are the confirmed name', async () => {
  const r = await prepareExport('PUBLIC\n', async () => null);
  assert.ok(r.ok);
  assert.match(r.page('Session <1>').html, /<title>Session &lt;1&gt;<\/title>/);
  assert.equal(exportPath('Player pages/', 'Session 1'), 'Player pages/Session 1.html');
  assert.equal(exportPath('', 'Session 1'), 'Session 1.html');
});

test('unusable names and folders give no path', () => {
  for (const name of ['', '  ', '.x', 'a/b', 'a\\b', 'a:b', 'a\u0001', 'a?', 'a.']) assert.equal(exportPath('p', name), null, JSON.stringify(name));
  for (const folder of ['..', 'a/../b', '.obsidian', 'a/.git']) assert.equal(exportPath(folder, 'n'), null, folder);
});

function memory(initial: Record<string, string> = {}) {
  const files = new Map(Object.entries(initial));
  const folders: string[] = [];
  const port: Files = {
    exists: async (p) => files.has(p) || folders.includes(p),
    mkdir: async (p) => void folders.push(p),
    write: async (p, d) => void files.set(p, d),
  };
  return { files, folders, port };
}

test('an older export is replaced only after the confirm for that file', async () => {
  const m = memory({ 'a/b/n.html': 'OLD' });
  assert.equal(await save(m.port, 'a/b/n.html', 'NEW', null), 'exists');
  assert.equal(await save(m.port, 'a/b/n.html', 'NEW', 'a/b/other.html'), 'exists');
  assert.equal(m.files.get('a/b/n.html'), 'OLD');
  assert.equal(await save(m.port, 'a/b/n.html', 'NEW', 'a/b/n.html'), 'saved');
  assert.equal(m.files.get('a/b/n.html'), 'NEW');
});

test('saving makes the folder and writes one file', async () => {
  const m = memory();
  assert.equal(await save(m.port, 'a/b/n.html', 'NEW', null), 'saved');
  assert.deepEqual(m.folders, ['a', 'a/b']);
  assert.deepEqual([...m.files.keys()], ['a/b/n.html']);
});

test('the preview has no link that can leave the frame', () => {
  const { html } = ok('[web](https://x.example) and https://y.example and a note[^1]\n\n[^1]: PUBLIC\n');
  const preview = previewHtml(html);
  assert.ok(!preview.includes(' href='), preview);
  present(preview, 'PUBLIC');
});

test('H3: settings hold the folder name only', () => {
  assert.deepEqual(readSettings({ folder: 'x', report: 'CANARY' }), { folder: 'x' });
  assert.deepEqual(readSettings(null), { folder: 'Player pages' });
});

test('the plugin source has no network call and no console output', () => {
  for (const file of readdirSync(root('src')).filter((f) => f !== 'cli.ts')) {
    const code = readFileSync(root(`src/${file}`), 'utf8');
    assert.doesNotMatch(code, /console\.|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|requestUrl|\brequest\(|innerHTML|from 'node:/, file);
  }
});

const COMPANY = new RegExp(['ward', 'leaf'].join(''), 'i');

test('the company name is not in anything a user of the plugin can see', () => {
  for (const file of ['manifest.json', 'styles.css', ...readdirSync(root('src')).map((f) => `src/${f}`)]) {
    assert.doesNotMatch(readFileSync(root(file), 'utf8'), COMPANY, file);
  }
  assert.doesNotMatch(ok('PUBLIC\n').html, COMPANY);
});

test('the plugin path stays inside the vault', () => {
  for (const folder of ['../x', 'a\\..\\b', 'C:\\x', '~/../x']) assert.equal(exportPath(folder, 'n'), null, folder);
  assert.equal(exportPath('/tmp/x', 'n'), 'tmp/x/n.html');
});
