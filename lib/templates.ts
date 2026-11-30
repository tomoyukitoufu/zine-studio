import { z } from 'zod';
import minimal from '../templates/minimal.json';
import vintage from '../templates/vintage-film.json';
import magazine from '../templates/magazine.json';
import mono from '../templates/mono-simple.json';
import layouts from '../templates/page-layouts.json';

export const modeSchema = z.enum(['color', 'mono']);
export const themeIdSchema = z.enum(['minimal', 'vintage-film', 'magazine', 'mono-simple']);
const font = z.enum(['Noto Sans JP', 'Noto Serif JP']);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const size = z.number().positive();
const fit = z.enum(['cover', 'contain']);
const style = z.enum(['title', 'subtitle', 'heading', 'body', 'caption', 'pageNumber']);
export const themeSchema = z.object({
  id: themeIdSchema, name: z.string().min(1), version: z.literal(1),
  defaultPrintMode: modeSchema,
  palette: z.object({ background: color, text: color, accent: color, rule: color }),
  fonts: z.object({ heading: font, body: font, caption: font }),
  sizesPt: z.record(style, size),
  lineHeight: z.number().min(1),
  safeMarginMm: z.literal(7),
  photo: z.object({ defaultFit: fit, brightness: z.number().min(-1).max(1), contrast: z.number().min(0).max(2) }),
  decoration: z.object({ ruleWidthMm: size, allowSolidDecorativeFill: z.boolean() }),
});
const rect = z.object({
  id: z.string().min(1), x: z.number(), y: z.number(), w: size, h: size, required: z.boolean(),
});
const slot = z.discriminatedUnion('kind', [
  rect.extend({ kind: z.literal('image'), fit }),
  rect.extend({ kind: z.literal('text'), style, reclaimBy: z.string().min(1).optional() }),
]);
const overlaps = (a: z.infer<typeof rect>, b: z.infer<typeof rect>) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const layoutSchema = z.object({
  version: z.literal(1), unit: z.literal('mm'), origin: z.literal('top-left'),
  page: z.object({ width: z.literal(148.5), height: z.literal(210), safeMargin: z.literal(7) }),
  layouts: z.array(z.object({
    id: z.string().min(1), name: z.string().min(1), role: z.enum(['cover', 'body', 'back']),
    slots: z.array(slot).min(1),
  })).length(9),
}).refine(({ page, layouts }) => {
  const margin = page.safeMargin;
  return new Set(layouts.map(({ id }) => id)).size === 9
    && layouts.filter(({ role }) => role === 'cover').length === 1
    && layouts.filter(({ role }) => role === 'back').length === 1
    && layouts.every(({ slots }) => new Set(slots.map(({ id }) => id)).size === slots.length
      && slots.every((a, index) => a.x >= margin && a.y >= margin
        && a.x + a.w <= page.width - margin && a.y + a.h <= page.height - margin
        && !slots.slice(index + 1).some(b => overlaps(a, b)))
      && slots.every(a => {
        if (a.kind !== 'text' || !a.reclaimBy) return true;
        const target = slots.find(b => b.id === a.reclaimBy);
        if (a.required || target?.kind !== 'text' || target.reclaimBy || a.x !== target.x
          || a.w !== target.w || a.y < target.y + target.h) return false;
        const expanded = { ...target, h: a.y + a.h - target.y };
        return !slots.some(b => b !== a && b !== target && overlaps(expanded, b));
      }));
}, 'レイアウトに重複、重なり、または安全域外の枠があります。');

export const themes = [minimal, vintage, magazine, mono].map(theme => themeSchema.parse(theme));
if (new Set(themes.map(theme => theme.id)).size !== themeIdSchema.options.length) {
  throw new Error('テーマIDが重複しています。');
}
export const catalog = layoutSchema.parse(layouts);
export type Theme = z.infer<typeof themeSchema>;
export type Slot = z.infer<typeof slot>;
export type PrintMode = z.infer<typeof modeSchema>;
