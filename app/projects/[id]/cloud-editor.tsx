'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { downloadPhoto, flushRemovedPhotos, readBook, saveBook, type SavedBook } from '../../../lib/cloud-project';
import type { Project } from '../../../lib/project';
import { CloudAccess, type CloudSession } from '../cloud-access';
import { Editor } from '../local/editor';
import type { Asset } from '../local/fields';

function BookEditor({ id, client, user, hosted }: CloudSession & { id: string; hosted: boolean }) {
  const [loaded, setLoaded] = useState<{ saved: SavedBook; photos: Asset[] }>();
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    const urls = new Set<string>();
    void (async () => {
      const saved = await readBook(client, id);
      const photos: Asset[] = [];
      if (hosted && saved.assets.length) {
        const bucket = client.storage.from('zine-assets');
        const signed = await bucket.createSignedUrls(saved.assets.map(asset => asset.path), 600);
        const previews = new Map(signed.data?.map(item => [item.path, item.signedUrl]));
        for (const asset of saved.assets) {
          photos.push({
            id: asset.clientId, name: asset.name, width: asset.width, height: asset.height,
            url: previews.get(asset.path) ?? undefined,
            renewUrl: async () => (await bucket.createSignedUrl(asset.path, 600)).data?.signedUrl,
          });
        }
      } else {
        for (const asset of saved.assets) {
          if (!current) return;
          const file = await downloadPhoto(client, asset);
          if (!current) return;
          const url = URL.createObjectURL(file);
          urls.add(url);
          photos.push({ id: asset.clientId, name: file.name, file, url, width: asset.width, height: asset.height });
        }
      }
      if (current) setLoaded({ saved, photos });
      try { await flushRemovedPhotos(client, id); } catch { /* A later save retries the recorded cleanup. */ }
    })().catch(problem => {
      if (current) setError(problem instanceof Error ? problem.message : '冊子を開けませんでした。');
    });
    return () => {
      current = false;
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [client, id, reload, hosted]);

  async function save(project: Project, photos: Asset[]) {
    if (!loaded) return;
    const saved = await saveBook(client, user.id, id, loaded.saved.revision, project, photos, loaded.saved.assets);
    setLoaded({ ...loaded, saved: { ...loaded.saved, ...saved, project } });
    try {
      await flushRemovedPhotos(client, id);
    } catch {
      return '保存しました。不要な写真の削除は次回の保存時に再試行します。';
    }
  }

  if (error) return <main className="cloud-shell">
    <p className="cloud-error" role="alert">{error}</p>
    <div className="cloud-actions">
      <button type="button" className="cloud-button" onClick={() => { setError(''); setReload(reload + 1); }}>再読み込み</button>
      <Link className="cloud-button" href="/projects">冊子一覧</Link>
    </div>
  </main>;
  if (!loaded) return <main className="cloud-shell"><p role="status">冊子と写真を読み込んでいます…</p></main>;
  const remote = hosted ? {
    projectId: id,
    revision: loaded.saved.revision,
    assetIds: new Set(loaded.saved.assets.map(asset => asset.clientId)),
    getToken: async () => {
      const { data } = await client.auth.getSession();
      return data.session?.access_token;
    },
  } : undefined;
  return <Editor cloud={{ initial: loaded.saved.project, photos: loaded.photos, save, remote }} />;
}

export function CloudEditor({ id, hosted }: { id: string; hosted: boolean }) {
  return <CloudAccess>{session => <BookEditor key={id} id={id} hosted={hosted} {...session} />}</CloudAccess>;
}
