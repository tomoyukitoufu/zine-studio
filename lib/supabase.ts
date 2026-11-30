import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const cloudConfigured = Boolean(url && key);
let browserClient: SupabaseClient | undefined;

export function supabaseBrowser() {
  if (!url || !key) throw new Error('Supabaseの接続設定がありません。');
  if (key.startsWith('sb_secret_')) throw new Error('公開可能キーを設定してください。');
  return browserClient ??= createClient(url, key);
}
