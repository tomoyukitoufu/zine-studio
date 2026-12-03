import fontkit from '@pdf-lib/fontkit';
import { readFile } from 'node:fs/promises';
import { PDFDocument, concatTransformationMatrix, grayscale, popGraphicsState, pushGraphicsState, rgb,
  type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import { bottom, impose, pageSize, pt } from './geometry';
import { type Options } from './options';
import { luminance, normalizePhoto, preparePhoto } from './photo';
import { samplePages, samplePhotos } from './sample';
import { themes, type Slot, type Theme } from './templates';
import { wrapText } from './text';
import { pageLayout, slotText, type Project } from './project';
import { projectFont } from './project-font';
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

function diagnostics(page: PDFPage, offset: number, number: number, total: number, font: PDFFont, scale: number) {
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
    end: { x: pt(offset + 9 + 50 / scale), y: bottom(135, 0) }, thickness: .45, color: black });
  for (let i = 0; i <= 50; i += 5) {
    const x = pt(offset + 9 + i / scale);
    page.drawLine({ start: { x, y: bottom(135, 0) }, end: { x, y: bottom(i % 10 === 0 ? 132 : 133, 0) },
      thickness: .45, color: black });
  }
}

async function loadFont(pdf: PDFDocument, name: keyof typeof fontFiles, text?: string) {
  const font = text === undefined
    ? await readFile(`.fonts/print-${fontFiles[name]}`).catch(() => {
      throw new Error('フォントがありません。npm run fonts を実行してください。');
    })
    : await projectFont(fontFiles[name], text);
  return pdf.embedFont(font, { subset: false, customName: name === 'Noto Sans JP' ? 'ZNSANS+NotoSansJP-Regular' : 'ZSERIF+NotoSerifJP-Regular' });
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
  if (style === 'title' || style === 'subtitle' || style === 'heading') return theme.fonts.heading;
  return style === 'body' ? theme.fonts.body : theme.fonts.caption;
};

export type ProjectRender = {
  project: Project;
  readAsset: (id: string) => Promise<Buffer | undefined>;
  previewSides?: number[][];
  acceptWarnings?: boolean;
  showPageNumbers?: boolean;
};

const normalizeCopy = (value: string) => value.normalize('NFC').replace(/\t/gu, ' ');

