import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { POST } from '../app/api/project-pdf/route';
import { pt } from './geometry';
import { createProject, facingPages, projectSchema, type Project } from './project';

function document() {
  const project = createProject(8);
  project.title = '初夏の散歩 / An Early Summer Walk';
  project.author = '山田';
  const photo = { kind: 'image', assetId: 'asset-1',
    crop: { fit: 'cover', focalX: .8, focalY: .25, zoom: 1.25 } } as const;
  project.pages[0].content.photo1 = photo;
  project.pages[1].content.photo1 = photo;
  for (const page of project.pages.slice(2, -1)) {
    page.layoutId = 'essay';
    page.content.body = { kind: 'text', value: '海辺の静寂、午後の光。\nThe quiet shore, afternoon light.' };
  }
  return project;
}

const smallPhoto = sharp({
  create: { width: 100, height: 80, channels: 3, background: '#336699' },
}).png().toBuffer();

async function request(project: Project, format: 'digital' | 'booklet', view = 'export', acceptWarnings = false) {
  const form = new FormData();
  form.set('input', JSON.stringify({ project, format, view, page: 1, side: 0, acceptWarnings }));
  form.set('asset-1', new File([new Uint8Array(await smallPhoto)], 'photo.png', { type: 'image/png' }));
  const response = await POST(new Request('http://localhost/api/project-pdf', { method: 'POST', body: form }));
  return { status: response.status, ...await response.json() } as {
    status: number; pdf: string | null; warnings: string[]; errors: string[]; error?: string;
  };
}

test('project validates roles and keeps facing pages aligned at covers', () => {
  const project = document();
  assert.ok(projectSchema.safeParse(project).success);
  project.pages[0].layoutId = 'single';
  assert.equal(projectSchema.safeParse(project).success, false);
  assert.deepEqual(facingPages(1, 8), [1]);
  assert.deepEqual(facingPages(2, 8), [2, 3]);
  assert.deepEqual(facingPages(3, 8), [2, 3]);
  assert.deepEqual(facingPages(8, 8), [8]);
});

test('preview reports missing content and full export blocks it even after warning consent', async () => {
  const project = document();
  delete project.pages[0].content.photo1;
  project.pages[3].content.body = { kind: 'text', value: '文章'.repeat(800), size: 30 };
  const preview = await request(project, 'digital', 'single');
  assert.equal(preview.status, 200);
  assert.ok(preview.pdf);
  assert.match(preview.errors[0], /1ページ.*画像素材/);

  const exportResult = await request(project, 'digital', 'export', true);
  assert.equal(exportResult.status, 200);
  assert.equal(exportResult.pdf, null);
  assert.ok(exportResult.errors.some(error => /4ページ.*高さ/.test(error)));
});

test('an unsupported glyph is reported and blocks output', async () => {
  const project = document();
  project.title += ' 🧪';
  const blocked = await request(project, 'digital', 'export', true);
  assert.equal(blocked.pdf, null);
  assert.ok(blocked.errors.some(error => /フォントで表示できない文字/.test(error)));
});

test('warned PDF requires consent and exports the same processed photos in either format', async () => {
  const project = document();
  project.theme = 'vintage-film';
  project.mode = 'mono';
  project.brightness = .1;
  const warned = await request(project, 'booklet');
  assert.equal(warned.status, 200);
  assert.equal(warned.pdf, null);
  assert.ok(warned.warnings.some(warning => warning.includes('低解像度')));
  assert.deepEqual(warned.errors, []);

  const [digital, booklet, spread] = await Promise.all([
    request(project, 'digital', 'export', true),
    request(project, 'booklet', 'export', true),
    request(project, 'booklet', 'imposed'),
  ]);
  const pdfs = await Promise.all([digital, booklet, spread].map(result => {
    assert.deepEqual(result.errors, []);
    assert.ok(result.pdf);
    return PDFDocument.load(Buffer.from(result.pdf, 'base64'));
  }));
  assert.deepEqual(pdfs.map(pdf => pdf.getPageCount()), [8, 4, 1]);
  assert.deepEqual(pdfs.map(pdf => pdf.getPage(0).getWidth()), [pt(148.5), pt(297), pt(297)]);
  assert.equal(pdfs[0].getTitle(), project.title);
  assert.equal(pdfs[1].getAuthor(), project.author);
  const images = (pdf: PDFDocument) => pdf.context.enumerateIndirectObjects().flatMap(([, object]) => {
    if (object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype'))?.toString() === '/Image') {
      assert.equal(object.dict.get(PDFName.of('ColorSpace'))?.toString(), '/DeviceGray');
      return [Buffer.from(object.getContents())];
    }
    return [];
  });
  const normalImages = images(pdfs[0]);
  assert.equal(normalImages.length, 2);
  assert.deepEqual(images(pdfs[1]), normalImages);
  assert.deepEqual(images(pdfs[2]), [normalImages[0]]);
});

test('cover subtitle has an independent size in the preview and both PDF formats', async () => {
  const project = document();
  project.title = 'heibon film vol.1';
  const cover = project.pages[0];
  cover.content.subtitle = { kind: 'text', value: 'Shot on Canon EOS 5 + Kodak ULTRAMAX 400' };

  async function coverSizes(format: 'digital' | 'booklet', view = 'export') {
    const result = await request(project, format, view, true);
    assert.deepEqual(result.errors, []);
    assert.ok(result.pdf);
    const pdf = await PDFDocument.load(Buffer.from(result.pdf, 'base64'));
    const page = pdf.getPage(0);
    const contents = page.node.Contents();
    assert.ok(contents instanceof PDFArray);
    const operators = contents.asArray().map(ref => {
      const stream = pdf.context.lookup(ref);
      assert.ok(stream instanceof PDFRawStream);
      return Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii');
    }).join('\n');
    return Array.from(operators.matchAll(/\/(?:[^\s]+) (\d+(?:\.\d+)?) Tf/g), match => Number(match[1]));
  }

  assert.deepEqual(await coverSizes('digital', 'single'), [26, 12]);
  cover.content.title = { kind: 'text', value: project.title, size: 24 };
  cover.content.subtitle.size = 10;
  assert.deepEqual(await coverSizes('digital'), [24, 10]);
  assert.deepEqual(await coverSizes('booklet'), [24, 10]);

  delete cover.content.subtitle;
  delete cover.content.title;
  project.title = '夏の記録\nAn Early Summer Walk';
  assert.deepEqual(await coverSizes('digital', 'single'), [26, 26]);
});
