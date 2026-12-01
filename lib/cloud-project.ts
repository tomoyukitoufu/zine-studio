import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { maxPhotoBytes, projectSchema, type Project } from './project';

const bucket = 'zine-assets';
const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const mimeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const savedAssetSchema = z.object({
  id: z.uuid(), clientId: z.string().regex(/^asset-\d{1,6}$/), name: z.string(), path: z.string(),
  mime: mimeSchema, width: z.number().int().positive(), height: z.number().int().positive(),
  bytes: z.number().int().positive(),
});
const bookSchema = z.object({
  id: z.uuid(), revision: z.number().int().positive(), project: projectSchema, assets: z.array(savedAssetSchema),
});

export type SavedAsset = z.infer<typeof savedAssetSchema>;
export type SavedBook = z.infer<typeof bookSchema>;
export type UploadPhoto = { id: string; file?: File; width: number; height: number };
export type LibraryItem = {
  id: string; title: string; page_count: number; updated_at: string;
  revision: number; deleting: boolean; cover_path: string | null; coverUrl?: string;
};

function fail(error: { message: string; code?: string }, fallback: string): never {
  if (error.message.includes('ZINE_REVISION_CONFLICT') || error.code === '40001') {
    throw new Error('別のタブで保存または削除されました。内容を確認してから、一覧で冊子を開き直してください。');
  }
  if (error.message.includes('ZINE_NOT_FOUND')) throw new Error('冊子が見つかりません。');
  if (error.message.includes('ZINE_MISSING_ASSET')) throw new Error('クラウドに写真が見つかりません。写真を追加し直してください。');
  if (error.message.includes('ZINE_INVALID_')) throw new Error('保存できない項目があります。冊子の設定と写真を確認してください。');
  throw new Error(fallback, { cause: error });
}

function libraryReadError(code: string | undefined) {
  switch (code) {
    case 'PGRST205':
    case 'PGRST204':
    case '42P01':
    case '42703':
      return `冊子一覧の設定がSupabaseに見つかりません。Vercelの接続先とPhase 3のSQL適用先を確認してください（${code}）。`;
    case '42501':
    case 'PGRST106':
      return `ログイン中のアカウントで冊子一覧を読み取れません。SupabaseのData APIとPhase 3の読み取り権限を確認してください（${code}）。`;
    case 'PGRST301':
    case 'PGRST302':
    case 'PGRST303':
      return `ログイン情報を確認できませんでした。ログアウトして入り直してください（${code}）。`;
    default: {
      const reference = code && /^[A-Z0-9]{5,12}$/u.test(code) ? `（${code}）` : '';
      return `冊子一覧を読み込めません。Supabaseへの接続を確認して、一覧を再読み込みしてください${reference}。`;
    }
  }
}

export async function listBooks(client: SupabaseClient): Promise<LibraryItem[]> {
  const { data, error } = await client.from('zine_library')
    .select('id,title,page_count,updated_at,revision,deleting,cover_path').order('updated_at', { ascending: false });
  if (error) throw new Error(libraryReadError(error.code), { cause: error });
  const rows = (data ?? []) as LibraryItem[];
  const paths = rows.flatMap(row => row.cover_path && !row.deleting ? [row.cover_path] : []);
  if (!paths.length) return rows;
  const signed = await client.storage.from(bucket).createSignedUrls(paths, 600);
  const urls = new Map(signed.data?.map(image => [image.path, image.signedUrl]));
  return rows.map(row => ({ ...row, coverUrl: row.cover_path ? urls.get(row.cover_path) ?? undefined : undefined }));
}

export async function readBook(client: SupabaseClient, id: string): Promise<SavedBook> {
  const { data, error } = await client.rpc('read_zine', { p_id: id });
  if (error) fail(error, '冊子を開けません。接続を確認してください。');
  if (!data) throw new Error('冊子が見つかりません。');
  const result = bookSchema.safeParse(data);
  if (!result.success) throw new Error('保存された冊子を読み込めません。', { cause: result.error });
  return result.data;
}

async function writeBook(client: SupabaseClient, id: string, revision: number,
  project: Project, assets: SavedAsset[]) {
  const { data, error } = await client.rpc('save_zine', {
    p_id: id, p_revision: revision, p_project: projectSchema.parse(project), p_assets: assets,
  });
  if (error) fail(error, '冊子を保存できませんでした。接続を確認して、もう一度お試しください。');
  return z.number().int().positive().parse(data);
}

export async function createBook(client: SupabaseClient, project: Project) {
  const id = crypto.randomUUID();
  const revision = await writeBook(client, id, 0, project, []);
  return { id, revision };
}

async function photoMime(file: File): Promise<keyof typeof extensions> {
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => signature[i] === byte)) return 'image/png';
  const header = String.fromCharCode(...signature);
  if (header.startsWith('RIFF') && header.slice(8) === 'WEBP') return 'image/webp';
  throw new Error(`「${file.name}」を保存できません。JPEG、PNG、WebPを選択してください。`);
}

