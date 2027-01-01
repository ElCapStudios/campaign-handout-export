// Build 0.1.6: messages and section marks (QA faults F1 and F2, decision 21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { stop, ok, absent, present } from './helpers.ts';

function stopsU8(source: string, line = 1) {
  const s = stop(source);
  assert.equal(s.code, 'U8', JSON.stringify(source));
  assert.equal(s.line, line, JSON.stringify(source));
  assert.ok(!/CANARY/i.test(s.message));
}

// A normal note: the comment is removed and the text is shown.
function exports(source: string) {
  const { html } = ok(source);
  absent(html, 'CANARY');
  present(html, 'PUBLIC');
}

test('F1: the U8 message gives one fix only', () => {
  const { message } = stop('%%secret start%%\nCANARY\n%%secret end%%\n');
  assert.match(message, /%%secret%% and %%\/secret%%, each alone on a line\.$/);
  assert.ok(!/words/i.test(message), message);
});

test('F1 near: an exact marker pair exports', () => {
  exports('PUBLIC\n%%secret%%\nCANARY\n%%/secret%%\n');
});

test('F2: a short comment with a start or end word and a secret word stops', () => {
  const marks = [
    'startsecret', 'endsecret', 'secretstart', 'secretEnd', 'beginhidden', 'closegm', 'dmsopen', 'stop_secrets',
    'secret starts here', 'the secret door ends here', 'begin hidden part', 'GM stop', 'close dms', 'open gms now',
    'secret\u200b start', '--- secret start here, ok? ---',
  ];
  for (const mark of marks) {
    for (const before of ['', '# ', '### ', '- ', '> ', '> ## ', 'Text ']) {
      stopsU8(`${before}%% ${mark} %%\nCANARY\n`);
    }
  }
  stopsU8('# %% secret start %%\nCANARY\n# %% secret end %%\n');
});

test('F2 near: normal comments export', () => {
  for (const body of [
    'He tells the party about the secret ending of the play',
    'the secret door ends here today',
    'the door ends here',
    'a secret door',
    'send the gm a note',
    'startle the guard',
    'weekend plans',
  ]) exports(`PUBLIC %% CANARY %%\nPUBLIC %% ${body} %%\n`);
});

test('item 3: a short marker word under a heading mark stops', () => {
  for (const source of ['## %%DM only%%\n', '# %% GM %%\n', '> ### %% secret door %%\n', '- ## %%DMs%%\n', '## %%DM only%% Notes\n']) {
    stopsU8(source);
  }
});

test('item 3 near: a normal comment under a heading exports', () => {
  exports('## %% CANARY draft two %%\nPUBLIC\n');
  exports('## PUBLIC %% DM %%\n');
});

test('item 4: U11 inside a secret block says to delete the callout line', () => {
  const s = stop('%%secret%%\n> [!gm] CANARY\n%%/secret%%\n');
  assert.equal(s.code, 'U11');
  assert.match(s.message, /delete the callout line/);
  assert.ok(!/use a %%secret%% block/.test(s.message));
  assert.match(stop('> [!gm] CANARY\n').message, /use a %%secret%% block/);
});

test('item 4 near: a secret block with a plain quote exports', () => {
  exports('PUBLIC\n%%secret%%\n> CANARY\n%%/secret%%\n');
});

test('item 5: D8 names a price', () => {
  const s = stop('Inn price: $$\n');
  assert.equal(s.code, 'D8');
  assert.match(s.message, /for a price, write "gp" or "dollars" in place of \$/);
  exports('PUBLIC Inn price: 2 gp\n');
});

test('item 5: D3 names the apostrophe', () => {
  const s = stop('rock`n roll\n');
  assert.equal(s.code, 'D3');
  assert.match(s.message, /apostrophe, type ' in its place/);
  exports("PUBLIC rock'n roll\n");
});

test('item 5: U9 says how to write an HTML comment over two lines', () => {
  const s = stop('<!-- CANARY\nmore -->\n');
  assert.equal(s.code, 'U9');
  assert.match(s.message, /HTML comment.*<!-- alone on the line before.*--> alone on the line after/);
  exports('<!--\nCANARY\nmore\n-->\nPUBLIC\n');
});

// The two marks around the hidden text, as a pair of openers and closers.
const PAIRS: [string, string][] = [
  ['secret start', 'secret end'],
  ['startsecret', 'endsecret'],
  ['DM only', 'end of DM'],
];

test('a %% block comment with a section mark stops at its opening line', () => {
  for (const [a, b] of PAIRS) {
    for (const q of ['', '> ']) {
      stopsU8(`PUBLIC\n${q}%%\n${q}${a}\n${q}%%\n${q}CANARY\n${q}%%\n${q}${b}\n${q}%%\n`, 2);
    }
  }
  stopsU8('%%\nsecret\nstarts here\n%%\nCANARY\n');
});

test('a %% block comment with a lone marker stops', () => {
  for (const mark of ['DM only', 'GM', 'secret door']) stopsU8(`%%\n${mark}\n%%\nCANARY\n`);
});

test('a %% block comment with a real sentence exports', () => {
  exports('%%\nHe tells the party about the secret ending of the play. CANARY\n%%\nPUBLIC\n');
  exports('%%\nCANARY trap\n%%\nPUBLIC\n');
});

test('HTML comments used as secret markers stop', () => {
  for (const [a, b] of [...PAIRS, ['secret', '/secret'], ['GM', '/GM']]) {
    stopsU8(`<!-- ${a} -->\nCANARY\n<!-- ${b} -->\n`);
    stopsU8(`<!--\n${a}\n-->\nCANARY\n<!--\n${b}\n-->\n`);
  }
  stopsU8('## <!-- DM only -->\nCANARY\n');
  stopsU8('PUBLIC <!-- secret start --> CANARY\n');
});

test('a normal HTML comment exports', () => {
  exports('<!-- trap -->\nPUBLIC <!-- CANARY -->\n');
  exports('<!--\nHe tells the party about the secret ending of the play. CANARY\n-->\nPUBLIC\n');
});
