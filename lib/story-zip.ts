import { Zip, ZipPassThrough } from 'fflate';

export async function createStoryZip(pages: readonly { name: string; file: Blob }[], signal: AbortSignal) {
  const parts: BlobPart[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    parts.push(data.buffer instanceof ArrayBuffer
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data));
  });

  try {
    for (const page of pages) {
      signal.throwIfAborted();
      const bytes = new Uint8Array(await page.file.arrayBuffer());
      signal.throwIfAborted();
      const entry = new ZipPassThrough(page.name);
      zip.add(entry);
      // PNGs are already compressed.
      entry.push(bytes, true);
    }
    zip.end();
    return new Blob(parts, { type: 'application/zip' });
  } catch (error) {
    zip.terminate();
    throw error;
  }
}
