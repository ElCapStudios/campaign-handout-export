// Cycle 2: the wrong stops W1 to W4 of 0.1.1, with a leak test for the nearest dangerous form of each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { note, ok, stop, absent, present } from './helpers.ts';

const SECRET = ['%%secret%%', 'x[^1] [a][r]', '%%/secret%%', ''];
const stops = (code: string, ...lines: string[]) => assert.equal(stop(note(...lines)).code, code, JSON.stringify(lines));

test('W1 speaker lines export', () => {
  present(ok(note('[Guard]: Stop right there.', '[Mara]: We only want passage.')).body, '[Guard]: Stop right there.', '[Mara]: We only want passage.');
  present(ok(note('[Mara]: "We only want passage."')).body, 'We only want passage.');
  present(ok(note('> [Guard]: Halt - who goes there?')).body, 'who goes there?');
});

test('W1 leak: a line that can still be a definition stops or stays hidden', () => {
  for (const line of [
    '[^1]: CANARY and more', '[^a b]: CANARY and more', '[r]: DM/My CANARY.md', '[r]: My CANARY.md',
    '[r]: http://x.test/ CANARY', '[r]: x "CANARY', "[r]: x 'CANARY", '[r]: x (CANARY',
    '[r]:\u00a0My CANARY', '[r]: My\u00a0CANARY', '[r]: My \u200bCANARY',
  ]) {
    const source = note(...SECRET, line);
    const used = line.startsWith('[^1]');
    if (used) absent(ok(source).html, 'CANARY');
    else stops('D4', ...SECRET, line);
  }
  absent(ok(note(...SECRET, '[r]: http://x.test/ "CANARY words here"')).html, 'CANARY');
  stops('D4', 'A[^1]', '', '[^1]: first', '[Guard]: CANARY and more');
});

test('W2 lists with a bracketed name, a colon and two or more words export', () => {
  present(ok(note('- [Goblin]: AC 15, HP 7/7', '- [Wolf]: AC 13, HP 11')).body, '<li>[Goblin]: AC 15, HP 7/7</li>', '<li>[Wolf]: AC 13, HP 11</li>');
  present(ok(note('1. [Chest]: empty and open', '- [ ] [Door]: still locked', '  - [Key]: on the hook')).body, 'empty and open', 'still locked', 'on the hook');
});

test('W2 kept stop: one word after the colon in a list can be a hidden definition', () => {
  for (const line of ['- [Chest]: empty', '> - [Chest]: empty', '1. [Chest]: empty']) {
    const s = stop(note(line));
    assert.equal(s.code, 'D6');
    assert.match(s.message, /^line 1: .*\[name\]:.*second word/);
    assert.ok(!/Chest|empty/.test(s.message));
  }
});

test('W2 leak: a definition in a list still stops', () => {
  for (const line of ['- [r]: DM/CANARY.md', '- [r]: My CANARY.md', '- [^1]: CANARY and more', '- [r]: http://x.test/ "CANARY"', '- [r]: CANARY.md', '- \u00a0[r]: My CANARY']) {
    stops('D4', ...SECRET, line);
  }
});

test('W3 a heading right after a footnote exports', () => {
  const { body } = ok(note('A.[^a]', '', '[^a]: first', '## Next heading', 'Text'));
  present(body, '<h2>Next heading</h2>', '<p>Text</p>', 'first');
  present(ok(note('> A.[^a]', '>', '> [^a]: first', '> # Quoted heading')).body, '<h1>Quoted heading</h1>');
});

test('W3 leak: a line that only looks like a heading after a removal or without a space stops', () => {
  for (const line of ['#CANARY', '####### CANARY', '#\u00a0CANARY', '<!-- c -->## CANARY', '> # CANARY']) {
    stops('D4', ...SECRET, '[^1]: first', line);
  }
  // The closed list: "-->" must stand alone to close a block.
  stops('U9', ...SECRET, '[^1]: first', '<!--\n-->## CANARY');
  const { html } = ok(note(...SECRET, '[^1]: CANARY', '## PUBLIC'));
  absent(html, 'CANARY');
  present(html, '<h2>PUBLIC</h2>');
});

test('W4 inline code on a further footnote line exports', () => {
  present(ok(note('Sign.[^s]', '', '[^s]: Draw it like this:', '    `<> ()`')).body, 'Draw it like this:', '<code>&lt;&gt; ()</code>');
});

test('W4 leak: a code block or query in a footnote is never printed', () => {
  stops('D7', 'A[^1]', '', '[^1]: a', '    ```dataview', '    CANARY', '    ```');
  // D7 since 0.1.4: the fence check now runs before the definition check.
  stops('D7', 'A[^1]', '', '[^1]: a', '    - ```dataview', '      CANARY', '      ```');
  stops('D7', 'A[^1]', '', '[^1]: a', '', '    1. ~~~mermaid', '       CANARY', '       ~~~');
  absent(ok(note('A[^1]', '', '[^1]: a', '    `$= CANARY`')).html, 'CANARY');
  absent(ok(note(...SECRET, '[^1]: a', '    `CANARY`')).html, 'CANARY');
});

test('a secret, gm or dm callout type with extra marks stops with U11', () => {
  for (const type of ['secret-', 'secret+', 'gm_', ' dm ', '_gm_', '-secret', 'secrets-', 'DM!', '*gm*', 'secret -', 'gm_|meta', 'se\u200bcret-']) {
    stops('U11', `> [!${type}]`, '> CANARY');
  }
  stops('U11', '- > [!secret-] t', '  > CANARY');
});

test('a longer callout word does not stop', () => {
  for (const type of ['secretary', 'gmail', 'dmg', 'note-']) {
    present(ok(note(`> [!${type}]`, '> PUBLIC')).body, 'PUBLIC');
  }
});

test('a line of only unusual spaces after a footnote stops', () => {
  for (const line of ['\u00a0', '\u3000', '\u200b', '    \u00a0', ' \u00a0 ']) {
    stops('D4', ...SECRET, '[^1]: a', '', line, '    CANARY');
    stops('D4', 'A[^1]', '', '[^1]: a', line);
  }
});

test('W1 a one-word speaker line next to a longer one is never dropped in silence', () => {
  for (const lines of [['[Guard]: Go on then.', '[Mara]: Yes.'], ['[Mara]: Yes.', '[Guard]: Go on then.']]) {
    const s = stop(note(...lines));
    assert.equal(s.code, 'D6');
    assert.equal(s.line, lines[0] === '[Mara]: Yes.' ? 1 : 2);
  }
});

test('W3 a comment after the heading text does not bring the stop back', () => {
  present(ok(note('A[^a]', '', '[^a]: first', '## Gate %% CANARY %%')).body, '<h2>Gate</h2>');
  absent(ok(note('A[^a]', '', '[^a]: first', '## Gate %% CANARY %%')).html, 'CANARY');
  stops('U9', ...SECRET, '[^1]: first', '<!--', '## -->## CANARY');
});
