import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../app/api/project-pdf/route';
import { readPdfStream } from './pdf-response';
import { createProject } from './project';

test('hosted PDF requires a verified owner and the current book revision', async context => {
  const url = 'https://zine-test.invalid';
  const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'fixture-publishable';

  const owner = '10000000-0000-4000-8000-000000000001';
  const other = '10000000-0000-4000-8000-000000000002';
  const projectId = '20000000-0000-4000-8000-000000000001';
  const project = createProject(8);
  const fakeFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const token = request.headers.get('authorization');
    if (request.url === url + '/auth/v1/user') {
      if (token !== 'Bearer owner' && token !== 'Bearer other') {
        return Response.json({ message: 'invalid token' }, { status: 401 });
      }
      return Response.json({ id: token === 'Bearer owner' ? owner : other,
        aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} });
    }
    if (request.url === url + '/rest/v1/rpc/read_zine') {
      assert.deepEqual(await request.json(), { p_id: projectId });
      return Response.json(token === 'Bearer owner' ? { id: projectId, revision: 2, project, assets: [] } : null);
    }
    throw new Error('unexpected fetch');
  };
  const mock = context.mock.method(globalThis, 'fetch', fakeFetch);
  const request = (token?: string, revision = 2) => new Request('http://localhost/api/project-pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ projectId, revision, project, format: 'digital', view: 'single', side: 0, page: 1 }),
  });

  try {
    assert.equal((await POST(request())).status, 401);
    assert.equal(mock.mock.callCount(), 0);
    assert.equal((await POST(request('invalid'))).status, 401);
    assert.equal((await POST(request('other'))).status, 404);
    assert.equal((await POST(request('owner', 1))).status, 409);
    const preview = await POST(request('owner'));
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('cache-control'), 'no-store');
    const frame = readPdfStream(await preview.arrayBuffer());
    assert.match(frame.errors.join('\n'), /画像素材/u);
    assert.equal(new TextDecoder().decode(frame.bytes.subarray(0, 5)), '%PDF-');
  } finally {
    if (savedUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl;
    if (savedKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = savedKey;
  }
});
