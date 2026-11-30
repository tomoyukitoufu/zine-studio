import { facingPages, pageLayout, slotText, type Project } from './project';

export const storyFrame = { width: 1080, height: 1920, verticalMargin: 250 };

export function storyPlacement(pageWidth: number, pageHeight: number) {
  const height = storyFrame.height - 2 * storyFrame.verticalMargin;
  const scale = Math.min(storyFrame.width / pageWidth, height / pageHeight);
  return {
    x: (storyFrame.width - pageWidth * scale) / 2,
    y: (storyFrame.height - pageHeight * scale) / 2,
    scale,
  };
}

export function readingSpreads(count: number) {
  return Array.from({ length: count / 2 + 1 }, (_, index) =>
    facingPages(index === 0 ? 1 : index * 2, count));
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/gu, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] ?? char);
}

export function webEdition(project: Project, images: string[]) {
  if (images.length !== project.pages.length || images.some(src => !src.startsWith('data:image/jpeg;base64,'))) {
    throw new Error('Web版のページ画像が不足しているか、形式が無効です。');
  }

  const ja = project.language === 'ja';
  const title = escapeHtml(project.title.trim().replace(/\s+/gu, ' ') || 'ZINE Studio');
  const pages = project.pages.map((page, index) => {
    const number = index + 1;
    const label = ja ? `${number}ページ` : `Page ${number}`;
    const copy = pageLayout(page).slots.flatMap(slot =>
      slot.kind === 'text' && slot.style !== 'pageNumber'
        ? [slotText(project, page, slot, number).trim()] : [],
    ).filter(Boolean).join(' ');
    return `<img data-page="${number}" alt="${escapeHtml(copy ? `${label}${ja ? '。' : '.'} ${copy}` : label)}" src="${escapeHtml(images[index])}"${index ? ' hidden loading="lazy"' : ''}>`;
  });

  const labels = ja ? {
    previous: '前へ', next: '次へ', mode: '表示', spread: '見開き', single: '単ページ',
    pages: 'ページ', toggle: '拡大', collapse: '縮小',
  } : {
    previous: 'Previous', next: 'Next', mode: 'View', spread: 'Spread', single: 'Single page',
    pages: 'Pages', toggle: 'Zoom in', collapse: 'Zoom out',
  };

  return `<!doctype html>
<html lang="${project.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title>
<style>
:root {color-scheme:dark;background:#18221d;color:#f6f7f4;font:1rem/1.45 system-ui,sans-serif}
* {box-sizing:border-box}
body {margin:0;padding:.85rem}
main {max-width:75rem;margin:auto}
h1 {margin:.2rem 0 .8rem;font-size:clamp(1.15rem,4vw,1.65rem);overflow-wrap:anywhere}
nav {display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.75rem}
button,select {font:inherit;color:inherit;background:#27352d;border:1px solid #809087;padding:.4rem .62rem;border-radius:.35rem}
button:not(:disabled) {cursor:pointer}
button:disabled {opacity:.5}
:focus-visible {outline:2px solid #fac883;outline-offset:2px}
output {margin-left:auto;font-variant-numeric:tabular-nums}
article {margin:auto;display:flex;width:max-content;max-width:100%;justify-content:center;gap:1px}
img {display:block;width:min(48vw,45vh,35rem);height:auto;align-self:start;aspect-ratio:148.5 / 210;background:white}
article[data-single] img {width:min(90vw,54vh,45rem)}
article[data-zoom] img {width:min(48vw,49rem)}
article[data-zoom][data-single] img {width:min(91vw,65rem)}
img[hidden] {display:none}
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<nav aria-label="${labels.pages}">
  <button id="prev" type="button" disabled>${labels.previous}</button>
  <button id="next" type="button">${labels.next}</button>
  <label>${labels.mode} <select id="mode">
    <option value="spread">${labels.spread}</option><option value="single">${labels.single}</option>
  </select></label>
  <button id="zoom" type="button" aria-pressed="false">${labels.toggle}</button>
  <output id="position" aria-live="polite">1 / ${images.length}</output>
</nav>
<article id="pages" data-single>
${pages.join('\n')}
</article>
</main>
<script>
(() => {
  const spread = ${JSON.stringify(readingSpreads(images.length))};
  const article = document.getElementById('pages');
  const images = Array.from(article.querySelectorAll('img'));
  const prev = document.getElementById('prev');
  const next = document.getElementById('next');
  const mode = document.getElementById('mode');
  const zoom = document.getElementById('zoom');
  const position = document.getElementById('position');
  const single = images.map((_, index) => [index + 1]);
  let panels = spread;
  let index = 0;
  function show() {
    const current = panels[index];
    images.forEach((image, i) => { image.hidden = !current.includes(i + 1); });
    article.toggleAttribute('data-single', current.length === 1);
    prev.disabled = index === 0;
    next.disabled = index === panels.length - 1;
    position.textContent = current.join('–') + ' / ' + images.length;
  }
  function move(by) {
    index = Math.max(0, Math.min(panels.length - 1, index + by));
    show();
  }
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  mode.addEventListener('change', () => {
    const page = panels[index][0];
    panels = mode.value === 'spread' ? spread : single;
    index = panels.findIndex(group => group.includes(page));
    show();
  });
  zoom.addEventListener('click', () => {
    const expanded = article.toggleAttribute('data-zoom');
    zoom.setAttribute('aria-pressed', String(expanded));
    zoom.textContent = expanded ? ${JSON.stringify(labels.collapse)} : ${JSON.stringify(labels.toggle)};
  });
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target === mode) return;
    const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (by) { event.preventDefault(); move(by); }
  });
  show();
})();
</script>
</body>
</html>`;
}