export async function downloadPhoto(client: SupabaseClient, asset: SavedAsset): Promise<File> {
  const { data, error } = await client.storage.from(bucket).download(asset.path);
  if (error || !data) throw new Error(`写真「${asset.name}」を取得できません。接続を確認してください。`, { cause: error });
  return new File([data], asset.name, { type: asset.mime });
}

export async function flushRemovedPhotos(client: SupabaseClient, id: string) {
  const { data, error } = await client.from('zine_asset_cleanup').select('storage_path').eq('project_id', id);
  if (error) throw error;
  if (!data.length) return;
  const objects = await client.storage.from(bucket).remove(data.map(row => row.storage_path));
  if (objects.error) throw objects.error;
  const result = await client.rpc('finish_zine_asset_cleanup', { p_id: id });
  if (result.error) throw result.error;
}

export async function saveBook(client: SupabaseClient, owner: string, id: string, revision: number,
  project: Project, photos: UploadPhoto[], existing: SavedAsset[]) {
  const cleaned = projectSchema.parse(project);
  const assets: SavedAsset[] = [];
  const attempted: string[] = [];
  try {
    for (const photo of photos) {
      const saved = existing.find(asset => asset.clientId === photo.id);
      if (saved) {
        assets.push(saved);
        continue;
      }
      const file = photo.file;
      if (!file) throw new Error('写真の保存版が見つかりません。一覧から開き直してください。');
      if (!file.size || file.size > maxPhotoBytes) {
        throw new Error('写真は1枚20 MB以下にしてください。');
      }
      const mime = await photoMime(file);
      const assetId = crypto.randomUUID();
      const path = `${owner}/${id}/${assetId}.${extensions[mime]}`;
      attempted.push(path);
      const { error } = await client.storage.from(bucket).upload(path, file, { contentType: mime, upsert: false });
      if (error) throw new Error(`写真「${file.name}」をアップロードできません。接続を確認してください。`, { cause: error });
      assets.push({ id: assetId, clientId: photo.id, path, mime, name: file.name.slice(0, 220),
        width: photo.width, height: photo.height, bytes: file.size });
    }
    const next = await writeBook(client, id, revision, cleaned, assets);
    return { revision: next, assets };
  } catch (error) {
    // A lost save response may still represent a committed transaction. The RPC only queues unattached objects.
    if (attempted.length) {
      try {
        const queued = await client.rpc('queue_zine_uploads', { p_id: id, p_paths: attempted });
        if (!queued.error) await flushRemovedPhotos(client, id);
      } catch {
        // Saved metadata remains valid. Project deletion also sweeps unattached objects.
      }
    }
    throw error;
  }
}

export async function deleteBook(client: SupabaseClient, owner: string, id: string, revision: number) {
  const begin = await client.rpc('begin_zine_deletion', { p_id: id, p_revision: revision });
  if (begin.error) fail(begin.error, '削除を開始できませんでした。');
  try {
    const prefix = `${owner}/${id}`;
    while (true) {
      const { data, error } = await client.storage.from(bucket).list(prefix, { limit: 100 });
      if (error) throw error;
      if (!data.length) break;
      const removed = await client.storage.from(bucket).remove(data.map(item => `${prefix}/${item.name}`));
      if (removed.error) throw removed.error;
      if (removed.data.length === 0) throw new Error('Storageに削除できないファイルがあります。');
    }
    const final = await client.rpc('finish_zine_deletion', { p_id: id });
    if (final.error) throw final.error;
  } catch (error) {
    throw new Error('削除を完了できませんでした。一覧の「削除を再試行」を押してください。', { cause: error });
  }
}

export async function duplicateBook(client: SupabaseClient, owner: string, id: string) {
  const original = await readBook(client, id);
  const baseTitle = Array.from(original.project.title.trim() || '名称未設定の冊子').slice(0, 75).join('');
  const copy = { ...original.project, title: `${baseTitle}（複製）` };
  const draft = await createBook(client, original.assets.length ? { ...copy,
    pages: copy.pages.map(page => ({ ...page, content: Object.fromEntries(
      Object.entries(page.content).filter(([, entry]) => entry.kind !== 'image'),
    ) })),
  } : copy);
  if (!original.assets.length) return draft.id;
  try {
    const photos: UploadPhoto[] = [];
    for (const asset of original.assets) {
      photos.push({ id: asset.clientId, file: await downloadPhoto(client, asset), width: asset.width, height: asset.height });
    }
    await saveBook(client, owner, draft.id, draft.revision, copy, photos, []);
    return draft.id;
  } catch (error) {
    try {
      await deleteBook(client, owner, draft.id, draft.revision);
    } catch {
      throw new Error('複製を完了できませんでした。一覧で複製先と削除状態を確認してください。', { cause: error });
    }
    throw error;
  }
}
