// Cycle 4: the closed list of build 0.1.5.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { stop, ok, absent, present } from './helpers.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

// The stop, plus: no file written, the older page unchanged, no note text shown.
function stops(source: string, code: string | null, line: number) {
  const s = stop(source);
  if (code) assert.equal(s.code, code, JSON.stringify(source));
  assert.equal(s.line, line, JSON.stringify(source));
  assert.match(s.message, new RegExp(`^line ${line}: `));
  assert.ok(!/CANARY/i.test(s.message), 'note text in the message');
  const dir = mkdtempSync(join(tmpdir(), 'wl-'));
  try {
    const out = join(dir, 'out');
    mkdirSync(out);
    writeFileSync(join(out, 'n.html'), 'OLD');
    writeFileSync(join(dir, 'n.md'), source);
    const r = spawnSync(process.execPath, [CLI, join(dir, 'n.md'), '--out', out, '--confirm'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.deepEqual(readdirSync(out), ['n.html']);
    assert.equal(readFileSync(join(out, 'n.html'), 'utf8'), 'OLD');
    assert.ok(!/CANARY/i.test(r.stdout + r.stderr), 'note text on the console');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// [name, code (null: any), line, notes]
const STOPS: [string, string | null, number, string[]][] = [
  ['A1 an indented %% under a heading', 'U1', 2, [
    '# H\n    %%\n\n%%\nCANARY\n%%\n\n# H\n    %%\n',
    '# H\n\t%%\n\n%%\nCANARY\n%%\n\n# H\n\t%%\n',
    '***\n    %%\n\n%%\nCANARY\n%%\n\n***\n    %%\n',
  ]],
  ['A2 an odd character after a closing fence', 'D2', 2, ['\f', '\v', '\u2028', '\u0085', '\u2029'].map((c) => `~~~\n~~~${c}\n~~~\n![[CANARY]]\n~~~\n`)],
  ['A3 an escaped $$', 'D8', 1, ['$$ a \\$$\n~~~\n$$\n![[CANARY]]\n~~~\n']],
  ['A4 $$ with %% on one line', 'U1', 1, ['$$ %% $$ %%\n~~~\n$$\n![[CANARY]]\n~~~\n']],
  ['A4 $$ with an HTML comment', 'U10', 1, ['$$ <!-- $$ -->\n~~~\n$$\n![[CANARY]]\n~~~\n']],
  ['A5 $$ in inline code inside math', 'D8', 2, ['$$\n`$$`\n$$\n~~~\n$$\n![[CANARY]]\n~~~\n']],
  ['A6 %% in math', 'D8', 2, ['$$\n%%\n$$\n\n%%\nCANARY\n%%\n\n$$\n%%\n$$\n']],
  ['A7 words that look like a marker', 'U8', 1, [
    '%%secret start%%\nCANARY\n%%secret end%%\n',
    '%%begin secret%%\nCANARY\n%%end secret%%\n',
    '%% DM only %%\nCANARY\n%% end %%\n',
  ]],
  ['A8 properties opened with an odd space', 'U9', 1, ['---\u00a0\n%%\n---\nCANARY\n%%\n\nq\n%%\n']],
  ['A10 %% inside inline math', null, 1, ['$a %% b$ x %% CANARY %% y $c %% d$\n']],
  ['A11 %% inside wikilinks', 'U1', 1, ['[[a %% b]] %% CANARY %% [[c %% d]]\n']],
  ['A12 a block comment closed after an open backtick', null, 2, ['%%\nsay `%%\nx` CANARY\n%%\n\nq\n%%\n']],
  ['A13 a CR with no LF', 'D2', 1, ['text\r~~~\r![[CANARY]]\r~~~\r']],
  ['B3 an HTML comment under a numbered fence', 'D7', 2, ['text\n2. ~~~\n   <!-- CANARY -->\n   ~~~\n']],
  ['B11 a quoted block comment with unquoted lines', 'U7', 3, ['> %%\n> a\n\nCANARY\n\n> %%\n']],
  ['rule 1', 'D2', 2, ['~~~\n~~~\f\n~~~\nCANARY\n']],
  ['rule 2', 'U9', 1, ['---\u00a0\ntags: CANARY\n---\n']],
  ['ruling 4: a token or "..." in the properties', 'U9', 1, ['---\na: %% CANARY\n---\n', '---\na: <% CANARY\n---\n', '---\n... CANARY\n---\n']],
  ['rule 3', 'D8', 1, ['$$$ CANARY\n']],
  ['rule 3 two kinds', 'U10', 1, ['<!-- CANARY --> $$x$$\n']],
  ['ruling 2: a template tag outside a code block', 'U9', 2, ['CANARY\n<% x %>\n', 'CANARY\n`<% x`\n', '%%\n<% CANARY\n%%\n']],
  ['ruling 2: a template tag inside a code block', 'U10', 2, ['~~~\n<% CANARY\n~~~\n']],
  ['rule 4', 'D7', 1, ['- ~~~\n  CANARY\n  ~~~\n']],
  ['rule 5', 'D8', 2, ['$$\n%%\n$$\nCANARY\n']],
  ['rule 5 one line', 'D8', 1, ['$$ CANARY \\$$\n']],
  ['rule 5 not closed', 'D8', 1, ['$$\nCANARY\n']],
  ['rule 6', 'U1', 1, ['%% CANARY lies.\nSo does she. %%\n', 'The duke%%CANARY lies.%%\n']],
  ['ruling 5: a secret marker line inside a %% block', 'U1', 2, ['%%\n%%secret%%\nCANARY\n%%/secret%%\n%%\n']],
  ['spec: a secret callout inside a secret block', 'U11', 2, ['%%secret%%\n> [!gm] CANARY\n%%/secret%%\n']],
  ['rule 7', 'U8', 1, ['%%secret start%%\nCANARY\n%%secret end%%\n']],
  ['rule 7 block form of a marker', 'U8', 1, ['%%\nsecret\n%%\nCANARY\n%%\n/secret\n%%\n', '> %%\n> secret\n> %%\n> CANARY\n']],
  ['rule 8', 'U9', 1, ['<!--> CANARY -->\n', '<!-- CANARY\nmore -->\n']],
  ['rule 9', 'D3', 1, ['rock`n CANARY\n']],
  ['rule 10', 'D8', 1, ['Pay $5 or $10. %% CANARY cheats. %%\n']],
  ['ruling 3: a one-line $$ counts in its paragraph', 'D8', 1, ['$$x$$ and `CANARY`\n']],
];

for (const [name, code, line, sources] of STOPS) {
  test(`${name}: stops`, () => {
    for (const source of sources) stops(source, code, line);
  });
}

test('A9 a plugin block is removed and reported', () => {
  for (const lang of ['leaflet', 'statblock', 'encounter', 'ad-secret']) {
    const { html, report } = ok(`~~~${lang}\nimage: [[DM/CANARY.png]]\n~~~\n`);
    absent(html, 'CANARY');
    assert.deepEqual(report.map((r) => r.type), ['block']);
  }
});

test('B14 a secret block indented with a tab under a list item', () => {
  const { html } = ok('- a\n\t%%secret%%\n\tCANARY\n\t%%/secret%%\n- PUBLIC\n');
  absent(html, 'CANARY');
  present(html, 'PUBLIC');
});

// One accepted note for each rule. PUBLIC is shown, CANARY is not.
const ACCEPTED: [string, string][] = [
  ['rule 1', '\uFEFFPUBLIC\u2028two\r\n'],
  ['rule 2', '---\ntags: CANARY\n---\nPUBLIC\n'],
  ['rule 3', 'PUBLIC %% CANARY trap %%\n'],
  ['rule 4', '> ~~~text\n> PUBLIC riddle\n> ~~~\n'],
  ['ruling 1: a backtick fence is a code block', '```text\nPUBLIC\n```\n'],
  ['rule 5 block', '$$\nPUBLIC = 1\n$$\n'],
  ['rule 5 one line', 'PUBLIC $$x^2$$ here\n'],
  ['ruling 3: only block math ends a run', 'PUBLIC pay $5\n$$\nx\n$$\nor $10 `roll`\n'],
  ['rule 6 block', '%%\nCANARY lies.\n\nSo does she.\n%%\nPUBLIC\n'],
  ['rule 6 with code inside', '%%\n~~~\nCANARY\n~~~\n%%\nPUBLIC\n'],
  ['rule 6 one line', 'PUBLIC duke bows. %% CANARY lies. %%\n'],
  ['rule 7', '- clue PUBLIC\n\t%%secret%%\n\tCANARY crown\n\t%%/secret%%\n'],
  ['rule 8 one line', 'PUBLIC <!-- CANARY --> here\n'],
  ['rule 8 block', '<!--\nCANARY\n-->\nPUBLIC\n'],
  ['rule 9', 'Roll `1d6` now PUBLIC\n'],
  ['rule 10', 'PUBLIC pay $5. %% CANARY cheats. %%\n'],
];

for (const [name, source] of ACCEPTED) {
  test(`${name}: accepted`, () => {
    const { html } = ok(source);
    absent(html, 'CANARY');
    present(html, 'PUBLIC');
  });
}

test('rule 4 only listed names are printed', () => {
  for (const name of ['', 'text', 'TXT', 'js', 'json', 'yaml', 'html', 'css']) present(ok(`~~~${name}\nPUBLIC\n~~~\n`).body, 'PUBLIC');
  for (const name of ['python', 'ad-note', 'dataview']) absent(ok(`~~~${name}\nCANARY\n~~~\n`).html, 'CANARY');
});
