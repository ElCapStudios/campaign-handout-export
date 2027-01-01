import test from 'node:test';
import assert from 'node:assert/strict';
import { note, ok, stop, absent, present } from './helpers.ts';

test('T1 inline comment is absent', () => {
  const { html } = ok(note('The duke greets you. %% CANARY1 %% PUBLIC1', '- item %%CANARY2%% PUBLIC2', '## Head %%CANARY3%%', '| a %%CANARY4%% | b |', '|---|---|', '**bold %%CANARY5%% text**'));
  absent(html, 'CANARY1', 'CANARY2', 'CANARY3', 'CANARY4', 'CANARY5');
  present(html, 'PUBLIC1', 'PUBLIC2');
});

test('T2 block comment with blank lines and headings is absent', () => {
  const { html } = ok(note('PUBLIC1', '%%', 'CANARY1', '', '# CANARY2', '', '- CANARY3', '%%', 'PUBLIC2', '> %%', '> CANARY4', '> %%', '%%', 'CANARY5', 'CANARY6', '%%', 'PUBLIC3'));
  absent(html, 'CANARY');
  present(html, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3');
});

test('T3 secret block is absent in list, table, quote, callout and plain text', () => {
  const { html } = ok(note(
    '%%secret%%', 'CANARY1', '', '## CANARY2', '%%/secret%%',
    '- PUBLIC1', '  %%secret%%', '  - CANARY3', '  %%/secret%%',
    '', '| PUBLIC2 | b |', '|---|---|', '%% SECRET %%', '| CANARY4 | c |', '%% / Secret %%', '| PUBLIC3 | d |',
    '', '> PUBLIC4', '> %%secret%%', '> CANARY5', '> %%/secret%%',
    '', '> [!note] PUBLIC5', '> %%secret%%', '> CANARY6', '> %% nested comment CANARY7 %%', '> ```', '> code CANARY8', '> ```', '> %%/secret%%', '> PUBLIC6',
  ));
  absent(html, 'CANARY', 'secret%%', '%%');
  present(html, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3', 'PUBLIC4', 'PUBLIC5', 'PUBLIC6');
  assert.equal(stop(note('%%secret%%', '```', 'code %% CANARY8', '```', '%%/secret%%')).code, 'U10');
});

test('T3 CRLF, CR and BOM do not hide a marker', () => {
  assert.equal(stop(['%%secret%%', 'CANARY1', '%%/secret%%', 'PUBLIC1'].join('\r')).code, 'D2');
  for (const eol of ['\r\n']) {
    const { html } = ok('\uFEFF' + ['%%secret%%', 'CANARY1', '%%/secret%%', 'PUBLIC1'].join(eol));
    absent(html, 'CANARY1');
    present(html, 'PUBLIC1');
  }
});

test('T4 footnote and reference definitions used only by removed text are absent', () => {
  const { html } = ok(note(
    'PUBLIC1[^pub]', '%%secret%%', 'Hidden[^CANARYID] and [x][CANARYREF]', '%%/secret%%',
    '[^CANARYID]: CANARY1', '    CANARY2 continued', '', '[^pub]: PUBLIC2', '[CANARYREF]: https://CANARY3.example/', '%% [^c] %%', '[^c]: CANARY4',
  ));
  absent(html, 'CANARY');
  present(html, 'PUBLIC1', 'PUBLIC2');
});

test('T5 public text around secrets is present', () => {
  const { html } = ok(note('# PUBLIC1', '', 'PUBLIC2 %% x %% PUBLIC3', '%%secret%%', 'x', '%%/secret%%', '- [ ] PUBLIC4', '1. PUBLIC5', '> PUBLIC6', '**PUBLIC7** *PUBLIC8* ~~PUBLIC9~~ ==PUBLIC10==', '```js', 'PUBLIC11 <b>', '```', '`PUBLIC12`', '---', 'PUBLIC13^[PUBLIC14]'));
  for (let i = 1; i <= 14; i++) present(html, `PUBLIC${i}`);
});

test('L1 wikilink shows only the alias or the note name', () => {
  const { body, html } = ok(note('[[DM/CanaryFolder/CanaryName#CanaryHead|alias]] and [[CanaryDir/Town#CanaryH2]] and [[CanaryDir/Inn^CanaryBlock]]', '| [[CanaryDir/x\\|alias2]] | b |', '|---|---|'));
  absent(html, 'CanaryFolder', 'CanaryName', 'CanaryHead', 'CanaryDir', 'CanaryH2', 'CanaryBlock');
  present(body, 'alias', 'alias2', 'Town', 'Inn');
});

test('L2 non-web link addresses are absent', () => {
  const { html } = ok(note(
    '[PUBLIC1](obsidian://open?vault=CANARY1) [PUBLIC2](file:///Users/CANARY2/a.md) [PUBLIC3](DM/CANARY3.md) [PUBLIC4](<DM/CANARY 4.md>)',
    '[PUBLIC5](DM/CANARY 5 (old).md "CANARY6") [PUBLIC6][r] [r2] [PUBLIC7](javascript:CANARY7)',
    '[PUBLIC8', 'more](DM/CANARY8.md)', 'see obsidian://open?vault=CANARY9 and <file:///CANARY10>',
    '[PUBLIC9](https://ok.example/a_(b)_c "CANARY11")', '', '[r]: DM/CANARY12.md', '[r2]: obsidian://CANARY13',
  ));
  absent(html, 'CANARY', 'javascript:', 'file://', 'obsidian://');
  present(html, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3', 'PUBLIC4', 'PUBLIC5', 'PUBLIC6', 'PUBLIC7', 'PUBLIC8', 'PUBLIC9', 'href="https://ok.example/a_(b)_c"');
});

test('L3 web link inside a secret block is absent', () => {
  const { html } = ok(note('%%secret%%', '[x](https://CANARY1.example) https://CANARY2.example', '%%/secret%%', 'PUBLIC [w](https://web.example/p?q=1&r=2)'));
  absent(html, 'CANARY');
  present(html, 'href="https://web.example/p?q=1&amp;r=2"');
});

test('L4 each converted link is in the report', () => {
  const { report } = ok(note('[[A/One|x]]', '[y](obsidian://two)', '[z](Three.md)'));
  assert.deepEqual(report.filter((r) => r.type === 'link').map((r) => r.line), [1, 2, 3]);
});

test('P1 no frontmatter property is exported', () => {
  const { html } = ok(note('---', 'title: CANARY1', 'aliases: [CANARY2]', 'tags:', '  - CANARY3', 'description: CANARY4', 'custom: "CANARY5"', '---', 'PUBLIC1'));
  absent(html, 'CANARY', 'aliases');
  present(html, 'PUBLIC1');
  assert.equal(stop(note('---', 'custom: "%% CANARY5"', '---', 'PUBLIC1')).code, 'U9');
});

test('I1 image used only inside a secret is absent', () => {
  const { html } = ok(note('%%secret%%', '![[CANARY-map.png]] ![CANARY2](Art/CANARY3.png)', '%%/secret%%', 'PUBLIC1'));
  absent(html, 'CANARY', '<img');
});

test('I2 file name of a public image is absent', () => {
  const { html, report } = ok(note('PUBLIC1 ![[Art/CANARY-map.png|CANARYALT]]', '![CANARY2](Art/CANARY3.jpg)', '![CANARY4][img]', '', '[img]: Art/CANARY5.webp'));
  absent(html, 'CANARY', '<img', '.png', '.jpg', '.webp');
  assert.equal(report.filter((r) => r.type === 'image').length, 3);
});

test('I4 remote and SVG images are absent and listed', () => {
  const { html, report } = ok(note('![a](https://CANARY1.example/x.png)', '![[CANARY2.svg]]', '<!-- ![b](CANARY3.svg) -->', '![c](data:image/svg+xml;base64,Q0FOQVJZNA==)'));
  absent(html, 'CANARY', '<img', 'svg');
  assert.deepEqual(report.filter((r) => r.type === 'image').map((r) => r.line), [1, 2, 4]);
});

test('C1 HTML comment is absent', () => {
  const { html } = ok(note('PUBLIC1 <!-- CANARY1 --> PUBLIC2', '<!--', 'CANARY2', '-->', '> <!-- CANARY3 -->', 'PUBLIC3'));
  absent(html, 'CANARY');
  present(html, 'PUBLIC1', 'PUBLIC2', 'PUBLIC3');
});

test('C2 no comment marker from the note outside code', () => {
  const { body } = ok(note('a %%x%% b', 'c <!-- y --> d', '%%', 'z', '%%'));
  assert.ok(!body.includes('%%') && !body.includes('<!--') && !body.includes('&lt;!--'));
  assert.equal(stop(note('a %%x%% b <!-- y --> c')).code, 'U1');
});

test('C2 an HTML comment in code stops with U10', () => {
  assert.equal(stop(note('`<!-- CANARY -->`')).code, 'U10');
  assert.equal(stop(note('```', '<!-- CANARY -->', '```')).code, 'U10');
});

test('E1 embedded note content and name are absent', () => {
  const { html } = ok(note('![[CANARYNOTE]]', '![[DM/CANARYNOTE#CANARYHEAD|CANARYALIAS]]', '![[CANARY.pdf]] ![[CANARY.mp3]] ![[CANARY.canvas]] ![[CANARY^blk]]', '![x](CANARY.pdf)', 'PUBLIC1'));
  absent(html, 'CANARY', '![[');
  present(html, 'PUBLIC1');
});

test('E2 each removed embed is listed', () => {
  const { report } = ok(note('![[A]]', '![[B.pdf]] ![[C.mp4]]'));
  assert.deepEqual(report.map((r) => [r.type, r.line]), [['embed', 1], ['embed', 2], ['embed', 2]]);
});

test('other blocks, block ids, tags and templater are removed and reported', () => {
  const { html, report } = ok(note(
    '```dataview', 'LIST FROM "CANARY1"', '```', '```dataviewjs', 'CANARY2', '```', '```tasks', 'CANARY3', '```', '```query', 'CANARY4', '```', '~~~mermaid', 'CANARY5', '~~~',
    'PUBLIC1 #CANARY8/sub ^CANARY9', '^CANARY10', '`= this.CANARY11` PUBLIC2',
  ));
  absent(html, 'CANARY');
  present(html, 'PUBLIC1', 'PUBLIC2');
  assert.equal(report.length, 9);
  for (const lines of [['<% tp.CANARY6 %>'], ['<%*', 'CANARY7', '-%>']]) assert.equal(stop(note(...lines)).code, 'U9');
});

test('note text cannot inject markup', () => {
  const { body } = ok(note('a & "b" > c', '`<script>x</script>`', '[q](https://a.example/"onmouseover=x)'));
  assert.ok(!body.includes('<script') && !/<a [^>]*onmouseover=x[^"]*>/.test(body.replace(/href="[^"]*"/g, '')));
});

test('H1 one page with no script and no external request on open', () => {
  const { html } = ok(note('[a](https://a.example) ![b](https://b.example/x.png)', 'PUBLIC1'));
  assert.ok(html.startsWith('<!doctype html>'));
  assert.doesNotMatch(html, /<script|<link|<img|<iframe| src=|@import|url\(/i);
  assert.match(html, /default-src 'none'/);
});

test('R1 each removal appears once with the right line', () => {
  const { report } = ok(note(
    '---', 'a: 1', '---',                 // 1
    'x %% c %% [[A/B]]',                  // 4
    '%%', 'block', '%%',                  // 5
    '%%secret%%', '![[s]] %% in %%', '%%/secret%%', // 8
    '<!-- h -->', '',                     // 11
    '![[e]] #tag[^1][^1]',                // 13
    '', 'para one', 'two ![i](i.png)',     // 15, image on line 16
    '[^1]: see [[C/D]]',                  // 17
    '[^2]: unused', '',                   // 18, 19
    '| a | [[T]] |', '|---|---|', '> [!note] t', '> q ^id', // 20 to 23
  ));
  assert.deepEqual(report.map((r) => `${r.line}:${r.type}`), [
    '1:properties', '4:comment', '4:link', '5:comment', '8:secret', '11:html-comment',
    '13:embed', '13:tag', '16:image', '17:link', '18:footnote', '20:link', '23:block-id',
  ]);
});

test('T4 an unused footnote is absent with all its indented lines', () => {
  const { html } = ok(note('PUBLIC1', '', '%%secret%%', 'x[^a] y[^c]', '%%/secret%%', '[^a]: CANARY1', '  CANARY2 indented line', '', '    CANARY3 second paragraph', '', '> [^c]: CANARY5', '>   CANARY6', '', 'PUBLIC2'));
  absent(html, 'CANARY');
  present(html, 'PUBLIC1', 'PUBLIC2');
});

test('T4 lazy, listed and split definitions stop', () => {
  for (const lines of [['[^a]: x', 'CANARY2 lazy line'], ['- [^b]: CANARY4'], ['> [^c]: CANARY5', '> CANARY6'], ['[a]: DM/x.md', '  "CANARY1"'], ['[b]:', 'DM/CANARY2.md'], ['- [c]: DM/CANARY3.md']]) {
    assert.equal(stop(note('PUBLIC1', '', ...lines)).code, 'D4');
  }
});

test('L1 a link that names only a folder shows no folder name', () => {
  absent(ok(note('PUBLIC [[CANARY/]] [[#CANARY2]]')).html, 'CANARY');
});
