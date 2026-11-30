import assert from 'node:assert/strict';
import test from 'node:test';
import { pdfStream, readPdfStream } from './pdf-response';

test('hosted PDF response streams more than 4.5 MB with UTF-8 warnings', async () => {
  const pdf = new Uint8Array(5 * 1024 * 1024 + 11);
  pdf.set(new TextEncoder().encode('%PDF-1.7'));
  pdf[pdf.length - 1] = 241;
  const stream = pdfStream(pdf, { warnings: ['容量を確認してください。'], errors: [] });
  const expanded = await new Response(stream).arrayBuffer();
  const unpacked = readPdfStream(expanded);
  assert.deepEqual(unpacked.warnings, ['容量を確認してください。']);
  assert.deepEqual(unpacked.errors, []);
  assert.deepEqual(unpacked.bytes, pdf);
  assert.throws(() => readPdfStream(expanded.slice(0, -1)), /途中で切れました/u);
});
