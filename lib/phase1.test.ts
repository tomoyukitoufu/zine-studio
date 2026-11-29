import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, grayscale, PDFDict, PDFName, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { bottom, impose, pageCounts, pageSize, photoPlacement, pt } from './geometry';
import { optionsSchema } from './options';
import { generatePdf, textDraw } from './pdf';
import { luminance, normalizePhoto, preparePhoto } from './photo';
import { catalog, layoutSchema, themes, themeSchema } from './templates';
import { wrapText } from './text';

test('4 themes and 9 layouts have valid colors, unique IDs, safe bounds and no overlap', () => {
  assert.equal(themes.length, 4);
  assert.equal(catalog.layouts.length, 9);
  assert.equal(themes.find(theme => theme.id === 'mono-simple')?.defaultPrintMode, 'mono');
  assert.equal(themeSchema.safeParse({ ...themes[0], palette: { ...themes[0].palette, text: 'red' } }).success, false);
  const invalid = structuredClone(catalog);
  invalid.layouts[0].slots[0].x = 6;
  assert.equal(layoutSchema.safeParse(invalid).success, false);
  const overlap = structuredClone(catalog);
  overlap.layouts[0].slots[1].y = 9;
  assert.equal(layoutSchema.safeParse(overlap).success, false);
});

test('all signatures have ordered fronts and backs and one of each logical page', () => {
  assert.deepEqual(impose(8), [[8, 1], [2, 7], [6, 3], [4, 5]]);
  assert.deepEqual(impose(12), [[12, 1], [2, 11], [10, 3], [4, 9], [8, 5], [6, 7]]);
  for (const count of pageCounts) {
    const sides = impose(count);
    assert.equal(sides.length, count / 2);
    for (const [index, [left, right]] of sides.entries()) {
      assert.equal(left + right, count + 1);
      assert.equal(index % 2 ? left : right, index + 1);
    }
    assert.deepEqual(sides.flat().sort((a, b) => a - b), Array.from({ length: count }, (_, i) => i + 1));
  }
  assert.equal(optionsSchema.safeParse({ count: 10 }).success, false);
  assert.equal(optionsSchema.parse({ theme: 'minimal' }).mode, 'color');
  assert.equal(optionsSchema.parse({ theme: 'mono-simple' }).mode, 'mono');
});

test('mm transform and cover/contain placement respect fit, pan and zoom', () => {
  assert.equal(pt(25.4), 72);
  assert.equal(bottom(0, 210), 0);
  const crop = { fit: 'cover', focalX: 1, focalY: .5, zoom: 1 } as const;
  const cover = photoPlacement(1200, 600, 100, 100, crop);
  assert.deepEqual(cover, { left: 600, top: 0, width: 600, height: 600, x: 0, y: 0, w: 100, h: 100, ppi: 152.4 });
  const zoom = photoPlacement(1200, 600, 100, 100, { ...crop, zoom: 2 });
  assert.equal(zoom.ppi, cover.ppi / 2);
  assert.equal(zoom.left, 900);
  const contain = photoPlacement(1200, 600, 100, 100, { ...crop, fit: 'contain' });
  assert.equal(contain.y, 25);
  assert.equal(contain.h, 50);
});

test('photo handling applies EXIF rotation, white flattening and neutral JPEG conversion', async () => {
  const jpeg = await sharp({ create: { width: 12, height: 8, channels: 3, background: '#ff0000' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const original = Buffer.from(jpeg);
  const rotated = await normalizePhoto(jpeg);
  assert.equal(rotated.info.width, 8);
  assert.equal(rotated.info.height, 12);
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: '#ff000000' } }).png().toBuffer();
  assert.deepEqual((await normalizePhoto(png)).data, Buffer.alloc(12, 255));
  const pixels = Buffer.from(rotated.data);
  const mono = await preparePhoto(rotated, 20, 30, { fit: 'contain', focalX: .5, focalY: .5, zoom: 1 }, true, 0, 1);
  const result = await sharp(mono.bytes).raw().toBuffer();
  for (let i = 0; i < result.length; i += 3) {
    assert.equal(result[i], result[i + 1]);
    assert.equal(result[i + 1], result[i + 2]);
    assert.ok(Math.abs(result[i] - luminance(1, 0, 0) * 255) < 3);
  }
  assert.equal((await sharp(mono.bytes).metadata()).channels, 1);
  assert.deepEqual(rotated.data, pixels);
  assert.deepEqual(jpeg, original);
});

