import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function projectFont(file: string, text: string) {
  const temporary = await mkdtemp(join(tmpdir(), 'zine-font-'));
  try {
    const input = join(temporary, 'copy.txt');
    const output = join(temporary, 'font.ttf');
    await writeFile(input, [...new Set(text)].join(''), 'utf8');
    try {
      await run('pyftsubset', [`.fonts/regular-${file}`, `--text-file=${input}`, '--unicodes=U+0020-007E',
        '--name-IDs=*', '--drop-tables+=GSUB,GPOS', `--output-file=${output}`], { timeout: 15_000 });
    } catch {
      throw new Error('PDF用フォントを準備できません。FontToolsを確認し、npm run fonts を実行してください。');
    }
    return await readFile(output);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
