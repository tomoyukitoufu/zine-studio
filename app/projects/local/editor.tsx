'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { impose, pageCounts, type PageCount } from '../../../lib/geometry';
import { assetIds, createPage, createProject, documentFilename, facingPages, maxPhotoBytes, maxPhotos,
  pageLayout, slotText, type ExportFormat, type Project, type SlotContent } from '../../../lib/project';
import { readPdfStream } from '../../../lib/pdf-response';
import { catalog, themes, type Slot } from '../../../lib/templates';
import { assignPhoto, AssetThumbnail, ImageSlot, slotName, TextSlot, type Asset } from './fields';
import { EditionPreview, type EditionMedia } from './edition-preview';

type View = 'single' | 'spread' | 'imposed';
type Result = {
  pdf: string | null; media?: EditionMedia; errors: string[]; warnings: string[];
  name: string; view: View | 'export'; bytes: number;
};
const bodyLayouts = catalog.layouts.filter(layout => layout.role === 'body');

type CloudDraft = {
  initial: Project;
  photos: Asset[];
  save: (project: Project, photos: Asset[]) => Promise<string | undefined>;
  remote?: { projectId: string; revision: number; assetIds: Set<string>; getToken: () => Promise<string | undefined> };
};

const mobilePanels = [
  ['pages', 'ページ'], ['details', '編集'], ['preview', 'プレビュー・書き出し'],
] as const;

