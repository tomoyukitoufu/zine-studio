import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { createStoryZip } from './story-zip';

test('Stories ZIP preserves every numbered PNG filename, order, and bytes', async () => {
  const pages = Array.from({ length: 24 }, (_, i) => {
    const name = `zine-夏の記録-p${String(i + 1).padStart(2, '0')}.png`;
    const data = Uint8Array.of(137, 80, 78, 71, i);
    return { name, data, file: new Blob([data], { type: 'image/png' }) };
  });
  const zip = await createStoryZip(pages, new AbortController().signal);
  assert.equal(zip.type, 'application/zip');
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(entries), pages.map(page => page.name));
  for (const { name, data } of pages) assert.deepEqual(entries[name], data);
});

test('cancelled Stories ZIP creation aborts', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(createStoryZip([{ name: 'page.png', file: new Blob() }], controller.signal),
    { name: 'AbortError' });
});
