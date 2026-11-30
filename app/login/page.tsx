'use client';

import Link from 'next/link';
import { hosted } from '../../lib/hosted';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { cloudConfigured, supabaseBrowser } from '../../lib/supabase';
import '../projects/cloud.css';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function login(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) {
        setError('ログインできませんでした。メールアドレス、パスワード、接続を確認してください。');
        return;
      }
      router.replace('/projects');
    } catch {
      setError('Supabaseに接続できません。接続設定を確認してください。');
    } finally {
      setBusy(false);
    }
  }

  return <main className="cloud-shell cloud-form">
    <p className="brand">Camera Lens Talk</p>
    <h1>ZINE Studio</h1>
    <h2>クラウド保存にログイン</h2>
    {cloudConfigured ? <form onSubmit={login}>
      <fieldset disabled={busy}>
        <label>メールアドレス<input type="email" autoComplete="email" required value={email}
          onChange={event => setEmail(event.target.value)} /></label>
        <label>パスワード<input type="password" autoComplete="current-password" required value={password}
          onChange={event => setPassword(event.target.value)} /></label>
        <button className="cloud-button cloud-primary">{busy ? 'ログイン中…' : 'ログイン'}</button>
      </fieldset>
    </form> : <p>READMEの「Phase 3 のセットアップ」に沿ってSupabaseの接続設定を入力してください。</p>}
    {error && <p className="cloud-error" role="alert">{error}</p>}
    {!hosted && <Link href="/projects/local">ローカルで編集する</Link>}
  </main>;
}