export async function generatePdf(options: Options, upload?: Buffer, render?: ProjectRender) {
  const theme = themes.find(item => item.id === options.theme)!;
  const mono = options.mode === 'mono';
  const pdf = await PDFDocument.create();
  pdf.setTitle(render?.project.title.trim() || 'ZINE Studio — Print Test');
  if (render) {
    if (render.project.author.trim()) pdf.setAuthor(render.project.author.trim());
    pdf.setLanguage(render.project.language);
  }
  pdf.registerFontkit(fontkit);

  const sides = render?.previewSides ?? (options.format === 'digital'
    ? Array.from({ length: options.count }, (_, index) => [index + 1]) : impose(options.count));
  const mini = options.format === 'booklet-a5';
  const height = mini ? 148 : pageSize.height;
  const panelWidth = mini ? 105 : pageSize.width;
  const scale = Math.min(panelWidth / pageSize.width, height / pageSize.height);
  const selected = new Set(sides.flat());
  const showPageNumbers = render?.showPageNumbers ?? true;
  const sourcePages = render
    ? render.project.pages.map((page, index) => ({
      number: index + 1, layout: pageLayout(page), page,
    })).filter(page => selected.has(page.number))
    : samplePages(options.count);
  const copy = render ? render.project.pages.flatMap((page, index) =>
    selected.has(index + 1) ? pageLayout(page).slots.flatMap(slot =>
      slot.kind === 'text' && (showPageNumbers || slot.style !== 'pageNumber')
        ? [normalizeCopy(slotText(render.project, page, slot, index + 1))] : []) : []).join('\n') : undefined;

  const fonts = new Map<keyof typeof fontFiles, PDFFont>();
  for (const name of new Set(Object.values(theme.fonts))) fonts.set(name, await loadFont(pdf, name, copy));

  const photos = render ? undefined : await samplePhotos();
  const local = upload ? await normalizePhoto(upload) : undefined;
  let decoded: { id: string; photo: Awaited<ReturnType<typeof normalizePhoto>> } | undefined;
  const warnings = new Set<string>();
  const errors: string[] = [];
  const imageCache = new Map<string, { image: PDFImage; box: Awaited<ReturnType<typeof preparePhoto>> }>();
  const model = new Map<number, Draw[]>();
  for (const sourcePage of sourcePages) {
    const { number, layout } = sourcePage;
    const commands: Draw[] = [];
    model.set(number, commands);
    const text = (slot: Extract<Slot, { kind: 'text' }>) => render && 'page' in sourcePage
      ? normalizeCopy(slotText(render.project, sourcePage.page, slot, number))
      : slot.style === 'pageNumber' ? String(number) : 'labels' in sourcePage ? (sourcePage.labels[slot.id] ?? '') : '';
    for (const slot of layout.slots) {
      try {
        if (slot.kind === 'text') {
          if (!showPageNumbers && slot.style === 'pageNumber') continue;
          const value = text(slot);
          if (!value?.trim()) {
            if (slot.required) throw new Error('文章がありません。');
            continue;
          }
          const isHeading = slot.style === 'heading' || slot.style === 'title';
          const stored = 'page' in sourcePage ? sourcePage.page.content[slot.id] : undefined;
          const size = slot.style !== 'pageNumber' && stored?.kind === 'text' ? stored.size : undefined;
          const optionalSlot = layout.slots.find((candidate): candidate is Extract<Slot, { kind: 'text' }> =>
            candidate.kind === 'text' && candidate.reclaimBy === slot.id);
          const groupBottom = optionalSlot ? optionalSlot.y + optionalSlot.h : slot.y + slot.h;
          const box = optionalSlot && !text(optionalSlot).trim() ? { ...slot, h: groupBottom - slot.y } : slot;
          commands.push(textDraw(value, fonts.get(fontFor(theme, slot.style))!, size ?? theme.sizesPt[slot.style],
            theme.lineHeight, box, mono ? black : ink(isHeading ? theme.palette.accent : theme.palette.text, false),
            slot.style === 'pageNumber'));
          if (isHeading) {
            commands.push((page, offset) => {
              const rule = { x: slot.x, y: groupBottom - 1, w: 20, h: theme.decoration.ruleWidthMm };
              page.drawRectangle({ ...rect(offset, rule), color: ink(theme.palette.rule, mono) });
              if (theme.decoration.allowSolidDecorativeFill && !mono) {
                page.drawRectangle({ ...rect(offset, { ...rule, w: 5, h: .65 }),
                  color: ink(theme.palette.accent, false) });
              }
            });
          }
          continue;
        }
        const stored = 'page' in sourcePage ? sourcePage.page.content[slot.id] : undefined;
        const sourceIndex = slot.id === 'logo' ? 2 : (Number(slot.id.slice(-1)) + number - 2) % 3;
        const useLocal = !!local && number === 1 && slot.id === 'photo1';
        const asset = stored?.kind === 'image' ? stored.assetId : undefined;
        if (render && !asset) {
          if (slot.required) throw new Error('画像素材がありません。');
          continue;
        }
        const crop = stored?.kind === 'image' ? stored.crop : useLocal
          ? { fit: options.fit ?? theme.photo.defaultFit, focalX: options.focalX, focalY: options.focalY, zoom: options.zoom }
          : { fit: slot.fit, focalX: .5, focalY: .5, zoom: 1 };
        const brightness = options.brightness ?? theme.photo.brightness;
        const contrast = options.contrast ?? theme.photo.contrast;
        const key = JSON.stringify([asset ?? (useLocal ? 'local' : sourceIndex), slot.w, slot.h, crop]);
        let embedded = imageCache.get(key);
        if (!embedded) {
          let source = useLocal ? local : photos?.[sourceIndex];
          if (render && asset) {
            if (decoded?.id !== asset) {
              const original = await render.readAsset(asset);
              if (!original) throw new Error('選択した画像素材がありません。');
              decoded = { id: asset, photo: await normalizePhoto(original) };
            }
            source = decoded.photo;
          }
          if (!source) throw new Error('画像素材がありません。');
          const box = await preparePhoto(source, slot.w, slot.h, crop, mono, brightness, contrast, scale);
          embedded = { box, image: await pdf.embedJpg(box.bytes) };
          imageCache.set(key, embedded);
        }
        const { box, image } = embedded;
        if (box.ppi < 150) warnings.add(`${number}ページ ${slot.id}：低解像度（${Math.round(box.ppi)} ppi、推奨300 ppi）`);
        commands.push((page, offset) => page.drawImage(image,
          rect(offset, { x: slot.x + box.x, y: slot.y + box.y, w: box.w, h: box.h })));
      } catch (error) {
        const message = `${number}ページ ${slot.id}：${error instanceof Error ? error.message : String(error)}`;
        if (!render) throw new Error(message);
        errors.push(message);
        if (render.previewSides) commands.push((page, offset) => page.drawRectangle({
          ...rect(offset, slot), color: grayscale(.96), borderColor: grayscale(.75), borderWidth: .5,
        }));
      }
    }
  }

  if (render && !render.previewSides && (errors.length || (warnings.size && !render.acceptWarnings))) {
    return { bytes: new Uint8Array(), warnings: [...warnings], errors };
  }
  const background = mono ? white : ink(theme.palette.background, false);
  const inset = (panelWidth - pageSize.width * scale) / 2;
  for (const side of sides) {
    const page = pdf.addPage([pt(panelWidth * side.length), pt(height)]);
    side.forEach((number, column) => {
      page.drawRectangle({ x: pt(column * panelWidth), y: 0, width: pt(panelWidth), height: pt(height), color: background });
      if (mini) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(scale, 0, 0, scale,
        pt(column * panelWidth + inset), 0));
      const offset = mini ? 0 : column * panelWidth;
      model.get(number)!.forEach(draw => draw(page, offset));
      if (!render) diagnostics(page, offset, number, options.count, fonts.get('Noto Sans JP')!, scale);
      if (mini) page.pushOperators(popGraphicsState());
    });
  }
  const bytes = await pdf.save();
  if (bytes.length > 10_000_000) warnings.add('PDFが容量目標の10 MBを超えています。');
  return { bytes, warnings: [...warnings], errors };
}
