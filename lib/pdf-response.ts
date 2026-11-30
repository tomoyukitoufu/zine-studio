export const pdfStreamType = 'application/octet-stream';
const chunkSize = 128 * 1024;

export function pdfStream(pdf: Uint8Array, metadata: { warnings: string[]; errors: string[] }) {
  const json = new TextEncoder().encode(JSON.stringify({ ...metadata, length: pdf.byteLength }));
  const header = new Uint8Array(4 + json.byteLength);
  new DataView(header.buffer).setUint32(0, json.byteLength);
  header.set(json, 4);
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(header); },
    pull(controller) {
      if (offset >= pdf.byteLength) return controller.close();
      controller.enqueue(pdf.subarray(offset, offset + chunkSize));
      offset += chunkSize;
    },
  });
}

export function readPdfStream(frame: ArrayBuffer) {
  if (frame.byteLength < 4) throw new Error('PDFの応答を読み取れませんでした。');
  const position = 4 + new DataView(frame).getUint32(0);
  if (position > frame.byteLength) throw new Error('PDFの応答が途中で切れました。');
  const metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(frame, 4, position - 4))) as {
    warnings: string[]; errors: string[]; length: number;
  };
  if (frame.byteLength - position !== metadata.length) throw new Error('PDFの応答が途中で切れました。');
  return { warnings: metadata.warnings, errors: metadata.errors, bytes: new Uint8Array(frame, position) };
}
