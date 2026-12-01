'use client';

import Image from 'next/image';
import Link from 'next/link';
import { hosted } from '../../lib/hosted';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { deleteBook, duplicateBook, listBooks, type LibraryItem } from '../../lib/cloud-project';
import { CloudAccess, type CloudSession } from './cloud-access';
import './cloud.css';

function Library({ client, user }: CloudSession) {
  const router = useRouter();
  const [books, setBooks] = useState<LibraryItem[]>();
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    listBooks(client).then(items => { if (current) setBooks(items); }, problem => {
      if (current) setListError(problem.message);
    });
    return () => { current = false; };
  }, [client, loadAttempt]);

  async function act(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '操作を完了できませんでした。');
      try { setBooks(await listBooks(client)); } catch { /* Retain the last successful list. */ }
    } finally {
      setBusy(false);
    }
  }

  function remove(book: LibraryItem) {
    if (!book.deleting && !window.confirm(`「${book.title || '名称未設定の冊子'}」と写真を削除します。よろしいですか？`)) return;
    void act(async () => {
      await deleteBook(client, user.id, book.id, book.revision);
      setBooks(await listBooks(client));
      setListError('');
    });
  }

  return <main className="cloud-shell">
    <header className="cloud-header">
      <div><p className="brand">Camera Lens Talk</p><h1>保存済みの冊子</h1></div>
      <div className="cloud-actions">
        <Link className="cloud-button cloud-primary" href="/projects/new">冊子を作る</Link>
        <button type="button" className="cloud-button" disabled={busy} onClick={() => act(async () => {
          const { error } = await client.auth.signOut({ scope: 'local' });
          if (error) throw new Error('ログアウトできませんでした。');
          router.replace('/login');
        })}>ログアウト</button>
      </div>
    </header>
    {error && <p className="cloud-error" role="alert">{error}</p>}
    {listError && <div className="cloud-error">
      <p role="alert">{listError}</p>
      <button type="button" className="cloud-button" disabled={busy} onClick={() => {
        setListError('');
        setLoadAttempt(attempt => attempt + 1);
      }}>一覧を再読み込み</button>
    </div>}
    {busy && <p role="status">処理中…</p>}
    {!books && !listError && <p role="status">冊子を読み込んでいます…</p>}
    {books?.length === 0 && <p>保存済みの冊子はありません。「冊子を作る」から始められます。</p>}
    <ul className="cloud-library">
      {books?.map(book => <li key={book.id}>
        {book.coverUrl && !book.deleting && <Image src={book.coverUrl} alt="" width={112} height={150} unoptimized />}
        <div>
          <h2>{book.title || '名称未設定の冊子'}</h2>
          <p>{book.page_count}ページ · 更新 {new Date(book.updated_at).toLocaleDateString('ja-JP')}</p>
          {book.deleting && <p>削除処理が残っています。</p>}
          <div className="cloud-actions">
            {!book.deleting && <>
              <Link className="cloud-button" href={`/projects/${book.id}`}>編集する</Link>
              <button type="button" className="cloud-button" disabled={busy} onClick={() => act(async () => {
                const id = await duplicateBook(client, user.id, book.id);
                router.push(`/projects/${id}`);
              })}>複製</button>
            </>}
            <button type="button" className="cloud-button" disabled={busy} onClick={() => remove(book)}>
              {book.deleting ? '削除を再試行' : '削除'}
            </button>
          </div>
        </div>
      </li>)}
    </ul>
    {!hosted && <Link href="/projects/local">ローカル編集を開く</Link>}
  </main>;
}

export default function ProjectsPage() {
  return <CloudAccess>{session => <Library {...session} />}</CloudAccess>;
}
