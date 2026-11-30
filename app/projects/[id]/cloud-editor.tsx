'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { downloadPhoto, flushRemovedPhotos, readBook, saveBook, type SavedBook } from '../../../lib/cloud-project';
import type { Project } from '../../../lib/project';
import { CloudAccess, type CloudSession } from '../cloud-access';
import { Editor } from '../local/editor';
import type { Asset } from '../local/fields';

function BookEditor({ id, client, user }: CloudSession & { id: string }) {
  const [loaded, setLoaded] = useState<{ saved: SavedBook; photos: Asset[] }>();
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    const urls = new Set<string>();
    void (async () => {
      const saved = await readBook(client, id);
      const photos: Asset[] = [];
      for (const asset of saved.assets) {
        if (!current) return;
        const file = await downloadPhoto(client, asset);
        if (!current) return;
        const url = URL.createObjectURL(file);
        urls.add(url);
        photos.push({ id: asset.clientId, file, url, width: asset.width, height: asset.height });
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
  }, [client, id, reload]);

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
  return <Editor cloud={{ initial: loaded.saved.project, photos: loaded.photos, save }} />;
}

export function CloudEditor({ id }: { id: string }) {
  return <CloudAccess>{session => <BookEditor key={id} id={id} {...session} />}</CloudAccess>;
}
