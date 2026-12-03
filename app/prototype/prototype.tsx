'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { impose, pageCounts, type PageCount } from '../../lib/geometry';
import type { PdfFormat } from '../../lib/options';
import type { PrintMode, Theme } from '../../lib/templates';

type ThemeChoice = Pick<Theme, 'id' | 'name' | 'defaultPrintMode' | 'palette'>;
type Result = { url: string; name: string; bytes: number; warnings: string[] };

export function Prototype({ themes }: { themes: ThemeChoice[] }) {
  const [theme, setTheme] = useState<Theme['id']>('mono-simple');
  const [mode, setMode] = useState<PrintMode>('mono');
  const [count, setCount] = useState<PageCount>(8);
  const [format, setFormat] = useState<PdfFormat>('booklet');
  const [hasPhoto, setHasPhoto] = useState(false);
  const [fit, setFit] = useState('cover');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  const printPaper = format === 'booklet-a5' ? 'A5横（仕上がりA6）' : 'A4横（仕上がりA5相当）';

  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const response = await fetch('/api/pdf', { method: 'POST', body: new FormData(event.currentTarget) });
      if (!response.ok) throw new Error((await response.json()).error);
      const blob = await response.blob();
      const warnings = JSON.parse(decodeURIComponent(response.headers.get('X-Zine-Warnings') ?? '[]')) as string[];
      const name = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'zine.pdf';
      setResult({ url: URL.createObjectURL(blob), bytes: blob.size, warnings, name });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'PDFの生成に失敗しました。');
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-[1440px] px-5 py-7 sm:px-9">
    <header className="masthead">
      <div><p className="brand">Camera Lens Talk</p><h1>ZINE Studio</h1></div>
      <p>PDF生成・印刷プレビュー</p>
    </header>
    <div className="grid items-start gap-7 pt-7 lg:grid-cols-[360px_minmax(0,1fr)]">
      <form onSubmit={submit} onChange={() => { setResult(undefined); setError(''); }} className="panel controls">
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          <legend>冊子設定</legend>
          <div>
            <span id="theme-label" className="label">デザイン</span>
            <div role="group" aria-labelledby="theme-label" className="grid grid-cols-2 gap-2">
              {themes.map(choice => <label className="theme-choice" key={choice.id}>
                <input type="radio" name="theme" value={choice.id} checked={theme === choice.id}
                  onChange={() => { setTheme(choice.id); setMode(choice.defaultPrintMode); }} />
                <span className="swatch" style={{ background: choice.palette.background, color: choice.palette.accent }}>Aa</span>
                <span>{choice.name}</span>
              </label>)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label>ページ数
              <select name="count" value={count} onChange={event => setCount(Number(event.target.value) as PageCount)}>
                {pageCounts.map(value => <option key={value} value={value}>{value}ページ</option>)}
              </select>
            </label>
            <label>出力色
              <select name="mode" value={mode} onChange={event => setMode(event.target.value as PrintMode)}>
                <option value="mono">モノクロ</option><option value="color">カラー</option>
              </select>
            </label>
          </div>
          <label>PDF形式
            <select name="format" value={format} onChange={event => setFormat(event.target.value as typeof format)}>
              <option value="booklet">印刷用 · A4横（仕上がりA5相当）</option>
              <option value="booklet-a5">印刷用 · A5横（仕上がりA6）</option>
              <option value="digital">閲覧用 · A5相当</option>
            </select>
          </label>
          <label>表紙の写真（任意）
            <input type="file" name="photo" accept="image/jpeg,image/png,image/webp"
              onChange={event => setHasPhoto(!!event.target.files?.length)} />
          </label>
          {hasPhoto && <div className="grid gap-3">
            <label>配置
              <select name="fit" value={fit} onChange={event => setFit(event.target.value)}>
                <option value="cover">枠いっぱいにクロップ</option><option value="contain">写真全体を表示</option>
              </select>
            </label>
            {fit === 'cover' && <div className="grid gap-2">
              <label>水平位置<input name="focalX" type="range" min="0" max="1" step=".01" defaultValue=".5" /></label>
              <label>垂直位置<input name="focalY" type="range" min="0" max="1" step=".01" defaultValue=".5" /></label>
              <label>拡大<input name="zoom" type="range" min="1" max="3" step=".05" defaultValue="1" /></label>
            </div>}
          </div>}
          {mode === 'mono' && <details>
            <summary>モノクロ写真の調整</summary>
            <label>明るさ<input name="brightness" type="range" min="-.5" max=".5" step=".01" defaultValue="0" /></label>
            <label>コントラスト<input name="contrast" type="range" min=".5" max="1.5" step=".01" defaultValue="1" /></label>
          </details>}
          <button className="primary" type="submit">{busy ? 'PDFを生成中…' : 'PDFを生成'}</button>
        </fieldset>
      </form>
      <section className="panel min-w-0" aria-labelledby="preview-heading" aria-busy={busy}>
        <div className="preview-header">
          <div><h2 id="preview-heading">PDFプレビュー</h2>
            <p>{format === 'digital' ? `A5相当 · ${count}ページ` : `${printPaper} · ${count / 2}面 · 用紙${count / 4}枚`}</p></div>
          {result && <a className="download" href={result.url} download={result.name}>ダウンロード</a>}
        </div>
        {format !== 'digital' && <ol className="sides" aria-label="選択中の面付け順">
          {impose(count).map(([left, right], index) => <li key={left} aria-label={`面${index + 1}、左${left}、右${right}`}>
            <span>{left}</span><span>{right}</span>
          </li>)}
        </ol>}
        {error && <p className="error" role="alert">{error}</p>}
        {result?.warnings.length ? <ul className="warnings" aria-label="PDFの警告">
          {result.warnings.map(warning => <li key={warning}>{warning}</li>)}
        </ul> : null}
        {result ? <>
          <iframe title="生成したPDF" src={result.url} />
          <p className="file-info" role="status">{result.name} · {(result.bytes / 1024).toFixed(0)} KiB</p>
        </> : <div className="empty" role="status">
          <p>{busy ? '写真と文字をPDFに配置しています。' : 'PDFを生成すると、ここで確認できます。'}</p>
        </div>}
      </section>
    </div>
  </main>;
}