test('mixed text wraps by glyph width, applies kinsoku and reports missing or overflowing text', async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile('.fonts/print-sans.ttf'));
  const value = '東京の街を歩く。光と影を記録する。 A walk through Tokyo.';
  const lines = wrapText(value, font, 10, 65);
  assert.ok(lines.length > 1);
  for (const line of lines) {
    assert.ok(font.widthOfTextAtSize(line, 10) <= 65);
    assert.doesNotMatch(line, /^[。、]/u);
  }
  assert.throws(() => wrapText('🧪', font, 10, 65), /表示できない/);
  assert.throws(() => textDraw(value, font, 10, 1.45, { x: 9, y: 9, w: 30, h: 3 },
    grayscale(0)), /高さを超えています/);
});

test('exports all themes in mono and both PDF sizes with embedded fonts and neutral image objects', async () => {
  const photo = await sharp({ create: { width: 10, height: 12, channels: 3, background: '#f00' } }).webp().toBuffer();
  for (const theme of themes) {
    const options = optionsSchema.parse({ theme: theme.id, count: 8, format: 'booklet', mode: 'mono' });
    const { bytes, warnings } = await generatePdf(options, photo);
    assert.ok(warnings.some(warning => warning.includes('低解像度')));
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(), 4);
    assert.equal(pdf.getPage(0).getWidth(), pt(2 * pageSize.width));
    assert.equal(pdf.getPage(0).getHeight(), pt(pageSize.height));
    const objects = pdf.context.enumerateIndirectObjects().map(([, object]) => object);
    const streams = objects.filter(object => object instanceof PDFRawStream);
    const images = streams.filter(object => object.dict.get(PDFName.of('Subtype'))?.toString() === '/Image');
    assert.ok(images.length > 0);
    assert.ok(images.every(image => image.dict.get(PDFName.of('ColorSpace'))?.toString() === '/DeviceGray'));
    assert.ok(objects.some(object => object instanceof PDFDict && object.has(PDFName.of('FontFile2'))));
  }

  const digital = await generatePdf(optionsSchema.parse({ theme: 'vintage-film', count: 12, format: 'digital', mode: 'color' }));
  const pdf = await PDFDocument.load(digital.bytes);
  assert.equal(pdf.getPageCount(), 12);
  assert.equal(pdf.getPage(0).getWidth(), pt(pageSize.width));
  assert.equal(pdf.getPage(0).getHeight(), pt(pageSize.height));
});

test('each supported page count renders all booklet faces', async () => {
  for (const count of pageCounts) {
    const { bytes } = await generatePdf(optionsSchema.parse({ count }));
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(), count / 2);
    assert.ok(pdf.getPages().every(page => page.getWidth() === pt(297) && page.getHeight() === pt(210)));
  }
});

test('prototype API returns a downloadable PDF or actionable validation errors', async () => {
  const { POST } = await import('../app/api/pdf/route');
  const request = (form: FormData) => new Request('http://localhost/api/pdf', { method: 'POST', body: form });
  const form = new FormData();
  form.set('count', '20');
  const response = await POST(request(form));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('content-disposition') ?? '', /20p-booklet-mono\.pdf/);
  assert.equal((await PDFDocument.load(await response.arrayBuffer())).getPageCount(), 10);

  form.set('count', '10');
  assert.equal((await POST(request(form))).status, 400);
  form.set('count', '8');
  form.set('photo', new File(['invalid'], 'bad.jpg', { type: 'image/jpeg' }));
  const invalidPhoto = await POST(request(form));
  assert.equal(invalidPhoto.status, 422);
  assert.equal(typeof (await invalidPhoto.json()).error, 'string');
});
