import { readFile } from 'node:fs/promises';
import { subsetJapaneseFont } from './font-subset.mjs';

export async function projectFont(file: string, text: string): Promise<Buffer> {
  try {
    return await subsetJapaneseFont(await readFile(`.fonts/regular-${file}`), text);
  } catch {
    throw new Error('PDF用フォントを準備できません。npm run fonts を実行してください。');
  }
}
