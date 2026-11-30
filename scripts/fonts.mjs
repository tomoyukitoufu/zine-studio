import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import subset from 'subset-font';
import { fontTables, subsetJapaneseFont } from '../lib/font-subset.mjs';

const run = promisify(execFile);
const release = 'https://raw.githubusercontent.com/google/fonts/5026800714d07231937d92eb4cceabf06e05d74e/ofl';
const files = [
  ['sans', 'notosansjp/NotoSansJP%5Bwght%5D.ttf'],
  ['serif', 'notoserifjp/NotoSerifJP%5Bwght%5D.ttf'],
];
const ttf = Buffer.from([0, 1, 0, 0]);

await mkdir('.fonts', { recursive: true });
const temp = await mkdtemp('.fonts/setup-');
try {
  const { labels, markers } = JSON.parse(await readFile('sample-assets/print-test.json', 'utf8'));
  const copy = [...Object.values(labels), ...Object.values(markers)].join('\n');
  const results = await Promise.allSettled(files.map(async ([name, source]) => {
    const output = `.fonts/regular-${name}.ttf`;
    let regular = await readFile(output).catch(() => null);
    if (!regular?.subarray(0, 4).equals(ttf)) {
      const input = `${temp}/${name}-variable.ttf`;
      await run('curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '120',
        `${release}/${source}`, '-o', input]);
      regular = await subset(await readFile(input), '', {
        ...fontTables, keepAllGlyphs: true, variationAxes: { wght: 400 },
      });
      const staged = `${temp}/${name}.ttf`;
      await writeFile(staged, regular);
      await rename(staged, output);
    }
    const print = `${temp}/print-${name}.ttf`;
    await writeFile(print, await subsetJapaneseFont(regular, copy));
    await rename(print, `.fonts/print-${name}.ttf`);
  }));
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
