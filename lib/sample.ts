import sharp from 'sharp';
import { catalog } from './templates';
import type { PageCount } from './geometry';
import { normalizePhoto } from './photo';

import printTest from '../sample-assets/print-test.json';

const labels: Record<string, string> = printTest.labels;

export function samplePages(count: PageCount) {
  const body = catalog.layouts.filter(layout => layout.role === 'body');
  return Array.from({ length: count }, (_, index) => {
    const layout = index === 0 ? catalog.layouts.find(l => l.role === 'cover')!
      : index === count - 1 ? catalog.layouts.find(l => l.role === 'back')!
      : body[(index - 1) % body.length];
    return { number: index + 1, layout, labels };
  });
}

async function synthetic(width: number, height: number, light: string, dark: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
  <defs><linearGradient id="sky" x2="0.9" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>
  <rect width="1000" height="1000" fill="url(#sky)"/>
  <circle cx="652" cy="315" r="114" fill="#f2ddaf"/>
  <path d="M0 690L240 405 511 710 793 497 1000 632V1000H0Z" fill="${dark}"/>
  <path d="M0 821L341 641 582 825 1000 704V1000H0Z" fill="#2e383e"/>
  <path d="M0 903L390 785 564 921 1000 818V1000H0Z" fill="#151d24"/>
  </svg>`;
  return normalizePhoto(await sharp(Buffer.from(svg)).png().toBuffer());
}

let photos: ReturnType<typeof makePhotos> | undefined;
function makePhotos() {
  return Promise.all([
    synthetic(1560, 2100, '#d5a075', '#696475'),
    synthetic(2100, 1560, '#8db6ac', '#566f87'),
    synthetic(1200, 1200, '#ded19d', '#644560'),
  ]);
}

export function samplePhotos() {
  photos ??= makePhotos().catch(error => {
    photos = undefined;
    throw error;
  });
  return photos;
}
