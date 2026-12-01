import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { listBooks } from './cloud-project';

test('library errors show a diagnostic without disclosing the backend error detail', async () => {
  for (const [code, status, expected] of [
    ['PGRST205', 404, /接続先とPhase 3/u],
    ['42501', 403, /読み取り権限/u],
    ['PGRST301', 401, /ログアウト/u],
  ] as const) {
    const client = createClient('https://zine-test.invalid', 'test-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async () => Response.json({ code, message: 'internal detail' }, { status }) },
    });
    await assert.rejects(listBooks(client), (error: Error) => {
      assert.match(error.message, expected);
      assert.ok(error.message.includes(code));
      assert.doesNotMatch(error.message, /internal detail/u);
      return true;
    });
  }
});
