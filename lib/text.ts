import type { PDFFont } from 'pdf-lib';

const noStart = /^[、。，．・：；？！)｝」』】〉》〕）］]/u;
const noEnd = /[(（［｛「『【〈《〔]$/u;
const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
const words = new Intl.Segmenter('ja', { granularity: 'word' });

export function wrapText(input: string, font: PDFFont, size: number, width: number) {
  const supported = new Set(font.getCharacterSet());
  return input.split(/\r?\n/u).flatMap(paragraph => {
    for (const character of paragraph) {
      if (!supported.has(character.codePointAt(0)!)) {
        throw new Error(`フォントで表示できない文字があります（${character}）。`);
      }
    }
    const text = paragraph.trim();
    const letters = Array.from(graphemes.segment(text), segment => segment.index);
    const wordStarts = new Set(Array.from(words.segment(text), segment => segment.index));
    letters.push(text.length);
    const lines: string[] = [];
    let start = 0;
    while (start < letters.length - 1) {
      const left = letters[start];
      let low = start;
      let high = letters.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const line = text.slice(left, letters[mid]).trimEnd();
        if (font.widthOfTextAtSize(line, size) <= width) low = mid;
        else high = mid - 1;
      }
      if (low === letters.length - 1) {
        lines.push(text.slice(left));
        break;
      }
      let wordBreak = -1;
      let letterBreak = -1;
      for (let limit = low; limit > start; limit--) {
        const end = letters[limit];
        const first = text.slice(left, end).trimEnd();
        const next = text.slice(end).trimStart();
        if (!first || noEnd.test(first) || noStart.test(next)) continue;
        if (letterBreak < 0) letterBreak = limit;
        if (wordStarts.has(end)) {
          wordBreak = limit;
          break;
        }
      }
      const end = wordBreak < 0 ? letterBreak : wordBreak;
      if (end <= start) throw new Error('文字を枠の幅に収められません。');
      lines.push(text.slice(left, letters[end]).trimEnd());
      start = end;
      while (start < letters.length - 1 && !text.slice(letters[start], letters[start + 1]).trim()) start++;
    }
    return lines.length ? lines : [''];
  });
}
