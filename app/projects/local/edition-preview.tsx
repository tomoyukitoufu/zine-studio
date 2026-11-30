import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { storyFrame } from '../../../lib/web-edition';

type StoryPage = { url: string; name: string; file: Blob };

export type EditionMedia =
  | { kind: 'story'; pages: StoryPage[]; zipName: string }
  | { kind: 'web'; url: string };

function StoryZipDownload({ pages, name }: { pages: StoryPage[]; name: string }) {
  const [packing, setPacking] = useState(false);
  const [error, setError] = useState('');
  const [archive, setArchive] = useState<string>();
  const request = useRef<AbortController | null>(null);
  const archiveUrl = useRef<string | null>(null);

  useEffect(() => () => {
    request.current?.abort();
    if (archiveUrl.current) URL.revokeObjectURL(archiveUrl.current);
  }, []);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPacking(true);
    setError('');
    try {
      const { createStoryZip } = await import('../../../lib/story-zip');
      const blob = await createStoryZip(pages, controller.signal);
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      archiveUrl.current = url;
      setArchive(url);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
    } catch {
      if (!controller.signal.aborted) setError('ZIPを作成できませんでした。もう一度お試しください。');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPacking(false);
    }
  }

  if (archive) return <a className="editor-download" href={archive} download={name}>全ページをZIPで保存</a>;
  return <>
    <button className="editor-primary" type="button" disabled={packing} onClick={download}>
      {packing ? 'ZIPを作成しています…' : '全ページをZIPで保存'}
    </button>
    {error && <p className="editor-error" role="alert">{error}</p>}
  </>;
}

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
      <StoryZipDownload pages={media.pages} name={media.zipName} />
    </div>
  </div>;
}
