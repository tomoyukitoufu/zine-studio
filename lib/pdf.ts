import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import { PDFDocument, grayscale, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { bottom, impose, pageSize, pt } from './geometry';
import { type Options } from './options';
import { luminance, normalizePhoto, preparePhoto } from './photo';
import { samplePages, samplePhotos } from './sample';
import { themes, type Theme } from './templates';
import { wrapText } from './text';
import { markers } from '../sample-assets/print-test.json';

const drift = .001;
const fontFiles = { 'Noto Sans JP': 'sans.ttf', 'Noto Serif JP': 'serif.ttf' };
const black = grayscale(0);
const white = grayscale(1);
const ink = (hex: string, mono: boolean) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return mono ? grayscale(luminance(r, g, b)) : rgb(r, g, b);
};

type Rect = { x: number; y: number; w: number; h: number };
type Draw = (page: PDFPage, offset: number) => void;

function rect(offset: number, box: Rect) {
  return { x: pt(offset + box.x), y: bottom(box.y, box.h), width: pt(box.w), height: pt(box.h) };
}

function diagnostics(page: PDFPage, offset: number, number: number, total: number, font: PDFFont) {
  const badge = (label: string, x: number, y: number) => {
    const width = font.widthOfTextAtSize(label, 7) / pt(1) + 3;
    page.drawRectangle({ ...rect(offset, { x, y, w: width, h: 5 }), color: white });
    page.drawText(label, { x: pt(offset + x + 1.5), y: bottom(y, 3.6), size: 7, font, color: black });
  };
  // The print test has page IDs on covers; normal page numbers are body-only.
  badge(`${markers.top}  ${String(number).padStart(2, '0')}/${total}`, 109, 7);
  badge(markers.bottom, 7, 198);
  if (number !== 5) return;
  badge(markers.grays, 8, 88);
  for (let i = 0; i <= 10; i++) {
    const x = 9 + i * 11;
    page.drawRectangle({ ...rect(offset, { x, y: 96, w: 11, h: 12 }),
      color: grayscale(i / 10), borderColor: grayscale(.55), borderWidth: .25 });
    badge(String(i * 10), x, 109);
  }
  badge(markers.ruler, 8, 126);
  page.drawLine({ start: { x: pt(offset + 9), y: bottom(135, 0) },
    end: { x: pt(offset + 59), y: bottom(135, 0) }, thickness: .45, color: black });
  for (let i = 0; i <= 50; i += 5) {
    const x = pt(offset + 9 + i);
    page.drawLine({ start: { x, y: bottom(135, 0) }, end: { x, y: bottom(i % 10 === 0 ? 132 : 133, 0) },
      thickness: .45, color: black });
  }
}

async function loadFont(pdf: PDFDocument, name: keyof typeof fontFiles) {
  return pdf.embedFont(await readFile(`.fonts/print-${fontFiles[name]}`).catch(() => {
    throw new Error('フォントがありません。npm run fonts を実行してください。');
  }), { subset: false, customName: name === 'Noto Sans JP' ? 'ZNSANS+NotoSansJP-Regular' : 'ZSERIF+NotoSerifJP-Regular' });
}

export function textDraw(value: string, font: PDFFont, size: number, lineHeight: number,
  box: Rect, color: ReturnType<typeof ink>, center = false): Draw {
  const lines = wrapText(value, font, size, pt(box.w));
  const fullHeight = font.heightAtSize(size);
  const ascent = font.heightAtSize(size, { descender: false });
  if (fullHeight + (lines.length - 1) * size * lineHeight > pt(box.h) + drift) {
    throw new Error('文章が枠の高さを超えています。');
  }
  return (page, offset) => lines.forEach((line, index) => {
    const inset = center ? (pt(box.w) - font.widthOfTextAtSize(line, size)) / 2 : 0;
    page.drawText(line, { x: pt(offset + box.x) + inset,
      y: bottom(box.y, 0) - ascent - index * size * lineHeight, size, font, color });
  });
}

const fontFor = (theme: Theme, style: keyof Theme['sizesPt']) => {
  if (style === 'title' || style === 'heading') return theme.fonts.heading;
  return style === 'body' ? theme.fonts.body : theme.fonts.caption;
};

