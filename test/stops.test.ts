import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { note, stop, ok, absent } from './helpers.ts';

const CLI = new URL('../src/cli.ts', import.meta.url).pathname;
const run = (args: string[]) => spawnSync(process.execPath, [decodeURIComponent(CLI), ...args], { encoding: 'utf8' });

function temp(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'wl-'));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

// [case, code, line, note lines]
const CASES: [string, string, number, string[]][] = [
  ['inline with no partner', 'U1', 2, ['ok', 'a %% CANARY']],
  ['block with no close', 'U1', 2, ['ok', '%%', 'CANARY']],
  ['close is mid line', 'U1', 1, ['%% CANARY %% CANARY visible']],
  ['nested block comment', 'U1', 2, ['%%', 'CANARY %% CANARY %% CANARY', '%%']],
  ['nested at line end', 'U1', 3, ['%%', 'CANARY', '%% CANARY %%', '%%']],
  ['secret marker inside block comment', 'U1', 2, ['%%', '%%secret%%', 'CANARY', '%%/secret%%', '%%']],
  ['mid-line open, later close', 'U1', 2, ['ok', 'a %% CANARY', 'b %% c']],
  ['secret not closed', 'U4', 2, ['ok', '%%secret%%', 'CANARY']],
  ['close without open', 'U5', 2, ['CANARY', '%%/secret%%']],
  ['second open', 'U5', 3, ['%%secret%%', 'CANARY', '%%secret%%', '%%/secret%%']],
  ['marker shares line, before', 'U6', 1, ['CANARY %%secret%%', 'x', '%%/secret%%']],
  ['marker shares line, after', 'U6', 1, ['%%secret%% CANARY', '%%/secret%%']],
  ['close marker shares line', 'U6', 3, ['%%secret%%', 'x', 'CANARY %%/secret%%']],
  ['marker in heading', 'U6', 1, ['# %%secret%%', 'CANARY', '%%/secret%%']],
  ['secret depth differs', 'U7', 3, ['> %%secret%%', 'CANARY', '%%/secret%%']],
  ['block comment depth differs', 'U7', 3, ['%%', 'CANARY', '> %%']],
  ['typing error close', 'U8', 3, ['%%secret%%', 'CANARY', '%%/secert%%']],
  ['typing error both', 'U8', 1, ['%%secert%%', 'CANARY', '%%/secert%%']],
  ['typing error open only', 'U8', 1, ['%%secert%%', 'CANARY']],
  ['open fence', 'U9', 2, ['ok', '```', 'CANARY']],
  ['open fence in quote', 'D7', 2, ['> ```', 'CANARY', '```', '```']],
  ['fence ends with its list item', 'D7', 1, ['- ```', 'CANARY', '<!-- CANARY -->', '```']],
  ['open fence in secret', 'U10', 4, ['%%secret%%', '```', 'CANARY', '%%/secret%%']],
  ['open fence in comment', 'U10', 3, ['%%', '```', '%%', 'CANARY']],
  ['open HTML comment', 'U9', 2, ['ok', '<!-- CANARY']],
  ['open HTML comment in comment', 'U1', 1, ['%% <!-- %%', 'CANARY -->']],
  ['open frontmatter', 'U9', 1, ['---', 'CANARY: 1']],
  ['open templater', 'U9', 1, ['<% CANARY']],
  ['%% in inline code', 'U10', 1, ['`%% CANARY`']],
  ['%% in code across lines', 'D3', 1, ['a ` b', '%% CANARY %% ` c']],
  ['%% in fence', 'U10', 2, ['```', '%% CANARY', '```']],
  ['%% in indented code', 'U1', 3, ['text', '', '    %% CANARY']],
  ['secret marker in code inside secret', 'U10', 3, ['%%secret%%', '```', '%%/secret%%', '```', 'CANARY', '%%/secret%%']],
  ['secret callout', 'U11', 1, ['> [!secret] CANARY']],
  ['gm callout nested, folded', 'U11', 2, ['> a', '>> [!GM]- CANARY']],
  ['dm callout in list', 'U11', 1, ['- > [! dm ] CANARY']],
  ['secret callout with metadata', 'U11', 1, ['>[!SECRET|x]+ CANARY']],
  ['raw HTML', 'U12', 2, ['ok', '<span style="display:none">CANARY</span>']],
  ['raw HTML split', 'U12', 1, ['<div', 'hidden>CANARY']],
  ['HTML comment holds a marker', 'U1', 1, ['<!-- %% -->', 'CANARY', '%%']],
  ['backslash before marker', 'U1', 1, ['50\\%% CANARY %%']],
  ['three percent signs', 'U1', 1, ['%%% CANARY %%%']],
  ['link with no close', 'D1', 1, ['[a](DM/CANARY.md']],
];

