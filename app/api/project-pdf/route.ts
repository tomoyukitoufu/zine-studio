import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readBook } from '../../../lib/cloud-project';
import { impose } from '../../../lib/geometry';
import { hosted } from '../../../lib/hosted';
import { optionsSchema, pdfFormatSchema } from '../../../lib/options';
import { generatePdf, type ProjectRender } from '../../../lib/pdf';
import { pdfStream, pdfStreamType } from '../../../lib/pdf-response';
import { assetIds, facingPages, maxPhotoBytes, maxPhotos, projectSchema } from '../../../lib/project';

export const runtime = 'nodejs';
export const maxDuration = 60;

const inputSchema = z.object({
  project: projectSchema,
  format: pdfFormatSchema,
  view: z.enum(['export', 'single', 'spread', 'imposed']),
  page: z.number().int().min(1).max(24),
  side: z.number().int().min(0).max(11),
  acceptWarnings: z.boolean().default(false),
  showPageNumbers: z.boolean().default(true),
});
const cloudSchema = inputSchema.extend({ projectId: z.uuid(), revision: z.number().int().positive() });
const problem = (error: string, status: number) => NextResponse.json({ error }, { status });

async function cloudReader(request: Request, input: z.infer<typeof cloudSchema>) {
  const token = /^Bearer ([^\s]+)$/iu.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return problem('ログインし直してください。', 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return problem('Supabaseの接続設定がありません。', 503);

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return problem('ログインし直してください。', 401);
  const book = await readBook(client, input.projectId).catch(() => undefined);
  if (!book) return problem('冊子が見つかりません。', 404);
  if (book.revision !== input.revision) return problem('別のタブで冊子が更新されました。一覧から開き直してください。', 409);

  return async (id: string) => {
    const asset = book.assets.find(asset => asset.clientId === id);
    if (!asset) return undefined;
    if (asset.bytes > maxPhotoBytes) throw new Error('写真は1枚20 MB以下にしてください。');
    const { data, error } = await client.storage.from('zine-assets').download(asset.path);
    if (error || !data) throw new Error('保存した写真を取得できませんでした。');
    if (data.size > maxPhotoBytes) throw new Error('写真は1枚20 MB以下にしてください。');
    return Buffer.from(await data.arrayBuffer());
  };
}

export async function POST(request: Request) {
  const cloud = Boolean(request.headers.get('content-type')?.startsWith('application/json'));
  if (hosted && !cloud) return problem('保存済みの冊子を開いて書き出してください。', 401);

  let form: FormData | undefined;
  let raw: unknown;
  try {
    if (cloud) raw = await request.json();
    else {
      form = await request.formData();
      const input = form.get('input');
      if (typeof input !== 'string') return problem('冊子の設定がありません。', 400);
      raw = JSON.parse(input);
    }
  } catch {
    return problem('冊子の設定を読み取れませんでした。', 400);
  }

  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return problem('冊子の設定が無効です。ページ数や入力値を確認してください。', 400);
  const { project, format, view, page, side, acceptWarnings, showPageNumbers } = parsed.data;
  const options = optionsSchema.parse({ ...project, count: project.pages.length, format });
  if (page > options.count || side >= options.count / 2) return problem('プレビュー位置が範囲外です。', 400);
  const previewSides = view === 'export' ? undefined
    : [view === 'imposed' ? impose(options.count)[side] : view === 'spread'
      ? facingPages(page, options.count) : [page]];
  const all = project.pages.map((_, index) => index + 1);
  if (assetIds(project, all).size > maxPhotos) return problem('写真は1冊50枚まで登録できます。', 413);

  try {
    let readAsset: ProjectRender['readAsset'];
    if (cloud) {
      const cloudInput = cloudSchema.safeParse(raw);
      if (!cloudInput.success) return problem('冊子IDまたは保存版が無効です。', 400);
      const reader = await cloudReader(request, cloudInput.data);
      if (reader instanceof Response) return reader;
      readAsset = reader;
    } else {
      const photos = new Map<string, File>();
      for (const id of assetIds(project, previewSides?.flat() ?? all)) {
        const file = form?.get(id);
        if (file instanceof File) {
          if (file.size > maxPhotoBytes) return problem('写真は1枚20 MB以下にしてください。', 413);
          photos.set(id, file);
        }
      }
      readAsset = async id => {
        const photo = photos.get(id);
        return photo ? Buffer.from(await photo.arrayBuffer()) : undefined;
      };
    }

    const { bytes, warnings, errors } = await generatePdf(options, undefined, {
      project, previewSides, acceptWarnings, showPageNumbers, readAsset,
    });
    const canExport = bytes.length && (view !== 'export' || !warnings.length || acceptWarnings);
    if (cloud) {
      return new Response(pdfStream(canExport ? bytes : new Uint8Array(), { warnings, errors }), {
        headers: { 'Content-Type': pdfStreamType, 'Cache-Control': 'no-store' },
      });
    }
    return NextResponse.json({
      pdf: canExport ? Buffer.from(bytes).toString('base64') : null, warnings, errors,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return problem(error instanceof Error ? error.message : 'PDFを生成できませんでした。', 422);
  }
}
