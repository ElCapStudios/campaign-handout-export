export type ReportItem = { type: string; line: number; text: string };
export type Stop = { code: string; line: number; message: string };
export type Line = { no: number; text: string; cut?: boolean };
export type Code = { kind: 'fence' | 'span'; body: string; lang: string; source: string };

// Messages are fixed text. They never repeat note text (spec check U13).
const MESSAGES: Record<string, string> = {
  U1: 'a %% comment cannot be read safely: put each %% alone on its own line, or write one comment on one line with a space before the first %%',
  U4: 'a secret block is not closed: put %%/secret%% alone on a line after the hidden text',
  U5: 'a secret marker is out of order: give each %%secret%% one %%/secret%% after it, and do not put one block inside another',
  U6: 'a secret marker must stand alone on its line: move the other text to another line',
  U7: 'a marker or comment changes its quote or callout depth: use the same number of > on the opening line, the closing line and each line between',
  U8: 'a comment looks like a secret marker: write exactly %%secret%% and %%/secret%%, each alone on a line',
  U9: 'a code block, HTML comment or property block is not closed or cannot be read safely, or there is a <% template tag: close each one with its mark alone on a line, write --- with nothing else around properties, keep %%, code and comment marks out of properties, and delete template tags',
  U10: 'a mark (%%, code, $$, HTML comment, template tag or secret callout) is inside code, an HTML comment or another mark: remove it, or put the two on separate lines',
  U11: 'a secret, gm or dm callout is not a marker in this version: use a %%secret%% block',
  U12: 'raw HTML is not allowed: remove the tag, or put it in a code block',
  D1: 'a link is not closed: close its brackets',
  D2: 'the file is not plain UTF-8 text, or it has an unusual line end or break character here: save it as UTF-8 with normal line ends and delete that character',
  D3: 'inline code cannot be read safely: if the ` is an apostrophe, type \' in its place; for code, use one backtick on each side, both on the same line, with no backslash before them and no | inside a table',
  D4: 'a footnote or link definition is written in a form that cannot be read safely: put it on one unindented line, with an empty line (no spaces at all) after it',
  D5: 'quotes, lists or links are nested too deeply: use fewer levels',
  D6: 'a line written as [name]: and one word can be read as a hidden link definition: add a second word, or remove the colon',
  D7: 'a code block does not start or continue safely: put the ``` or ~~~ at the left edge or right after > marks, with at most one word after it, and give each line inside the same > marks',
  D8: 'math or a dollar sign cannot be read safely: for a price, write "gp" or "dollars" in place of $; for math, put $$ alone on the line before and after it, with no empty line between',
  U11_IN_SECRET: 'a secret, gm or dm callout is inside a secret block: delete the callout line, as the block already hides the text',
  U9_HTML: 'an HTML comment does not end on this line: put <!-- alone on the line before the text and --> alone on the line after it',
};

export class StopError extends Error {
  stop: Stop;
  // `text` picks a closer message for the same code.
  constructor(code: string, line: number, text = code) {
    const message = `line ${line}: ${MESSAGES[text]}.`;
    super(message);
    this.stop = { code, line, message };
  }
}

export const OPEN = '\uE000';
export const CLOSE = '\uE001';
export const PLACEHOLDER = /\uE000(\d+)\uE001/g;