export function Editor({ cloud }: { cloud?: CloudDraft }) {
  const [project, setProject] = useState(() => cloud?.initial ?? createProject());
  const [activeId, setActiveId] = useState(() => project.pages[0].id);
  const [assets, setAssets] = useState<Asset[]>(() => cloud?.photos ?? []);
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');
  const [saveError, setSaveError] = useState('');
  const [mobilePanel, setMobilePanel] = useState<(typeof mobilePanels)[number][0]>('pages');
  const [view, setView] = useState<View>('single');
  const [side, setSide] = useState(0);
  const [format, setFormat] = useState<ExportFormat>('booklet');
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [photoSlotId, setPhotoSlotId] = useState('');
  const [compareColor, setCompareColor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<Result>();
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState('');
  const [unit, setUnit] = useState<number | null>(null);
  const [copies, setCopies] = useState(1);
  const ids = useRef({
    page: Math.max(24, ...project.pages.map(page => Number(/^page-(\d+)$/u.exec(page.id)?.[1] ?? 0))),
    asset: Math.max(0, ...assets.map(asset => Number(asset.id.slice(6)))),
  });
  const objects = useRef(new Set<string>());
  const activeRender = useRef<AbortController | null>(null);
  const count = project.pages.length as PageCount;
  const index = Math.max(0, project.pages.findIndex(page => page.id === activeId));
  const page = project.pages[index];
  const layout = pageLayout(page);
  const photoSlots = layout.slots.filter(slot => slot.kind === 'image');
  const photoSlot = photoSlots.find(slot => slot.id === photoSlotId) ?? photoSlots[0];
  const placedPhoto = photoSlot && page.content[photoSlot.id];
  const theme = themes.find(theme => theme.id === project.theme)!;
  const sides = impose(count);

  useEffect(() => {
    const urls = objects.current;
    return () => {
      activeRender.current?.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!cloud || !unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [cloud, unsaved]);

  function markEdited() {
    setUnsaved(true);
    setSaveStatus('');
    setSaveError('');
  }

  async function save() {
    if (!cloud) return;
    setSaveError('');
    setSaveStatus('');
    setSaving(true);
    try {
      const status = await cloud.save(project, assets);
      setUnsaved(false);
      setSaveStatus(status ?? '保存しました。');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : '保存できませんでした。');
    } finally {
      setSaving(false);
    }
  }

  function clearResult() {
    const urls = result?.media?.kind === 'story' ? result.media.pages.map(page => page.url)
      : [result?.pdf ?? result?.media?.url].filter(url => typeof url === 'string');
    for (const url of urls) {
      URL.revokeObjectURL(url);
      objects.current.delete(url);
    }
    setResult(undefined);
  }

  function update(next: Project) {
    clearResult();
    setProject(next);
    markEdited();
  }

  function editSlot(id: string, content?: SlotContent) {
    const next = { ...page.content };
    if (content) next[id] = content;
    else delete next[id];
    update({ ...project, pages: project.pages.map(item => item.id === page.id ? { ...page, content: next } : item) });
  }

  function setText(slot: Extract<Slot, { kind: 'text' }>, value: string) {
    if (slot.id === 'title' || slot.id === 'issue') {
      update({ ...project, [slot.id]: value });
      return;
    }
    const current = page.content[slot.id];
    editSlot(slot.id, { kind: 'text', value, size: current?.kind === 'text' ? current.size : undefined });
  }

  function changeCount(next: PageCount) {
    if (count === next) return;
    const body = project.pages.slice(1, -1);
    if (next < count && !window.confirm(`末尾側の本文${count - next}ページを削除します。よろしいですか？`)) return;
    while (body.length < next - 2) body.push(createPage(`page-${++ids.current.page}`, 'single'));
    const pages = [project.pages[0], ...body.slice(0, next - 2), project.pages[count - 1]];
    if (!pages.some(item => item.id === activeId)) setActiveId(pages[next - 2].id);
    setSide(Math.min(side, next / 2 - 1));
    update({ ...project, pages });
  }

  function movePage(direction: number) {
    const target = index + direction;
    if (index === 0 || index === count - 1 || target < 1 || target >= count - 1) return;
    const pages = [...project.pages];
    [pages[index], pages[target]] = [pages[target], pages[index]];
    update({ ...project, pages });
  }

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setAdding(true);
    setMessage('');
    const next: Asset[] = [];
    const failures: string[] = [];
    for (const file of files) {
      if (assets.length + next.length >= maxPhotos) {
        failures.push('写真は1冊50枚まで登録できます。');
        break;
      }
      if (file.size > maxPhotoBytes || !/\.(jpe?g|png|webp)$/iu.test(file.name)) {
        failures.push(`${file.name}：20 MB以下のJPEG、PNG、WebPを選択してください。HEICは変換が必要です。`);
        continue;
      }
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const { width, height } = bitmap;
        bitmap.close();
        if (width * height > 40_000_000) {
          failures.push(`${file.name}：画像を4,000万画素以下に縮小してください。`);
          continue;
        }
        const url = URL.createObjectURL(file);
        objects.current.add(url);
        next.push({ id: `asset-${++ids.current.asset}`, name: file.name, file, url, width, height });
      } catch {
        failures.push(`${file.name}：画像を読み込めませんでした。`);
      }
    }
    if (next.length) markEdited();
    setAssets([...assets, ...next]);
    setMessage(failures.join('\n'));
    setAdding(false);
  }

  function removeAsset(asset: Asset) {
    const used = project.pages.some(page =>
      Object.values(page.content).some(entry => entry.kind === 'image' && entry.assetId === asset.id));
    if (used && !window.confirm('冊子で使用中の写真です。配置先からも取り除きますか？')) return;
    if (asset.url?.startsWith('blob:')) {
      URL.revokeObjectURL(asset.url);
      objects.current.delete(asset.url);
    }
    markEdited();
    setAssets(assets.filter(item => item.id !== asset.id));
    if (used) update({ ...project, pages: project.pages.map(page => ({
      ...page, content: Object.fromEntries(Object.entries(page.content)
        .filter(([, entry]) => entry.kind !== 'image' || entry.assetId !== asset.id)),
    })) });
  }

  async function generate(kind: View | 'export', acceptWarnings = false) {
    if (activeRender.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    activeRender.current = controller;
    clearResult();
    setMessage('');
    setBusy(true);
    setProgress('ページを準備しています…');
    try {
      const selected = kind === 'export' ? project
        : compareColor && project.mode === 'mono' ? { ...project, mode: 'color' as const } : project;
      const numbers = kind === 'export' ? project.pages.map((_, index) => index + 1)
        : kind === 'imposed' ? sides[side] : kind === 'spread' ? facingPages(index + 1, count) : [index + 1];
      const imageFormat = kind === 'export' && (format === 'story' || format === 'web') ? format : undefined;
      const pdfFormat = format === 'story' || format === 'web' ? 'digital' : format;
      const input = { project: selected, format: pdfFormat, view: kind, page: index + 1, side, acceptWarnings, showPageNumbers };
      const photos = assetIds(selected, numbers);
      let response: Response;
      let bytes: Uint8Array<ArrayBuffer>;
      let warnings: string[];
      let errors: string[];
      if (cloud?.remote) {
        const remote = cloud.remote;
        if ([...photos].some(id => !remote.assetIds.has(id))) {
          throw new Error('追加した写真は「保存」を押してからプレビュー・書き出しを行ってください。');
        }
        const token = await remote.getToken();
        if (!token) throw new Error('ログインし直してください。');
        response = await fetch('/api/project-pdf', {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...input, projectId: remote.projectId, revision: remote.revision }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? 'ページを準備できませんでした。');
        ({ bytes, warnings, errors } = readPdfStream(await response.arrayBuffer()));
      } else {
        const form = new FormData();
        form.set('input', JSON.stringify(input));
        for (const id of photos) {
          const file = assets.find(asset => asset.id === id)?.file;
          if (file) form.set(id, file);
        }
        response = await fetch('/api/project-pdf', { method: 'POST', body: form, signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? '書き出し用のページを準備できませんでした。');
        warnings = payload.warnings;
        errors = payload.errors;
        bytes = payload.pdf ? Uint8Array.from(atob(payload.pdf), char => char.charCodeAt(0)) : new Uint8Array();
      }
      const name = documentFilename(selected, imageFormat ?? pdfFormat);
      const next: Result = { pdf: null, bytes: 0, warnings, errors, view: kind, name };
      const register = (file: Blob) => {
        const url = URL.createObjectURL(file);
        objects.current.add(url);
        return url;
      };
      if (bytes.length) {
        if (imageFormat) {
          const { renderEdition } = await import('../../../lib/render-edition');
          signal.throwIfAborted();
          const edition = await renderEdition(bytes, selected, imageFormat,
            (page, total) => setProgress(`画像を作成しています… ${page} / ${total}`), signal);
          signal.throwIfAborted();
          next.media = edition.kind === 'web' ? { kind: 'web', url: register(edition.file) }
            : {
              kind: 'story', zipName: name.replace(/\.png$/u, '.zip'),
              pages: edition.files.map((file, i) => ({
                file, url: register(file),
                name: name.replace(/\.png$/u, `-p${String(i + 1).padStart(2, '0')}.png`),
              })),
            };
        } else {
          signal.throwIfAborted();
          const file = new Blob([bytes], { type: 'application/pdf' });
          next.bytes = file.size;
          next.pdf = register(file);
        }
      }
      if (!signal.aborted) setResult(next);
    } catch (error) {
      if (!signal.aborted) setMessage(error instanceof Error ? error.message : '書き出しに失敗しました。');
    } finally {
      activeRender.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  const disabled = busy || adding || saving;
  const price = unit ?? (project.mode === 'mono' ? 10 : 50);
  const output = result?.view === 'export' ? result : undefined;
  const isEdition = format === 'story' || format === 'web';
  const isBooklet = format === 'booklet' || format === 'booklet-a5';
  const printPaper = format === 'booklet-a5' ? 'A5' : 'A4';

  return <main className="zine-editor">
    <header className="editor-header">
      <div><p className="brand">Camera Lens Talk</p><h1>ZINE Studio</h1></div>
      <div>
        <p>{project.title || '名称未設定の冊子'} <span className="muted">· {cloud
          ? saving ? '保存中…' : unsaved ? '未保存の変更あり' : '保存済み'
          : 'このタブで編集中'}</span></p>
        <div className="editor-actions">
          {cloud && <button type="button" className="editor-primary" disabled={disabled} onClick={save}>保存</button>}
          <Link href="/projects" className="editor-download" onClick={event => {
            if (saving || (cloud && unsaved && !window.confirm('未保存の変更があります。冊子一覧へ戻りますか？'))) {
              event.preventDefault();
            }
          }}>冊子一覧</Link>
        </div>
      </div>
    </header>
    {saveStatus && <p role="status">{saveStatus}</p>}
    {saveError && <p role="alert" className="editor-error">{saveError}</p>}

    <fieldset disabled={disabled} className="editor-settings">
      <legend>冊子設定</legend>
      <label>テーマ<select value={project.theme} onChange={event => {
        const selected = themes.find(theme => theme.id === event.target.value)!;
        update({ ...project, theme: selected.id, mode: selected.defaultPrintMode });
        setCompareColor(false);
        setUnit(null);
      }}>
        {themes.map(theme => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
      </select></label>
      <label>ページ数<select value={count} onChange={event => changeCount(Number(event.target.value) as PageCount)}>
        {pageCounts.map(value => <option key={value} value={value}>{value}ページ</option>)}
      </select></label>
      <label className="check editor-number-toggle"><input type="checkbox" checked={showPageNumbers}
        onChange={event => { setShowPageNumbers(event.target.checked); clearResult(); }} />ページ番号を入れる</label>
      <label>著者<input value={project.author} maxLength={120}
        onChange={event => update({ ...project, author: event.target.value })} /></label>
      <label>発行日<input type="date" value={project.publishedOn}
        onChange={event => update({ ...project, publishedOn: event.target.value })} /></label>
      <label>言語<select value={project.language} onChange={event =>
        update({ ...project, language: event.target.value as Project['language'] })}>
        <option value="ja">日本語</option><option value="en">English</option>
      </select></label>
    </fieldset>

    {assets.length > 0 && <fieldset className="editor-card editor-photo-strip" disabled={disabled}>
      <legend>写真素材（{assets.length}枚）</legend>
      {photoSlot ? <label>{index + 1}ページ目の配置先
        <select value={photoSlot.id} onChange={event => setPhotoSlotId(event.target.value)}>
          {photoSlots.map(slot => <option key={slot.id} value={slot.id}>{slotName(slot.id)}</option>)}
        </select>
      </label> : <p className="muted">このページには写真を配置する枠がありません。</p>}
      <ul aria-label="アップロード済みの写真">
        {assets.map(asset => <li key={asset.id}>
          {photoSlot ? <button type="button" title={asset.name}
            aria-pressed={placedPhoto?.kind === 'image' && placedPhoto.assetId === asset.id}
            onClick={() => {
              if (placedPhoto?.kind !== 'image' || placedPhoto.assetId !== asset.id) {
                editSlot(photoSlot.id, assignPhoto(photoSlot, placedPhoto, asset.id));
              }
              setMobilePanel('details');
            }}>
            <AssetThumbnail asset={asset} />
            <span>{asset.name}</span>
          </button> : <div className="editor-photo-card" title={asset.name}>
            <AssetThumbnail asset={asset} />
            <span>{asset.name}</span>
          </div>}
        </li>)}
      </ul>
    </fieldset>}

    <nav className="editor-mobile-nav" aria-label="編集画面の切り替え">
      {mobilePanels.map(([panel, label]) => <button key={panel} type="button"
        aria-pressed={mobilePanel === panel} onClick={() => setMobilePanel(panel)}>{label}</button>)}
    </nav>
    <div className="editor-grid" data-mobile-panel={mobilePanel}>
      <aside className="editor-card editor-pages">
        <h2>ページ</h2>
        <fieldset disabled={disabled} aria-label="ページ操作">
          <ol>
            {project.pages.map((item, number) => <li key={item.id}>
              <button type="button" aria-current={item.id === page.id ? 'page' : undefined}
                onClick={() => { setActiveId(item.id); setMobilePanel('details'); clearResult(); }}>
                <span>{String(number + 1).padStart(2, '0')}</span> {pageLayout(item).name}
              </button>
            </li>)}
          </ol>
          <div className="editor-actions">
            <button type="button" disabled={index <= 1 || index === count - 1}
              onClick={() => movePage(-1)}>前へ移動</button>
            <button type="button" disabled={index === 0 || index >= count - 2}
              onClick={() => movePage(1)}>後ろへ移動</button>
          </div>
        </fieldset>
      </aside>

      <section className="editor-card editor-preview" aria-labelledby="preview-title" aria-busy={busy}>
        <h2 id="preview-title">プレビュー</h2>
        <fieldset disabled={disabled} className="editor-preview-settings" aria-label="表示設定">
          <label>表示<select value={view} onChange={event => { setView(event.target.value as View); clearResult(); }}>
            <option value="single">単ページ</option><option value="spread">見開き</option><option value="imposed">印刷用の面付け</option>
          </select></label>
          {view === 'imposed' && <label>印刷面<select value={side} onChange={event => {
            setSide(Number(event.target.value)); clearResult();
          }}>
            {sides.map(([left, right], index) => <option key={index} value={index}>
              {index + 1}面目 · 左 {left} / 右 {right}
            </option>)}
          </select></label>}
          {project.mode === 'mono' && <label className="check"><input type="checkbox" checked={compareColor}
            onChange={event => { setCompareColor(event.target.checked); clearResult(); }} />カラー原本と比較</label>}
          <button type="button" className="editor-primary" onClick={() => generate(view)}>プレビューを更新</button>
        </fieldset>
        {result?.pdf ? <>
          <iframe title={result.view === 'export' ? '出力PDF' : '冊子プレビュー'} src={result.pdf} />
          <p className="editor-result">
            {result.view === 'export' ? '出力PDF' : 'プレビュー'} · {(result.bytes / 1024).toFixed(0)} KiB
            {result.view !== 'export' && <a href={result.pdf} target="_blank" rel="noreferrer">別タブで開く</a>}
          </p>
        </> : result?.media ? <EditionPreview media={result.media} />
          : <div className="editor-empty" role="status">{busy ? progress
          : result?.errors.length ? '出力前に下の項目を修正してください。'
          : output?.warnings.length ? '警告を確認してください。'
          : 'ページを選び、プレビューを更新してください。'}</div>}
        {message && <p className="editor-error" role="alert">{message}</p>}
        {result && (result.errors.length > 0 || result.warnings.length > 0) && <div className="editor-alerts" role="status">
          {result.errors.length > 0 && <div className="editor-error">
            <strong>修正が必要な項目</strong>
            <ul>{result.errors.map(error => <li key={error}>{error}</li>)}</ul>
          </div>}
          {result.warnings.length > 0 && <div className="editor-warning">
            <strong>確認する項目</strong>
            <ul>{result.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
          </div>}
        </div>}
        <section className="editor-output" aria-label="書き出し">
          <h2>書き出し</h2>
          {cloud?.remote && <p className="editor-save-before-export">追加した写真は先に「保存」してください。</p>}
          <fieldset disabled={disabled} className="editor-preview-settings">
            <label>形式<select value={format} onChange={event => {
              setFormat(event.target.value as ExportFormat); clearResult();
            }}>
              <option value="booklet">印刷用PDF · A4横（仕上がりA5相当）</option>
              <option value="booklet-a5">印刷用PDF · A5横（仕上がりA6）</option>
              <option value="digital">閲覧用PDF · A5相当</option>
              <option value="story">Instagram Stories · 縦長PNG</option><option value="web">Web雑誌 · 見開きHTML</option>
            </select></label>
            <label>出力色<select value={project.mode} onChange={event => {
              update({ ...project, mode: event.target.value as Project['mode'] });
              setCompareColor(false); setUnit(null);
            }}>
              <option value="color">カラー</option><option value="mono">モノクロ</option>
            </select></label>
            {project.mode === 'mono' && <details>
              <summary>モノクロ写真を調整</summary>
              <label>明るさ<input type="range" min="-.5" max=".5" step=".01" value={project.brightness}
                onChange={event => update({ ...project, brightness: Number(event.target.value) })} /></label>
              <label>コントラスト<input type="range" min=".5" max="1.5" step=".01" value={project.contrast}
                onChange={event => update({ ...project, contrast: Number(event.target.value) })} /></label>
            </details>}
            {isBooklet && <details>
              <summary>印刷設定と概算費用</summary>
              <p>{count / 2}面・両面用紙{count / 4}枚。{printPaper}横、実際のサイズ（100%）で、通常の両面印刷・短辺とじを選びます。</p>
              <label>1面の単価（円）<input type="number" min="0" value={price} onChange={event =>
                setUnit(Math.max(0, Number(event.target.value)))} /></label>
              <label>部数<input type="number" min="1" value={copies} onChange={event =>
                setCopies(Math.max(1, Math.trunc(Number(event.target.value))))} /></label>
              <p>概算 {Math.round(count / 2 * price * copies).toLocaleString('ja-JP')}円</p>
            </details>}
            <button type="button" className="editor-primary" onClick={() => generate('export')}>
              {busy ? '処理中…' : isEdition ? 'チェックして書き出す' : 'チェックしてPDFを生成'}
            </button>
          </fieldset>
          {output && !output.pdf && !output.media && !output.errors.length && output.warnings.length > 0 &&
            <button type="button" disabled={disabled} onClick={() => generate('export', true)}>
              {isEdition ? '警告を了承して書き出す' : '警告を了承してPDFを生成'}
            </button>}
          {output?.pdf && <a className="editor-download" href={output.pdf} download={output.name}>PDFをダウンロード</a>}
          {output?.media?.kind === 'web' &&
            <a className="editor-download" href={output.media.url} download={output.name}>Web雑誌（HTML）を保存</a>}
        </section>
      </section>

      <aside className="editor-card editor-details">
        <h2>{index + 1}ページ · {layout.name}</h2>
        <fieldset className="editor-stack" disabled={disabled} aria-label="ページ編集">
          {layout.role === 'body' && <label>レイアウト<select value={page.layoutId} onChange={event =>
            update({ ...project, pages: project.pages.map(item => item.id === page.id
              ? { ...item, layoutId: event.target.value } : item) })}>
            {bodyLayouts.map(layout => <option key={layout.id} value={layout.id}>{layout.name}</option>)}
          </select></label>}
          {layout.slots.map(slot => {
            const content = page.content[slot.id];
            if (slot.kind === 'image') return <ImageSlot key={slot.id} slot={slot} content={content} assets={assets}
              onChange={value => editSlot(slot.id, value)} />;
            if (slot.style === 'pageNumber') return null;
            const value = slotText(project, page, slot, index + 1);
            return <TextSlot key={slot.id} slot={slot} value={value} baseSize={theme.sizesPt[slot.style]}
              size={content?.kind === 'text' ? content.size : undefined}
              onText={next => setText(slot, next)}
              onSize={size => editSlot(slot.id, { kind: 'text', value, size })} />;
          })}
        </fieldset>
        <fieldset className="editor-library" disabled={disabled}>
          <legend>写真素材（{assets.length}/{maxPhotos}）</legend>
          <label>写真を追加<input type="file" accept=".jpg,.jpeg,.png,.webp" multiple onChange={addPhotos} /></label>
          {adding && <p role="status">写真を読み込んでいます…</p>}
          {assets.length > 0 && <ul>
            {assets.map(asset => <li key={asset.id} className="asset-line">
              <AssetThumbnail asset={asset} />
              <span>{asset.name}<small>{asset.width} × {asset.height} px</small></span>
              <button type="button" aria-label={`${asset.name}を削除`} onClick={() => removeAsset(asset)}>削除</button>
            </li>)}
          </ul>}
        </fieldset>
      </aside>
    </div>
    <footer>{cloud
      ? '「保存」を押すと、この冊子と写真を次回も編集できます。'
      : '編集内容と写真はこのタブに一時保持されます。再読み込みやタブを閉じる前にPDFを出力してください。'}</footer>
  </main>;
}
