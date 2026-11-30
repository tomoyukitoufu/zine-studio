'use client';

import Link from 'next/link';
import { hosted } from '../../lib/hosted';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { cloudConfigured, supabaseBrowser } from '../../lib/supabase';

export type CloudSession = { client: SupabaseClient; user: User };

export function CloudAccess({ children }: { children: (session: CloudSession) => ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<CloudSession>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!cloudConfigured) return;
    let current = true;
    try {
      const client = supabaseBrowser();
      let verifiedId: string | undefined;
      let verification = 0;
      let scheduled: number | undefined;
      async function verify() {
        const attempt = ++verification;
        const stored = await client.auth.getSession();
        if (!current || attempt !== verification) return;
        if (stored.error) { setError('ログイン状態を確認できませんでした。'); return; }
        if (!stored.data.session) { router.replace('/login'); return; }
        const { data, error } = await client.auth.getUser();
        if (!current || attempt !== verification) return;
        if (error || !data.user) { setError('ログイン状態を確認できませんでした。'); return; }
        verifiedId = data.user.id;
        setError('');
        setSession({ client, user: data.user });
      }
      function check() {
        void verify().catch(() => { if (current) setError('Supabaseに接続できませんでした。'); });
      }
      const { data: { subscription } } = client.auth.onAuthStateChange((event, next) => {
        if (event === 'SIGNED_OUT') {
          verification++;
          verifiedId = undefined;
          setSession(undefined);
          router.replace('/login');
        } else if (event === 'SIGNED_IN' && verifiedId && next?.user.id !== verifiedId) {
          setSession(undefined);
          window.clearTimeout(scheduled);
          // Run network requests outside the Auth event callback.
          scheduled = window.setTimeout(check, 0);
        }
      });
      check();
      return () => {
        current = false;
        window.clearTimeout(scheduled);
        subscription.unsubscribe();
      };
    } catch {
      const timeout = window.setTimeout(() => setError('Supabaseの接続設定を確認してください。'), 0);
      return () => window.clearTimeout(timeout);
    }
  }, [router]);

  if (!cloudConfigured) return <main className="cloud-shell">
    <h1>クラウド保存</h1>
    <p>Supabaseの接続設定が必要です。READMEの「Phase 3 のセットアップ」を参照してください。</p>
    {!hosted && <Link className="cloud-button" href="/projects/local">ローカル編集を開く</Link>}
  </main>;
  if (error) return <main className="cloud-shell">
    <p role="alert">{error}</p><Link className="cloud-button" href="/login">ログイン画面へ</Link>
  </main>;
  return session ? children(session) : <main className="cloud-shell"><p role="status">ログイン状態を確認しています…</p></main>;
}