export async function generatePdf(options: Options, upload?: Buffer) {
  const theme = themes.find(item => item.id === options.theme)!;
  const mono = options.mode === 'mono';
  const pdf = await PDFDocument.create();
  pdf.setTitle('ZINE Studio — Print Test');
  pdf.registerFontkit(fontkit);
  const fonts = new Map<keyof typeof fontFiles, PDFFont>();
  for (const name of new Set([...Object.values(theme.fonts), 'Noto Sans JP' as const])) {
    fonts.set(name, await loadFont(pdf, name));
  }
  const photos = await samplePhotos();
  const local = upload ? await normalizePhoto(upload) : undefined;
  const warnings = new Set<string>();
  const imageCache = new Map<string, { image: PDFImage; box: Awaited<ReturnType<typeof preparePhoto>> }>();
  const model: Draw[][] = [];
  for (const { number, layout, labels } of samplePages(options.count)) {
    const commands: Draw[] = [];
    model.push(commands);
    for (const slot of layout.slots) {
      try {
        if (slot.kind === 'text') {
          const value = slot.style === 'pageNumber' ? String(number) : labels[slot.id];
          if (!value) {
            if (slot.required) throw new Error('文章がありません。');
            continue;
          }
          const isHeading = slot.style === 'heading' || slot.style === 'title';
          commands.push(textDraw(value, fonts.get(fontFor(theme, slot.style))!, theme.sizesPt[slot.style],
            theme.lineHeight, slot, mono ? black : ink(isHeading ? theme.palette.accent : theme.palette.text, false),
            slot.style === 'pageNumber'));
          if (isHeading) {
            commands.push((page, offset) => {
              const rule = { x: slot.x, y: slot.y + slot.h - 1, w: 20, h: theme.decoration.ruleWidthMm };
              page.drawRectangle({ ...rect(offset, rule), color: ink(theme.palette.rule, mono) });
              if (theme.decoration.allowSolidDecorativeFill && !mono) {
                page.drawRectangle({ ...rect(offset, { ...rule, w: 5, h: .65 }),
                  color: ink(theme.palette.accent, false) });
              }
            });
          }
          continue;
        }
        const sourceIndex = slot.id === 'logo' ? 2 : (Number(slot.id.slice(-1)) - 1 + number - 1) % photos.length;
        const useLocal = !!local && number === 1 && slot.id === 'photo1';
        const source = useLocal ? local! : photos[sourceIndex];
        if (!source) {
          if (slot.required) throw new Error('画像素材がありません。');
          continue;
        }
        const crop = useLocal ? { fit: options.fit ?? theme.photo.defaultFit,
          focalX: options.focalX, focalY: options.focalY, zoom: options.zoom }
          : { fit: slot.fit, focalX: .5, focalY: .5, zoom: 1 };
        const brightness = options.brightness ?? theme.photo.brightness;
        const contrast = options.contrast ?? theme.photo.contrast;
        const key = JSON.stringify([useLocal ? 'local' : sourceIndex, slot.w, slot.h, crop]);
        let embedded = imageCache.get(key);
        if (!embedded) {
          const box = await preparePhoto(source, slot.w, slot.h, crop, mono, brightness, contrast);
          embedded = { box, image: await pdf.embedJpg(box.bytes) };
          imageCache.set(key, embedded);
        }
        const { box, image } = embedded;
        if (box.ppi < 150) warnings.add(`${number}ページ ${slot.id}：低解像度（${Math.round(box.ppi)} ppi、推奨300 ppi）`);
        commands.push((page, offset) => page.drawImage(image,
          rect(offset, { x: slot.x + box.x, y: slot.y + box.y, w: box.w, h: box.h })));
      } catch (error) {
        throw new Error(`${number}ページ ${slot.id}：${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  const booklet = options.format === 'booklet';
  const sides = booklet ? impose(options.count) : model.map((_, index) => [index + 1]);
  for (const side of sides) {
    const page = pdf.addPage([pt(pageSize.width * side.length), pt(pageSize.height)]);
    side.forEach((number, column) => {
      const offset = column * pageSize.width;
      page.drawRectangle({ ...rect(offset, { x: 0, y: 0, w: pageSize.width, h: pageSize.height }),
        color: mono ? white : ink(theme.palette.background, false) });
      model[number - 1].forEach(draw => draw(page, offset));
      diagnostics(page, offset, number, options.count, fonts.get('Noto Sans JP')!);
    });
  }
  const bytes = await pdf.save();
  if (bytes.length > 10_000_000) warnings.add('PDFが容量目標の10 MBを超えています。');
  return { bytes, warnings: [...warnings] };
}
