import assert from 'node:assert/strict';
import test from 'node:test';
import { pageCounts } from './geometry';
import { createProject, documentFilename } from './project';
import { readingSpreads, storyFrame, storyPlacement, webEdition } from './web-edition';

test('Stories fit a full portrait page into a 9:16 image with clear top and bottom margins', () => {
  const { width, height, verticalMargin } = storyFrame;
  assert.equal(width, 1080);
  assert.equal(height, 1920);
  const { x, y, scale } = storyPlacement(148.5, 210);
  assert.equal(y, verticalMargin);
  assert.ok(x > 0);
  assert.equal(2 * x + 148.5 * scale, width);
  assert.equal(2 * y + 210 * scale, height);
  assert.match(documentFilename(createProject(8), 'story'), /8p-story-color\.png$/u);
});

test('Web spreads display every page in reader order with single cover and back', () => {
  assert.deepEqual(readingSpreads(8), [[1], [2, 3], [4, 5], [6, 7], [8]]);
  for (const count of pageCounts) {
    const spreads = readingSpreads(count);
    assert.deepEqual(spreads.at(-1), [count]);
    assert.deepEqual(spreads.flat(), Array.from({ length: count }, (_, i) => i + 1));
  }
});

test('Web export embeds the pages and escapes user content in the title and alt text', () => {
  const project = createProject(8);
  project.title = '写真 & "記録" <img src=https://example.test/>';
  project.pages[0].content.subtitle = { kind: 'text', value: '初夏の散歩' };
  const images = project.pages.map(() => 'data:image/jpeg;base64,QUJD');
  const html = webEdition(project, images);
  assert.equal(html.match(/data:image\/jpeg;base64,QUJD/g)?.length, 8);
  assert.match(html, /<title>写真 &amp; &quot;記録&quot; &lt;img/u);
  assert.match(html, /alt="1ページ。 .*初夏の散歩"/u);
  assert.doesNotMatch(html, /<img src=https/u);
  assert.match(html, /const spread = \[\[1\],\[2,3\],\[4,5\],\[6,7\],\[8\]\]/u);
  assert.match(html, /default-src 'none'; img-src data:/u);
  assert.throws(() => webEdition(project, images.slice(1)), /ページ画像/u);
  assert.match(documentFilename(project, 'web'), /8p-web-color\.html$/u);
});
