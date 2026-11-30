import subset from 'subset-font';

export const fontTables = {
  targetFormat: 'truetype',
  dropTables: ['GSUB', 'GPOS'],
  preserveNameIds: [13, 14, 16, 17],
};

/** @param {Buffer} font @param {string} text */
export function subsetJapaneseFont(font, text) {
  const ascii = Array.from({ length: 95 }, (_, index) => String.fromCharCode(index + 32)).join('');
  return subset(font, ascii + [...new Set(text)].join(''), fontTables);
}
