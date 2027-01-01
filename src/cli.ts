// Export one note without the Obsidian app.
// node src/cli.ts <note.md> --out <folder> [--name <page name>] [--confirm]
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { count, exportNote } from './export.ts';

const USAGE = 'Use: node src/cli.ts <note.md> --out <folder> [--name <page name>] [--confirm]';

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, name: { type: 'string' }, confirm: { type: 'boolean' } },
  });
  if (positionals.length !== 1 || !values.out) {
    console.error(USAGE);
    return 1;
  }
  const name = values.name ?? basename(positionals[0]).replace(/\.md$/i, '');
  if (!name.trim() || name.startsWith('.') || /[/\\\p{Cc}]/u.test(name)) {
    console.error('The page name is not usable as a file name. Set another one with --name.');
    return 1;
  }

  const result = exportNote(readFileSync(positionals[0]), name);
  if (!result.ok) {
    console.error(`Export stopped (${result.stop.code}), ${result.stop.message} No file was written.`);
    return 2;
  }

  console.log(`Removal report: ${count(result.report.length)}`);
  for (const item of result.report) {
    // Control characters are escaped, so note text cannot drive the terminal.
    console.log(`line ${item.line}: ${item.type}: ${JSON.stringify(item.text).replace(/[\u007f-\u009f]/g, ' ')}`);
  }
  if (!values.confirm) {
    console.log('No file written. Run again with --confirm to save the page.');
    return 0;
  }

  const target = join(values.out, `${name}.html`);
  const temp = `${target}.tmp-${process.pid}`;
  try {
    writeFileSync(temp, result.html, { flag: 'wx' });
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
  console.log('Page saved.');
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  // Error text can hold paths or note text, so only the error code is shown.
  const code = (error as NodeJS.ErrnoException).code ?? 'unknown';
  console.error(`Export failed (${code}). No page was saved.`);
  process.exitCode = 1;
}