for (const [label, code, line, lines] of CASES) {
  test(`${code} stops: ${label}`, () => {
    const s = stop(note(...lines));
    assert.deepEqual([s.code, s.line], [code, line]);
    // U13: the message holds no note text
    assert.ok(!s.message.includes('CANARY'));
    assert.match(s.message, new RegExp(`line ${line}\\b`));
  });

  test(`${code} writes no file and keeps the older export: ${label}`, () => temp((dir) => {
    const src = join(dir, 'Note.md');
    const out = join(dir, 'out');
    mkdirSync(out);
    writeFileSync(join(out, 'Note.html'), 'OLD');
    writeFileSync(src, note(...lines));
    const r = run([src, '--out', out, '--confirm']);
    assert.equal(r.status, 2);
    assert.deepEqual(readdirSync(out), ['Note.html']);
    assert.equal(readFileSync(join(out, 'Note.html'), 'utf8'), 'OLD');
    assert.ok(!(r.stdout + r.stderr).includes('CANARY'), 'note text on the console');
  }));
}

test('D2 a file that is not UTF-8 text stops', () => {
  assert.equal(stop(Buffer.from('\uFEFF%%secret%%\nx', 'utf16le')).code, 'D2');
  assert.equal(stop(Buffer.from('%%secret%%\nx', 'utf16le')).code, 'D2');
});

test('U13 error on a missing file holds no file name', () => {
  const r = run(['/nonexistent/CANARY.md', '--out', '/nonexistent', '--confirm']);
  assert.notEqual(r.status, 0);
  assert.ok(!(r.stdout + r.stderr).includes('CANARY'));
});

test('F1 vault, folder and user path names are absent', () => temp((dir) => {
  const folder = join(dir, 'CANARYUSER', 'CANARYVAULT', 'CANARYFOLDER');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'Town.md'), 'PUBLIC\n');
  const r = run([join(folder, 'Town.md'), '--out', dir, '--confirm']);
  assert.equal(r.status, 0, r.stderr);
  absent(readFileSync(join(dir, 'Town.html'), 'utf8'), 'CANARY');
}));

test('F2 file name and title equal the confirmed name', () => temp((dir) => {
  const src = join(dir, 'CANARY-secret-title.md');
  writeFileSync(src, 'PUBLIC\n');
  assert.equal(run([src, '--out', dir, '--name', 'The Town & Keep', '--confirm']).status, 0);
  const html = readFileSync(join(dir, 'The Town & Keep.html'), 'utf8');
  assert.match(html, /<title>The Town &amp; Keep<\/title>/);
  absent(html, 'CANARY');
  for (const bad of ['../x', 'a/b', '.', '']) assert.notEqual(run([src, '--out', dir, '--name', bad, '--confirm']).status, 0);
}));

test('without --confirm the report is printed and no file is written', () => temp((dir) => {
  const src = join(dir, 'Town.md');
  writeFileSync(src, 'a %%REMOVED%%\n');
  const r = run([src, '--out', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /line 1: comment/);
  assert.match(r.stdout, /REMOVED/);
  assert.deepEqual(readdirSync(dir), ['Town.md']);
}));

test('the sample campaign notes export with no marked secret', () => {
  const root = new URL('../sample-campaign/', import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'));
  assert.ok(files.length >= 4);
  let secrets = 0;
  for (const f of files) {
    const source = readFileSync(new URL(f.split('/').map(encodeURIComponent).join('/'), root), 'utf8');
    if (f.startsWith('DM/') || f === 'README.md') continue;
    secrets += source.match(/SECRET-[0-9]+/g)?.length ?? 0;
    absent(ok(source).html, 'SECRET-');
  }
  assert.ok(secrets >= 8);
});
