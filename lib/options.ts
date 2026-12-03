import { z } from 'zod';
import { pageCounts } from './geometry';
import { modeSchema, themeIdSchema, themes } from './templates';

const fraction = z.coerce.number().min(0).max(1);
export const pdfFormatSchema = z.enum(['digital', 'booklet', 'booklet-a5']);
export type PdfFormat = z.infer<typeof pdfFormatSchema>;

export const optionsSchema = z.object({
  theme: themeIdSchema.default('mono-simple'),
  count: z.coerce.number().refine(value => pageCounts.some(count => count === value)).transform(value => value as typeof pageCounts[number]).default(8),
  mode: modeSchema.optional(),
  format: pdfFormatSchema.default('booklet'),
  fit: z.enum(['cover', 'contain']).optional(),
  focalX: fraction.default(.5), focalY: fraction.default(.5),
  zoom: z.coerce.number().min(1).max(3).default(1),
  brightness: z.coerce.number().min(-1).max(1).optional(),
  contrast: z.coerce.number().min(0).max(2).optional(),
}).transform(({ mode, ...options }) => ({
  ...options, mode: mode ?? themes.find(theme => theme.id === options.theme)!.defaultPrintMode,
}));
export type Options = z.infer<typeof optionsSchema>;
export const filename = (options: Options) =>
  `zine-print-test-${options.count}p-${options.format}-${options.mode}.pdf`;
