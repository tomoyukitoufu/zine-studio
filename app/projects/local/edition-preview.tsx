import Image from 'next/image';
import { useState } from 'react';
import { storyFrame } from '../../../lib/web-edition';

export type EditionMedia =
  | { kind: 'story'; pages: { url: string; name: string }[] }
  | { kind: 'web'; url: string };

export function EditionPreview({ media }: { media: EditionMedia }) {
  const [index, setIndex] = useState(0);
  if (media.kind === 'web') return <iframe title="Web雑誌プレビュー" src={media.url}
    sandbox="allow-scripts" referrerPolicy="no-referrer" />;
  const page = media.pages[index];
  return <div className="edition-story">
    <Image src={page.url} alt={`Stories用 ${index + 1}ページ目`} unoptimized
      width={storyFrame.width} height={storyFrame.height} />
    <div className="edition-story-controls">
      <label>ページ<select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {media.pages.map(({ name }, i) => <option key={name} value={i}>{i + 1} / {media.pages.length}</option>)}
      </select></label>
      <a className="editor-download" href={page.url} download={page.name}>このページのPNGを保存</a>
    </div>
  </div>;
}
