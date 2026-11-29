import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';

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
  const copy = `${temp}/copy.txt`;
  await writeFile(copy, [...Object.values(labels), ...Object.values(markers)].join('\n'));
  const results = await Promise.allSettled(files.map(async ([name, source]) => {
    const output = `.fonts/regular-${name}.ttf`;
    const cached = await readFile(output).catch(() => null);
    if (!cached?.subarray(0, 4).equals(ttf)) {
      const input = `${temp}/${name}-variable.ttf`;
      const regular = `${temp}/${name}.ttf`;
      await run('curl', ['--fail', '--silent', '--show-error', '--location', '--max-time', '120',
        `${release}/${source}`, '-o', input]);
      await run('fonttools', ['varLib.instancer', input, 'wght=400', '--update-name-table', '-o', regular]);
      await rename(regular, output);
    }
    // Keep the cmap and glyph order produced by FontTools. pdf-lib embeds this pre-subset font intact.
    const subset = `${temp}/print-${name}.ttf`;
    // Default glyph IDs keep PDF text extraction consistent for horizontal Japanese and English.
    await run('pyftsubset', [output, `--text-file=${copy}`, '--unicodes=U+0020-007E',
      '--name-IDs=*', '--drop-tables+=GSUB,GPOS', `--output-file=${subset}`]);
    await rename(subset, `.fonts/print-${name}.ttf`);
  }));
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
