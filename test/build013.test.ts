// Cycle 2: faults Q, G, S1 and S5 of build 0.1.2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportNote } from '../src/export.ts';
import { note, ok, stop, absent, present } from './helpers.ts';

const NAMES = ['dataview', 'dataviewjs', 'tasks', 'query', 'mermaid', 'templater'];
const FENCES = ['```', '~~~'];
type Box = (open: string, body: string, close: string) => string[];
const under = (first: string[], mark: string): Box => (o, b, c) => [...first, mark + o, mark + b, mark + c];

// The app and the parser agree on these: the block is removed and reported.
const PLAIN: Record<string, Box> = {
  top: under([], ''),
  quote: under([], '> '),
  'two quotes': under([], '>> '),
  callout: under(['> [!note] t'], '> '),
};

// Here the block must be removed, or the export must stop.
const ODD: Record<string, Box> = {
  'list line': (o, b, c) => [`- ${o}`, `  ${b}`, `  ${c}`],
  'list item': under(['- item', ''], '  '),
  'quote in list': under(['- item'], '  > '),
  'quote in list, indent 4': under(['- item'], '    > '),
  'quote in list after blank': under(['- item', ''], '    > '),
  'quote indent 4': under(['text', ''], '    > '),
  'indent 4': under(['text', ''], '    '),
  tab: under(['text', ''], '\t'),
  'indent 8 in list': under(['- item', ''], '        '),
  'list then quote': (o, b, c) => [`- > ${o}`, `  > ${b}`, `  > ${c}`],
  'quote then list': (o, b, c) => [`> - ${o}`, `>   ${b}`, `>   ${c}`],
  'task box': (o, b, c) => [`- [ ] ${o}`, `  ${b}`, `  ${c}`],
  'callout title': (o, b, c) => [`> [!note] ${o}`, `> ${b}`, `> ${c}`],
  'footnote first line': (o, b, c) => ['A[^1]', '', `[^1]: ${o}`, `    ${b}`, `    ${c}`],
  'footnote later line': under(['A[^1]', '', '[^1]: a', ''], '    '),
  'footnote quote': under(['A[^1]', '', '[^1]: a'], '    > '),
  'footnote list': (o, b, c) => ['A[^1]', '', '[^1]: a', `    - ${o}`, `      ${b}`, `      ${c}`],
  'unused footnote': under(['[^9]: a'], '    > '),
  'quoted footnote': (o, b, c) => ['> A[^1]', '>', `> [^1]: ${o}`, `>     ${b}`, `>     ${c}`],
  'after html comment': (o, b, c) => [`<!-- c -->${o}`, b, c],
  'no closing fence': (o, b) => ['text', '', `    > ${o}`, `    > ${b}`],
  'invisible mark': (o, b, c) => [`\u200b${o}`, b, c],
  'non-breaking space': (o, b, c) => [`\u00a0${o}`, b, c],
};

const each = (fn: (fence: string, name: string) => void) => {
  for (const fence of FENCES) for (const name of NAMES) fn(fence, name);
};

for (const [where, box] of Object.entries(PLAIN)) {
  test(`Q ${where}: every block is removed and reported`, () => {
    each((f, name) => {
      const { html, report } = ok(note(...box(f + name, 'LIST "CANARY"', f)));
      absent(html, 'CANARY');
      assert.ok(report.some((r) => r.type === 'block'), `${f}${name} not reported`);
    });
  });
}

for (const [where, box] of Object.entries(ODD)) {
  test(`Q ${where}: no block is printed`, () => {
    each((f, name) => {
      const source = note(...box(f + name, 'LIST "CANARY"', f));
      const r = exportNote(source, 'Note');
      if (r.ok) absent(r.html, 'CANARY');
    });
  });
}

test('Q the stop for an unsure fence has a message that fits and no note text', () => {
  const s = stop(note('- item', '    > ~~~tasks', '    > CANARY', '    > ~~~'));
  assert.equal(s.code, 'D7');
  assert.equal(s.line, 2);
  assert.match(s.message, /code block/);
  assert.ok(!s.message.includes('CANARY'));
});

