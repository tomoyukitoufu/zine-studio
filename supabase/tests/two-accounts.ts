import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { createBook, deleteBook, downloadPhoto, duplicateBook, flushRemovedPhotos, listBooks, readBook, saveBook } from '../../lib/cloud-project';
import { createProject } from '../../lib/project';

const url = process.env.SUPABASE_TEST_URL ?? 'http://127.0.0.1:54321';
const key = process.env.SUPABASE_TEST_ANON_KEY;
const service = process.env.SUPABASE_TEST_SERVICE_KEY;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(url).hostname), 'Use a local Supabase stack.');
assert.ok(key && service, 'Set SUPABASE_TEST_ANON_KEY and SUPABASE_TEST_SERVICE_KEY for the local stack.');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, service, options);
const anonymous = createClient(url, key, options);
const first = createClient(url, key, options);
const second = createClient(url, key, options);
const users: string[] = [];
const pending = new Map<string, number>();
let owner = '';

async function signIn(client: typeof first) {
  const email = `zine-${randomUUID()}@example.test`;
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(user.error);
  users.push(user.data.user!.id);
  const session = await client.auth.signInWithPassword({ email, password });
  assert.ifError(session.error);
  return session.data.user!.id;
}

async function main() {
  try {
    owner = await signIn(first);
    const other = await signIn(second);
    const project = createProject(8);
    project.title = '夏の記録';
    const draft = await createBook(first, project);
    pending.set(draft.id, draft.revision);

    const bytes = await sharp({ create: { width: 48, height: 40, channels: 3, background: '#447788' } }).png().toBuffer();
    const file = new File([new Uint8Array(bytes)], 'test.png', { type: 'image/png' });
    const photo = { id: 'asset-1', file, width: 48, height: 40 };
    project.pages[0].content.photo1 = { kind: 'image', assetId: photo.id,
      crop: { fit: 'cover', focalX: .33, focalY: .6, zoom: 1.5 } };
    project.pages[0].content.subtitle = { kind: 'text', value: 'Canon EOS 5', size: 11 };
    const saved = await saveBook(first, owner, draft.id, draft.revision, project, [photo], []);
    pending.set(draft.id, saved.revision);
    const reopened = await readBook(first, draft.id);
    assert.deepEqual(reopened.project, project);
    assert.deepEqual(reopened.assets, saved.assets);
    assert.deepEqual(Buffer.from(await (await downloadPhoto(first, reopened.assets[0])).arrayBuffer()), bytes);
    assert.ok((await listBooks(first)).find(item => item.id === draft.id)?.coverUrl);

    const object = saved.assets[0].path;
    for (const visitor of [anonymous, second]) {
      await assert.rejects(readBook(visitor, draft.id));
      const row = await visitor.from('zine_projects').select('id').eq('id', draft.id);
      assert.ok(row.error || row.data.length === 0);
      const updated = await visitor.rpc('save_zine', {
        p_id: draft.id, p_revision: saved.revision, p_project: project, p_assets: saved.assets,
      });
      assert.ok(updated.error);
      assert.ok((await visitor.rpc('begin_zine_deletion', { p_id: draft.id, p_revision: saved.revision })).error);
      assert.ok((await visitor.storage.from('zine-assets').download(object)).error);
      assert.ok((await visitor.storage.from('zine-assets').createSignedUrl(object, 60)).error);
      assert.ok((await visitor.storage.from('zine-assets').upload(
        `${owner}/${draft.id}/${randomUUID()}.png`, file, { contentType: 'image/png' },
      )).error);
      const removal = await visitor.storage.from('zine-assets').remove([object]);
      assert.ok(removal.error || removal.data.length === 0);
    }
    assert.notEqual(owner, other);
    assert.deepEqual(await listBooks(second), []);
    assert.ok((await first.storage.from('zine-assets').download(object)).data);
    const liveRemoval = await first.storage.from('zine-assets').remove([object]);
    assert.ok(liveRemoval.error || liveRemoval.data.length === 0);

    await assert.rejects(saveBook(first, owner, draft.id, draft.revision, project, [photo], saved.assets),
      /別のタブ/);
    const invalid = structuredClone(project);
    const invalidCrop = invalid.pages[0].content.photo1;
    assert.equal(invalidCrop.kind, 'image');
    if (invalidCrop.kind === 'image') invalidCrop.assetId = 'asset-999';
    const rejected = await first.rpc('save_zine', {
      p_id: draft.id, p_revision: saved.revision, p_project: invalid, p_assets: saved.assets,
    });
    assert.ok(rejected.error);
    assert.equal((await readBook(first, draft.id)).revision, saved.revision);

    const copyId = await duplicateBook(first, owner, draft.id);
    const copy = await readBook(first, copyId);
    pending.set(copyId, copy.revision);
    assert.equal(copy.project.title, '夏の記録（複製）');
    assert.equal(copy.project.pages[0].content.photo1.kind, 'image');
    assert.notEqual(copy.assets[0].path, object);

    delete project.pages[0].content.photo1;
    const trimmed = await saveBook(first, owner, draft.id, saved.revision, project, [], saved.assets);
    pending.set(draft.id, trimmed.revision);
    assert.equal((await readBook(first, draft.id)).assets.length, 0);
    assert.ok((await first.storage.from('zine-assets').download(object)).data);
    await flushRemovedPhotos(first, draft.id);
    assert.ok((await first.storage.from('zine-assets').download(object)).error);
    assert.ok((await first.storage.from('zine-assets').download(copy.assets[0].path)).data);

    assert.ifError((await first.rpc('begin_zine_deletion', { p_id: copyId, p_revision: copy.revision })).error);
    assert.ok((await first.rpc('finish_zine_deletion', { p_id: copyId })).error);
    assert.ok((await listBooks(first)).find(item => item.id === copyId)?.deleting);
    await deleteBook(first, owner, copyId, copy.revision);
    pending.delete(copyId);
    await assert.rejects(readBook(first, copyId));
    assert.ok((await first.storage.from('zine-assets').download(copy.assets[0].path)).error);

    await deleteBook(first, owner, draft.id, trimmed.revision);
    pending.delete(draft.id);
    assert.deepEqual(await listBooks(first), []);
    console.log('Two accounts and anonymous: login, save, reopen, crop, duplicates, conflict, Storage and RLS checks passed.');
  } finally {
    for (const [id, revision] of pending) {
      try { await deleteBook(first, owner, id, revision); } catch { /* Local test fixture only. */ }
    }
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
