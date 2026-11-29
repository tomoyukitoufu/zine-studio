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
    let remaining = paragraph.trim();
    const lines: string[] = [];
    while (font.widthOfTextAtSize(remaining, size) > width) {
      const boundaries = Array.from(words.segment(remaining), word => word.index).slice(1);
      const fallback = Array.from(graphemes.segment(remaining), letter => letter.index).slice(1);
      const choose = (positions: number[]) => positions.reverse().find(index => {
        const first = remaining.slice(0, index).trimEnd();
        const next = remaining.slice(index).trimStart();
        return first && !noEnd.test(first) && !noStart.test(next)
          && font.widthOfTextAtSize(first, size) <= width;
      });
      const index = choose(boundaries) ?? choose(fallback);
      if (index === undefined) throw new Error('文字を枠の幅に収められません。');
      lines.push(remaining.slice(0, index).trimEnd());
      remaining = remaining.slice(index).trimStart();
    }
    return [...lines, remaining];
  });
}
