import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import { storyFrame, storyPlacement, webEdition } from './web-edition';
import { themes } from './templates';
import type { Project } from './project';

export type ImageFormat = 'story' | 'web';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

function encodePng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('ページをPNGに変換できませんでした。'));
    }, 'image/png'));
}

export async function renderEdition(pdf: Uint8Array<ArrayBuffer>, project: Project, format: ImageFormat,
  onProgress: (page: number, count: number) => void, signal: AbortSignal) {
  const task = getDocument({ data: pdf, useSystemFonts: false });
  try {
    const documentPdf = await task.promise;
    if (documentPdf.numPages !== project.pages.length) throw new Error('書き出すページ数が冊子と一致しません。');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('このブラウザーでページ画像を作成できません。');

    const story = format === 'story';
    const background = project.mode === 'mono' ? '#FFFFFF'
      : themes.find(theme => theme.id === project.theme)!.palette.background;
    const files: Blob[] = [];
    const images: string[] = [];
    for (let number = 1; number <= documentPdf.numPages; number++) {
      signal.throwIfAborted();
      onProgress(number, documentPdf.numPages);
      const page = await documentPdf.getPage(number);
      const original = page.getViewport({ scale: 1 });
      const placement = story ? storyPlacement(original.width, original.height)
        : { x: 0, y: 0, scale: 1188 / original.width };
      const viewport = page.getViewport({ scale: placement.scale });
      canvas.width = story ? storyFrame.width : Math.round(viewport.width);
      canvas.height = story ? storyFrame.height : Math.round(viewport.height);
      await page.render({ canvas, canvasContext: context, viewport, background,
        transform: [1, 0, 0, 1, Math.round(placement.x), Math.round(placement.y)] }).promise;
      if (story) files.push(await encodePng(canvas));
      else images.push(canvas.toDataURL('image/jpeg', .88));
      page.cleanup();
    }
    canvas.width = canvas.height = 0;
    return story ? { kind: 'story' as const, files }
      : { kind: 'web' as const, file: new Blob([webEdition(project, images)], { type: 'text/html;charset=utf-8' }) };
  } finally {
    await task.destroy();
  }
}
