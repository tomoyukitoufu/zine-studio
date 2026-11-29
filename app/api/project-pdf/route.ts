import { NextResponse } from 'next/server';
import { z } from 'zod';
import { impose } from '../../../lib/geometry';
import { optionsSchema } from '../../../lib/options';
import { generatePdf } from '../../../lib/pdf';
import { assetIds, facingPages, maxPhotoBytes, maxPhotos, projectSchema } from '../../../lib/project';

export const runtime = 'nodejs';

const inputSchema = z.object({
  project: projectSchema,
  format: z.enum(['digital', 'booklet']),
  view: z.enum(['export', 'single', 'spread', 'imposed']),
  page: z.number().int().min(1).max(24),
  side: z.number().int().min(0).max(11),
  acceptWarnings: z.boolean().default(false),
});

const problem = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  let form: FormData;
  let raw: unknown;
  try {
    form = await request.formData();
    const input = form.get('input');
    if (typeof input !== 'string') return problem('冊子の設定がありません。', 400);
    raw = JSON.parse(input);
  } catch {
    return problem('冊子の設定を読み取れませんでした。', 400);
  }

  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return problem('冊子の設定が無効です。ページ数や入力値を確認してください。', 400);
  const { project, format, view, page, side, acceptWarnings } = parsed.data;
  const options = optionsSchema.parse({ ...project, count: project.pages.length, format });
  if (page > options.count || side >= options.count / 2) return problem('プレビュー位置が範囲外です。', 400);
  const previewSides = view === 'export' ? undefined
    : [view === 'imposed' ? impose(options.count)[side] : view === 'spread'
      ? facingPages(page, options.count) : [page]];
  const numbers = previewSides?.flat() ?? project.pages.map((_, index) => index + 1);
  const used = assetIds(project, project.pages.map((_, index) => index + 1));
  if (used.size > maxPhotos) return problem('写真は1冊50枚まで登録できます。', 413);
  const photos = new Map<string, File>();
  for (const id of assetIds(project, numbers)) {
    const file = form.get(id);
    if (file instanceof File) {
      if (file.size > maxPhotoBytes) return problem('写真は1枚20 MB以下にしてください。', 413);
      photos.set(id, file);
    }
  }

  try {
    const { bytes, warnings, errors } = await generatePdf(options, undefined, {
      project, previewSides, acceptWarnings, readAsset: async id => {
        const photo = photos.get(id);
        return photo ? Buffer.from(await photo.arrayBuffer()) : undefined;
      },
    });
    return NextResponse.json({
      pdf: bytes.length && (view !== 'export' || !warnings.length || acceptWarnings)
        ? Buffer.from(bytes).toString('base64') : null,
      warnings, errors,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return problem(error instanceof Error ? error.message : 'PDFを生成できませんでした。', 422);
  }
}
