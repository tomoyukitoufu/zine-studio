import { hosted } from '../../../lib/hosted';
import { NextResponse } from 'next/server';
import { filename, optionsSchema } from '../../../lib/options';
import { generatePdf } from '../../../lib/pdf';

export const runtime = 'nodejs';
const maxBytes = 20_000_000;

export async function POST(request: Request) {
  if (hosted) return new Response(null, { status: 404 });
  const length = Number(request.headers.get('content-length'));
  if (length > maxBytes + 65_536) {
    return NextResponse.json({ error: '写真は20 MB以下にしてください。' }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: '入力を読み取れませんでした。' }, { status: 400 });
  }
  const options = optionsSchema.safeParse(Object.fromEntries(form));
  if (!options.success) {
    return NextResponse.json({ error: 'ページ数、PDF形式、テーマ、色または画像設定を確認してください。' }, { status: 400 });
  }
  const photo = form.get('photo');
  if (photo instanceof File && photo.size > maxBytes) {
    return NextResponse.json({ error: '写真は20 MB以下にしてください。' }, { status: 413 });
  }
  try {
    const source = photo instanceof File && photo.size ? Buffer.from(await photo.arrayBuffer()) : undefined;
    const { bytes, warnings } = await generatePdf(options.data, source);
    return new NextResponse(Buffer.from(bytes), { headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename(options.data)}"`,
      'Cache-Control': 'no-store',
      'X-Zine-Warnings': encodeURIComponent(JSON.stringify(warnings)),
    } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'PDFを生成できませんでした。' }, { status: 422 });
  }
}
