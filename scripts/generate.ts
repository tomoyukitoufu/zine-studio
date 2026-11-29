import { mkdir, writeFile } from 'node:fs/promises';
import { filename, optionsSchema } from '../lib/options';
import { generatePdf } from '../lib/pdf';

async function main() {
  const [count = '8', format = 'booklet', mode = 'mono', theme = mode === 'mono' ? 'mono-simple' : 'magazine', dir = 'out'] = process.argv.slice(2);
  const options = optionsSchema.parse({ count, format, mode, theme });
  const { bytes, warnings } = await generatePdf(options);
  await mkdir(dir, { recursive: true });
  const file = `${dir}/${filename(options)}`;
  await writeFile(file, bytes);
  console.log(`${file} (${bytes.length} bytes)`);
  for (const warning of warnings) console.warn(warning);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
