// One test group for each fault in the build 0.1.0 check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportNote } from '../src/export.ts';
import { note, ok, stop, absent, present } from './helpers.ts';

const USE = ['%%secret%%', 'x[^1] [a][r]', '%%/secret%%', ''];

// Each note must either stop, or give a page without the canary.
function safe(source: string, code?: string) {
  const r = exportNote(source, 'Note');
  if (r.ok) absent(r.html, 'CANARY');
  if (code) assert.equal(r.ok ? 'page written' : r.stop.code, code, JSON.stringify(source));
}

test('A a Unicode line separator does not hide a definition', () => {
  for (const sep of ['\u2028', '\u2029', '\u0085', '\v', '\f']) {
    safe(note(...USE, `[^1]: CANARY${sep}more`));
    safe(note(...USE, `[r]: DM/CANARY.md${sep}`));
    safe(note('---', `a: CANARY${sep}`, '---', 'PUBLIC'));
  }
  absent(ok(note(...USE, '[^1]: CANARY\u2028more')).html, 'CANARY', 'more');
});

test('B a definition indented 4 spaces stops', () => {
  safe(note('- item', '', ...USE, '    [^1]: CANARY'), 'D4');
  safe(note('- item', '', ...USE, '\t[r]: http://CANARY.test/'), 'D4');
  safe(note('- item', '', '[a][r]', '', '    [r]: DM/CANARY.md'), 'D4');
});

test('C a definition behind list, quote or task marks stops', () => {
  for (const mark of ['- > ', '> - ', '- - ', '1. - ', '- [ ] ', '> - [x] ', '- ', '\u00a0']) {
    safe(note(...USE, `${mark}[^1]: CANARY`), 'D4');
    safe(note(...USE, `${mark}[r]: DM/CANARY.md`), 'D4');
  }
});

test('D a doubtful line after a footnote stops', () => {
  for (const next of ['2. CANARY', '| CANARY', '*', '- CANARY', '#CANARY', 'CANARY', '> CANARY', '\u00a0', '```']) {
    safe(note(...USE, '[^1]: first', next, ...(next === '*' || next === '\u00a0' ? ['CANARY'] : next === '```' ? ['CANARY', '```'] : [])), 'D4');
  }
  safe(note(...USE, '[^1]: first', '%% c %%', 'CANARY'), 'D4');
  safe(note(...USE, '[^1]: first', '', '  CANARY'), 'D4');
  safe(note('PUBLIC[^p]', '', '[^p]: a', '', '    [^1]: CANARY'), 'D4');
  safe(note(...USE, '> [^1]: first', 'CANARY'), 'D4');
});

test('E a reference definition in a doubtful form stops', () => {
  safe(note(...USE, '[r]: http://x.test/ "one', 'CANARY"'), 'D4');
  safe(note(...USE, '[r]: http://x.test/', '"CANARY"'), 'D4');
  safe(note(...USE, '[r]: http://x.test/', '  (CANARY)'), 'D4');
  safe(note(...USE, '[r\\]x]: http://CANARY.test/'), 'D4');
  safe(note(...USE, '[r', 'x]: http://CANARY.test/'), 'D4');
  safe(note(...USE, '[r]:', 'DM/CANARY.md'), 'D4');
  safe(note(...USE, '[^a b]: CANARY'), 'D4');
  safe(note(...USE, '[r]: DM/My CANARY.md'), 'D4');
});

test('F a "..." line does not end the property block early', () => {
  safe(note('---', 'a: 1', '...', 'prop: CANARY', '---', 'Pub'), 'U9');
  safe(note('---\u00a0', 'prop: CANARY', '---', 'Pub'));
});

test('G a secret callout with unusual spaces or marks stops', () => {
  for (const line of ['> [!secret\u00a0]', '> [!\u2003gm]', '>\u00a0[!dm]', '> [!se\u200bcret]', '- [ ] > [!secret]', '1. [x] > [!gm]- t', '> [!secrets]', '> [!secret\u3000|x]']) {
    safe(note(line, '> CANARY'), 'U11');
  }
});

test('deep nesting stops with a clear message', () => {
  for (const source of ['>'.repeat(20000) + ' x', Array.from({ length: 3000 }, (_, i) => ' '.repeat(i * 2) + '- x').join('\n'), '[a '.repeat(3000) + 'x' + '](https://a.example)'.repeat(3000)]) {
    const s = stop(source);
    assert.equal(s.code, 'D5');
    assert.match(s.message, /line \d+: .*nested/);
  }
});

test('a public line after an unused footnote is never dropped in silence', () => {
  assert.equal(stop(note('[^1]: a', '%%secret%%', 'x', '%%/secret%%', 'PUBLIC')).code, 'D4');
  present(ok(note('[^1]: a', '%%secret%%', 'x', '%%/secret%%', '', 'PUBLIC')).html, 'PUBLIC');
});

test('a folded callout is shown and listed in the report', () => {
  const { html, report } = ok(note('> [!note]- PUBLIC1', '> PUBLIC2', '', '- > [!tip]-', '  > PUBLIC3', '', '> [!note]+ open', '> [!note] plain'));
  present(html, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3');
  assert.deepEqual(report.map((r) => [r.type, r.line]), [['folded-callout', 1], ['folded-callout', 4]]);
});

test('a code block inside a footnote stops, so a query is not printed', () => {
  safe(note('PUBLIC[^1]', '', '[^1]: a', '', '    ```dataview', '    CANARY', '    ```'), 'D7');
});

