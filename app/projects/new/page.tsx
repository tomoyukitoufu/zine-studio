'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { createBook } from '../../../lib/cloud-project';
import { pageCounts, type PageCount } from '../../../lib/geometry';
import { createProject, type Project } from '../../../lib/project';
import { themes } from '../../../lib/templates';
import { CloudAccess, type CloudSession } from '../cloud-access';
import '../cloud.css';

function NewBook({ client }: CloudSession) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [issue, setIssue] = useState('');
  const [publishedOn, setPublishedOn] = useState('');
  const [language, setLanguage] = useState<Project['language']>('ja');
  const [count, setCount] = useState<PageCount>(12);
  const [theme, setTheme] = useState(themes[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = themes.find(item => item.id === theme)!;

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await createBook(client, { ...createProject(count), title: title.trim(), author: author.trim(),
        issue: issue.trim(), publishedOn, language, theme, mode: selected.defaultPrintMode });
      router.push(`/projects/${saved.id}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : '冊子を作成できませんでした。');
      setBusy(false);
    }
  }

  return <main className="cloud-shell cloud-form">
    <Link href="/projects">冊子一覧</Link>
    <h1>新しい冊子</h1>
    <form onSubmit={create}>
      <fieldset disabled={busy}>
        <label>タイトル<input maxLength={180} autoFocus value={title} onChange={event => setTitle(event.target.value)} /></label>
        <label>著者<input value={author} maxLength={120} onChange={event => setAuthor(event.target.value)} /></label>
        <label>号数<input value={issue} maxLength={120} onChange={event => setIssue(event.target.value)} /></label>
        <label>発行日<input type="date" value={publishedOn} onChange={event => setPublishedOn(event.target.value)} /></label>
        <label>言語<select value={language} onChange={event => setLanguage(event.target.value as Project['language'])}>
          <option value="ja">日本語</option><option value="en">English</option>
        </select></label>
        <label>ページ数<select value={count} onChange={event => setCount(Number(event.target.value) as PageCount)}>
          {pageCounts.map(value => <option key={value} value={value}>{value}ページ</option>)}
        </select></label>
        <label>テーマ<select value={theme} onChange={event => setTheme(event.target.value as typeof theme)}>
          {themes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <div className="cloud-theme" style={{ background: selected.palette.background, color: selected.palette.accent,
          fontFamily: selected.fonts.heading === 'Noto Serif JP' ? 'serif' : 'sans-serif' }}>
          {title.trim() || selected.name}
        </div>
        <button className="cloud-button cloud-primary">{busy ? '作成中…' : '冊子を作る'}</button>
      </fieldset>
    </form>
    {error && <p className="cloud-error" role="alert">{error}</p>}
  </main>;
}

export default function NewProjectPage() {
  return <CloudAccess>{session => <NewBook {...session} />}</CloudAccess>;
}
