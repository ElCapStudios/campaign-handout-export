// Builds main.js, the file the app loads. It is not minified, so it can be read.
// With --release it puts the three release files in dist/, and stops while a value is not set.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { releaseErrors } from './release-check.mjs';

const release = process.argv.includes('--release');
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
if (release) {
  const errors = releaseErrors(read('manifest.json'), read('release.json'));
  if (errors.length) {
    for (const error of errors) console.error(`Release build stopped: ${error}.`);
    process.exit(1);
  }
  rmSync('dist', { recursive: true, force: true });
  mkdirSync('dist');
  for (const name of ['manifest.json', 'styles.css']) copyFileSync(name, `dist/${name}`);
}

await build({
  entryPoints: ['src/main.ts'],
  outfile: release ? 'dist/main.js' : 'main.js',
  bundle: true,
  format: 'cjs',
  target: 'es2021',
  external: ['obsidian', 'electron'],
  logLevel: 'info',
});