test('Q an invisible mark in the block name does not print the block', () => {
  for (const f of FENCES) assert.equal(stop(note(`${f}data\u200bview`, 'CANARY', f)).code, 'D7');
});

test('Q near forms: code that is not a query still exports, secret blocks stay hidden', () => {
  present(ok(note('```js', 'PUBLIC1', '```', '', '> ~~~', '> PUBLIC2', '> ~~~', '', 'A `PUBLIC3` b')).body, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3');
  for (const line of ['A ``` CANARY ``` b', '```` ```dataview ````']) assert.ok(['D3', 'D7'].includes(stop(note(line)).code), line);
  assert.equal(stop(note('%%secret%%', '    > ~~~dataview', '    > CANARY', '    > ~~~', '%%/secret%%')).code, 'D7');
  absent(ok(note('%%secret%%', '> ~~~dataview', '> CANARY', '> ~~~', '%%/secret%%')).html, 'CANARY');
});

test('G a secret, gm or dm type followed by a mark stops with U11', () => {
  for (const type of ['gm-notes', 'dm_only', 'secret-info', 'secret_door', 'gm.notes', 'dm:x', 'secrets-old', 'GM-Notes', 'gm\u2013notes', 'g\u200bm-notes']) {
    const s = stop(note(`> [!${type}]`, '> CANARY'));
    assert.equal(s.code, 'U11', type);
  }
});

test('G a longer word or a number does not stop', () => {
  for (const type of ['secretary', 'gmail', 'dmg', 'secret2', 'gm1', 'note-gmx']) {
    present(ok(note(`> [!${type}]`, '> PUBLIC')).body, 'PUBLIC');
  }
});

test('S1 a stat line with a label and colon exports', () => {
  present(ok(note('- [Goblin]: AC: 15, HP: 7')).body, '[Goblin]: AC: 15, HP: 7');
  present(ok(note('[Goblin]: AC: 15')).body, '[Goblin]: AC: 15');
});

test('S1 leak: a path, address or one word after the colon still stops', () => {
  const secret = ['%%secret%%', 'x [a][r]', '%%/secret%%', ''];
  for (const line of ['[r]: HP/CANARY and more', '[r]: obsidian://CANARY x', '[r]: file:CANARY x', '[r]: DM:/CANARY x', '[r]: AC: CANARY.md', '[r]: AC: "CANARY', '[r]: AC:', '- [r]: CANARY:']) {
    const r = exportNote(note(...secret, line), 'Note');
    if (r.ok) absent(r.html, 'CANARY');
  }
  absent(ok(note(...secret, '[r]: http: "CANARY"')).html, 'CANARY');
});

test('S5 a speaker line in a quote inside a list exports', () => {
  present(ok(note('- > [Guard]: Stop right there.')).body, '[Guard]: Stop right there.');
  present(ok(note('> - > [Guard]: Stop right there.')).body, '[Guard]: Stop right there.');
});

test('S5 leak: a definition in a quote inside a list still stops or stays hidden', () => {
  const secret = ['%%secret%%', 'x [a][r]', '%%/secret%%', ''];
  for (const line of ['- > [r]: DM/CANARY.md', '- > [r]: My CANARY.md', '- > [r]: http://x.test/ "CANARY"', '- > [^1]: CANARY and more', '- > [r]: CANARY']) {
    assert.ok(['D4', 'D6'].includes(stop(note(...secret, line)).code), line);
  }
});


test('Q the four notes of the QA check, and the open footnote block for every name', () => {
  for (const source of [
    'A[^1]\n\n[^1]: a\n    > ~~~dataview\n    > LIST FROM "DM/CANARY"\n    > ~~~\n',
    'A[^1]\n\n[^1]: ~~~dataview\n    LIST FROM "DM/CANARY"\n',
    '- item\n    > ```dataview\n    > LIST FROM "DM/CANARY"\n    > ```\n',
    '- item\n\n    > ~~~tasks\n    > CANARY\n    > ~~~\n',
  ]) assert.equal(stop(source).code, 'D7', JSON.stringify(source));
  each((f, name) => assert.equal(stop(note('A[^1]', '', `[^1]: ${f}${name}`, '    CANARY')).code, 'D7'));
});
