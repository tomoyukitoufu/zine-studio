import { z } from 'zod';
import { pageCounts, type PageCount } from './geometry';
import type { PdfFormat } from './options';
import { catalog, modeSchema, themeIdSchema, type Slot } from './templates';

export const maxPhotos = 50;
export const maxPhotoBytes = 20_000_000;
export const maxText = 4000;
const assetId = z.string().regex(/^asset-\d{1,6}$/);
export const cropSchema = z.object({
  fit: z.enum(['cover', 'contain']),
  focalX: z.number().min(0).max(1),
  focalY: z.number().min(0).max(1),
  zoom: z.number().min(1).max(3),
});
const contentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), value: z.string().max(maxText), size: z.number().min(7).max(30).optional() }),
  z.object({ kind: z.literal('image'), assetId, crop: cropSchema }),
]);

export const projectSchema = z.object({
  title: z.string().max(180),
  author: z.string().max(120),
  issue: z.string().max(120),
  publishedOn: z.union([z.iso.date(), z.literal('')]),
  language: z.enum(['ja', 'en']),
  theme: themeIdSchema,
  mode: modeSchema,
  brightness: z.number().min(-.5).max(.5),
  contrast: z.number().min(.5).max(1.5),
  pages: z.array(z.object({
    id: z.string().min(1).max(40),
    layoutId: z.string().min(1).max(40),
    content: z.record(z.string().max(40), contentSchema),
  })).min(8).max(24),
}).superRefine(({ pages }, ctx) => {
  if (!pageCounts.some(count => count === pages.length) || new Set(pages.map(page => page.id)).size !== pages.length) {
    ctx.addIssue({ code: 'custom', path: ['pages'], message: 'ページ数またはページIDが無効です。' });
  }
  pages.forEach((page, index) => {
    const expected = index === 0 ? 'cover' : index === pages.length - 1 ? 'back' : 'body';
    const layout = catalog.layouts.find(layout => layout.id === page.layoutId && layout.role === expected);
    if (!layout) {
      ctx.addIssue({ code: 'custom', path: ['pages', index, 'layoutId'], message: 'ページのレイアウトが無効です。' });
      return;
    }
    for (const slot of layout.slots) {
      const content = page.content[slot.id];
      if (content && content.kind !== slot.kind) {
        ctx.addIssue({ code: 'custom', path: ['pages', index, 'content', slot.id], message: '素材の種類が枠と一致しません。' });
      }
    }
  });
});

export type Project = z.infer<typeof projectSchema>;
export type ProjectPage = Project['pages'][number];
export type SlotContent = z.infer<typeof contentSchema>;

export function createPage(id: string, layoutId: string): ProjectPage {
  return { id, layoutId, content: {} };
}

export function createProject(count: PageCount = 12): Project {
  return {
    title: '', author: '', issue: '', publishedOn: '', language: 'ja',
    theme: 'minimal', mode: 'color', brightness: 0, contrast: 1,
    pages: Array.from({ length: count }, (_, index) => createPage(
      `page-${index + 1}`, index === 0 ? 'cover' : index === count - 1 ? 'back' : 'single',
    )),
  };
}

export function pageLayout(page: ProjectPage) {
  const layout = catalog.layouts.find(layout => layout.id === page.layoutId);
  if (!layout) throw new Error('レイアウトが見つかりません。');
  return layout;
}

export function slotText(project: Project, page: ProjectPage, slot: Extract<Slot, { kind: 'text' }>, number: number) {
  if (slot.style === 'pageNumber') return String(number);
  if (page.layoutId === 'cover' && slot.id === 'title') return project.title;
  if (page.layoutId === 'cover' && slot.id === 'issue') return project.issue;
  const stored = page.content[slot.id];
  return stored?.kind === 'text' ? stored.value : '';
}

export function assetIds(project: Project, numbers: readonly number[]) {
  const ids = new Set<string>();
  for (const number of numbers) {
    const page = project.pages[number - 1];
    for (const slot of pageLayout(page).slots) {
      const content = page.content[slot.id];
      if (slot.kind === 'image' && content?.kind === 'image') ids.add(content.assetId);
    }
  }
  return ids;
}

export function facingPages(number: number, count: number) {
  if (number === 1 || number === count) return [number];
  const left = number - number % 2;
  return [left, left + 1];
}

export type ExportFormat = PdfFormat | 'story' | 'web';

export function documentFilename(project: Project, format: ExportFormat) {
  const slug = project.title.normalize('NFKC').toLowerCase().match(/[\p{Letter}\p{Number}]+/gu)?.join('-').slice(0, 45) || 'local';
  const extension = format === 'story' ? 'png' : format === 'web' ? 'html' : 'pdf';
  return `zine-${slug}-${project.pages.length}p-${format}-${project.mode}.${extension}`;
}
