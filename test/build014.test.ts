// Cycle 3: fault P of build 0.1.3, and the wider callout types.
import test from 'node:test';
import assert from 'node:assert/strict';
import { note, ok, stop, absent, present } from './helpers.ts';

const stops = (code: string, ...sources: string[]) => {
  for (const s of sources) assert.equal(stop(s).code, code, JSON.stringify(s));
};
// The fence opens where the app may read normal text, so the embed in it is live there.
const block = (open: string, pad = '   ') => [open, `${pad}![[CANARY]]`, `${pad}~~~`];

test('P a numbered mark other than 1 after a paragraph line stops with D7', () => {
  stops('D7',
    note('text', ...block('2. ~~~')),
    note('text', ...block('2) ~~~')),
    note('text', '2. ```', '   ![[CANARY]]', '   ```'),
    note('text', ...block('2. - ~~~', '     ')),
    note('> text', '> 2. ~~~', '>    ![[CANARY]]', '>    ~~~'),
    note('- a', ...block('  2. ~~~', '     ')),
    note('- > text', '  > 2. ~~~', '  >    ![[CANARY]]', '  >    ~~~'),
    note('text', '2. a', ...block('3. ~~~')),
    note('- a', '', 'text', ...block('2. ~~~')),
    note('```', '- a', '```', 'text', ...block('2. ~~~')),
    note('text', '*', ...block('2. ~~~')),
    note('$$', '- a', '$$', 'text', ...block('2. ~~~')),
  );
});

test('P a fence indented 4 or more after a paragraph line, outside a list, stops with D7', () => {
  stops('D7',
    note('text', ...block('    - ~~~', '      ')),
    note('- a', '# H', 'text', ...block('     ~~~', '     ')),
    note('- a', '~~~', 'x', '~~~', 'text', ...block('2. ~~~')),
    note('- a', '<!-- c -->', 'text', ...block('2. ~~~')),
    note('- a', '> q', 'text', ...block('     ~~~', '     ')),
    note('    - x', 'text', ...block('    2. ~~~', '       ')),
    note('    - x', 'text', ...block('     ~~~', '     ')),
    note('- - -', 'text', ...block('2. ~~~')),
    note('- a', ...block('2. ~~~')),
    note('1) a', ...block('2. ~~~')),
    note('-', 'text', ...block('2. ~~~')),
    note('1.', 'text', ...block('2. ~~~')),
    note('> q', 'text', '> 2. ~~~', '>    ![[CANARY]]', '>    ~~~'),
    note('1. a', '  ## H', 'text', ...block('2. ~~~')),
  );
});

test('P a fence inside or touching an open math block stops', () => {
  stops('D8',
    note('$$', '~~~', '$$', '![[CANARY]]', '~~~'),
    note('$$ x', '```', '![[CANARY]]', '```'),
    note('a $$ b', '', '$$', ...block('~~~', '')),
    note('> $$', '', '$$', ...block('~~~', '')),
    note('- $$', '', 'text', '', '$$', ...block('~~~', '')),
    note('> [!note] $$', ...block('> ~~~', '> ')),
  );
  stops('U10', note('~~~ $$', '![[CANARY]]', '~~~'));
});

test('P normal code blocks and math still export', () => {
  for (const lines of [
    ['$$', 'x = 1', '$$', '~~~', 'word', '~~~'],
    ['> $$', '> x', '> $$', '', '~~~', 'word', '~~~'],
    ['Cost $$x^2$$ here.', '~~~', 'word', '~~~'],
  ]) present(ok(note(...lines)).body, 'word');
});

// The closed list: a code block in a list is no longer accepted, and math holds no empty line or mark.
test('P code blocks in lists and doubtful math now stop', () => {
  stops('D7',
    note('1. one', '2. ~~~', '   word', '   ~~~'),
    note('text', '1. ~~~', '   word', '   ~~~'),
    note('text', '', '2. ~~~', '   word', '   ~~~'),
    note('text', '> 2. ~~~', '>    word', '>    ~~~'),
    note('> a', '', '> 2. ~~~', '>    word', '>    ~~~'),
    note('- a', '', '    - b', '    - ~~~', '      word', '      ~~~'),
    note('1. a', '   ```', '   x', '', '   ```', '2. ```', '   word', '   ```'),
    note('1. a', '', '   more', '2. ~~~', '   word', '   ~~~'),
    note('1. a', '2. b', '3. ~~~', '   word', '   ~~~'),
    note('1. a', '    ~~~', '    word', '    ~~~'),
    note('- a', '    - ~~~', '      word', '      ~~~'),
  );
  stops('D8', note('$$', 'x', '', 'y', '$$', '', '~~~', 'word', '~~~'));
  stops('U10', note('Use `$$` for math.', '~~~', 'word', '~~~'), note('~~~', '$$', 'word', '~~~'));
});

test('second lock: a secret callout or HTML comment in a code block stops with U10', () => {
  stops('U10',
    note('~~~', '> [!secret]', '> CANARY', '~~~'),
    note('```', '> [!x-gm] CANARY', '```'),
    note('  > [!x]', '```', '> [!dms]', '```'),
    note('~~~', '<!-- CANARY -->', '~~~'),
    note('```dataview', '<!-- CANARY', '```'),
    note('a `<!-- CANARY -->` b'),
  );
  stops('D7',
    note('- a', '', '  ```', '  > [!dms]', '  ```'),
    note('text', '2. ~~~', '   > [!secret]', '   > CANARY', '   ~~~'),
  );
  stops('D8', note('$$', '~~~', '$$', '<!-- CANARY -->', '~~~'));
  // A comment behind an indent is removed now (attack case B15).
  absent(ok(note('text', '', '    <!-- CANARY -->')).html, 'CANARY');
});

test('second lock: code with other callouts or arrows exports, and a secret block still hides code', () => {
  present(ok(note('~~~', '> [!note]', '> word', 'a --> b', '~~~', '`x <! y`')).body, 'word');
  const { html } = ok(note('%%secret%%', '~~~', 'CANARY', '~~~', '`CANARY`', '%%/secret%%', 'word'));
  absent(html, 'CANARY');
  stops('U10',
    note('%%secret%%', '~~~', '<!-- CANARY -->', '~~~', '%%/secret%%'),
    note('%%secret%%', '~~~', '> [!gm] CANARY', '~~~', '%%/secret%%'),
    note('%%secret%%', '`<!--CANARY`', '%%/secret%%'),
  );
});

test('gms, dms and a whole secret word between marks stop with U11', () => {
  for (const type of ['gms', 'DMS', 'gms-notes', 'x-gm', 'x_dm', 'the-secret', 'my.secrets', 'a gms b']) {
    stops('U11', note(`> [!${type}]`, '> CANARY'));
  }
});

test('words that only hold the letters still export', () => {
  for (const type of ['secretary', 'dmg', 'gm1', 'the-secretary', 'xgm', 'x-dmg', 'gmsx', 'note']) {
    present(ok(note(`> [!${type}]`, '> word')).body, 'word');
  }
});

